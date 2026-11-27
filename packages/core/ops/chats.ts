import { z } from 'zod'
import { define, operations, iso, zone, id, page, memberOnly, type Context } from '../catalog.ts'
import { Fault, one, uid, seal, hash, origin } from '../config.ts'
import { schedulePublication } from './publications.ts'
import { publicationOptions } from '../publication-input.ts'
import { proposal } from '../chat-proposal.ts'
import { pairShape } from '../studio-link.ts'
import type { Sql } from '../../database/index.ts'
const provider = pairShape.shape.provider

export const runState =
  "CASE WHEN status='running' AND lease_until<=now() THEN 'interrupted' ELSE status END"
export async function transcript(q: Sql, w: string, chat: string) {
  return q.query(
    `SELECT id,seq,provider,model,prompt,proposals,confirmed_posts,${runState} AS status,reply,created_at FROM chat_runs WHERE workspace_id=$1 AND chat_id=$2 ORDER BY seq`,
    [w, chat],
  )
}
define(
  'studio_status',
  'Consultar os agentes anunciados pelas pontes locais deste workspace.',
  'read',
  false,
  {},
  async ({ q, w, a }) =>
    q.query(
      "SELECT DISTINCT unnest(p.providers) AS provider FROM studio_presence p JOIN effective_grants g ON g.id=p.grant_id JOIN members m ON m.workspace_id=g.workspace_id AND m.user_id=g.user_id WHERE g.workspace_id=$1 AND m.user_id=$2 AND g.active AND p.seen_at>now()-interval '45 seconds'",
      [w, a.userId],
    ),
)
define(
  'chats_list',
  'Listar conversas por atividade recente.',
  'read',
  false,
  page,
  async ({ q, w, a }, i) => {
    memberOnly(a)
    return q.query(
      'SELECT id,title,updated_at FROM chats WHERE workspace_id=$1 AND user_id=$4 ORDER BY updated_at DESC,id LIMIT $2 OFFSET $3',
      [w, i.limit, i.offset, a.userId],
    )
  },
)
define(
  'chats_get',
  'Abrir conversa com mensagens e propostas de publicação.',
  'read',
  false,
  { id },
  async ({ q, w, a }, i) => {
    memberOnly(a)
    return {
      ...(await one(
        q,
        'SELECT id,title,project_id FROM chats WHERE workspace_id=$1 AND id=$2 AND user_id=$3',
        [w, i.id, a.userId],
      )),
      runs: await transcript(q, w, i.id),
    }
  },
)
define(
  'chats_send',
  'Enviar uma pergunta ou pedido de publicação. Omitir chatId inicia uma conversa.',
  'read',
  true,
  {
    chatId: id.optional(),
    projectId: id.optional(),
    provider,
    model: id.optional(),
    prompt: z.string().trim().min(1).max(16000),
  },
  async ({ q, w, a }, i) => {
    memberOnly(a)
    const [link] = await q.query(
      'SELECT models FROM studio_links l JOIN effective_grants g ON g.id=l.grant_id JOIN members m ON m.user_id=g.user_id AND m.workspace_id=g.workspace_id WHERE l.workspace_id=$1 AND provider=$2 AND active AND l.user_id=$3',
      [w, i.provider, a.userId],
    )
    if (!link || (i.model && !link.models.some((m: { id: string }) => m.id === i.model)))
      throw new Fault(
        'model_unavailable',
        'Este modelo não está conectado. Escolha outro no chat.',
        409,
      )
    const chatId = i.chatId || uid()
    if (i.chatId) {
      await one(
        q,
        'SELECT id FROM chats WHERE workspace_id=$1 AND id=$2 AND user_id=$3 FOR UPDATE',
        [w, chatId, a.userId],
      )
      const [prior] = await q.query(
        `SELECT ${runState} AS state FROM chat_runs WHERE chat_id=$1 ORDER BY seq DESC LIMIT 1`,
        [chatId],
      )
      if (['queued', 'running'].includes(prior?.state))
        throw new Fault('busy', 'Aguarde ou cancele a resposta em andamento.', 409)
    } else {
      const project = await one(
        q,
        'SELECT id FROM projects WHERE workspace_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY name,id LIMIT 1',
        [w, i.projectId ?? null],
      )
      await q.query(
        'INSERT INTO chats(id,workspace_id,project_id,title,user_id) VALUES($1,$2,$3,$4,$5)',
        [chatId, w, project.id, i.prompt.slice(0, 72), a.userId],
      )
    }
    const runId = uid()
    await q.query(
      'INSERT INTO chat_runs(id,workspace_id,chat_id,seq,user_id,grant_id,provider,prompt,model) SELECT $1,$2,$3,coalesce(max(seq),0)+1,$4,$5,$6,$7,$8 FROM chat_runs WHERE chat_id=$3',
      [runId, w, chatId, a.userId, a.grantId ?? null, i.provider, i.prompt, i.model ?? null],
    )
    await q.query('UPDATE chats SET updated_at=now() WHERE id=$1', [chatId])
    return { id: runId, chatId, status: 'queued' }
  },
)
async function latest({ q, w, a }: Context, run: string) {
  memberOnly(a)
  const chat = await one(
    q,
    'SELECT c.id FROM chats c JOIN chat_runs r ON r.chat_id=c.id WHERE r.workspace_id=$1 AND r.id=$2 AND c.user_id=$3 FOR UPDATE OF c',
    [w, run, a.userId],
  )
  const row = await one(
    q,
    `SELECT id,${runState} AS state FROM chat_runs WHERE chat_id=$1 ORDER BY seq DESC LIMIT 1 FOR UPDATE`,
    [chat.id],
  )
  if (row.id !== run)
    throw new Fault('conflict', 'A conversa já possui uma mensagem posterior.', 409)
  return row
}
define(
  'chats_cancel',
  'Cancelar o pedido em fila ou em execução.',
  'read',
  true,
  { id },
  async (c, i) => {
    const r = await latest(c, i.id)
    if (!['queued', 'running', 'interrupted'].includes(r.state))
      throw new Fault('conflict', 'O pedido já terminou.', 409)
    return one(
      c.q,
      "UPDATE chat_runs SET status='cancelled',lease=NULL WHERE id=$1 RETURNING id,status",
      [i.id],
    )
  },
)
define(
  'chats_retry',
  'Retomar o último pedido na conversa.',
  'read',
  true,
  { id },
  async (c, i) => {
    const r = await latest(c, i.id)
    if (!['failed', 'cancelled', 'interrupted'].includes(r.state))
      throw new Fault('conflict', 'Este pedido não está disponível para retomar.', 409)
    return one(
      c.q,
      "UPDATE chat_runs SET status='queued',lease=NULL,runner_id=NULL,reply='',user_id=$2,grant_id=$3 WHERE id=$1 RETURNING id,status",
      [i.id, c.a.userId, c.a.grantId ?? null],
    )
  },
)

define(
  'studio_connections',
  'Listar os modelos das IAs conectadas e a presença da ponte.',
  'read',
  false,
  {},
  async ({ q, w, a }) =>
    q.query(
      `SELECT l.provider,l.models,l.account_label,coalesce(p.seen_at>now()-interval '45 seconds',false) AS online FROM studio_links l JOIN effective_grants g ON g.id=l.grant_id JOIN members m ON m.user_id=g.user_id AND m.workspace_id=g.workspace_id LEFT JOIN studio_presence p ON p.grant_id=g.id WHERE l.workspace_id=$1 AND m.user_id=$2 AND g.active ORDER BY l.provider`,
      [w, a.userId],
    ),
)
define(
  'studio_pair_start',
  'Iniciar conexão local a um provedor de IA neste workspace.',
  'read',
  true,
  { provider },
  async ({ q, w, a }, i) => {
    memberOnly(a)
    const ticket = seal({
      provider: i.provider,
      workspace: w,
      user: a.userId,
      until: Date.now() + 600000,
      origin: origin(),
      nonce: uid(),
    })
    await q.query(
      'DELETE FROM studio_pairings WHERE expires_at<=now() OR (user_id=$1 AND workspace_id=$2)',
      [a.userId, w],
    )
    await q.query(
      "INSERT INTO studio_pairings(digest,expires_at,user_id,workspace_id) VALUES($1,now()+interval '10 minutes',$2,$3)",
      [hash(ticket), a.userId, w],
    )
    return { ticket }
  },
)
define(
  'studio_disconnect',
  'Desconectar uma IA e retirar seus modelos do chat.',
  'read',
  true,
  { provider },
  async ({ q, w, a }, i) => {
    memberOnly(a)
    await q.query('DELETE FROM studio_pairings WHERE workspace_id=$1 AND user_id=$2', [w, a.userId])
    await q.query(
      'UPDATE grants SET revoked=true WHERE id IN (SELECT grant_id FROM studio_links WHERE workspace_id=$1 AND provider=$2 AND user_id=$3)',
      [w, i.provider, a.userId],
    )
    await q.query('DELETE FROM studio_links WHERE workspace_id=$1 AND provider=$2 AND user_id=$3', [
      w,
      i.provider,
      a.userId,
    ])
    return { provider: i.provider, status: 'disconnected' }
  },
)

const reviewedPost = z.object({
  index: z.number().int().min(0).max(49),
  accountId: id,
  caption: z.string().max(12000),
  hashtags: z.array(z.string().max(100)).max(100),
  options: publicationOptions.pick({ title: true, visibility: true, madeForKids: true }),
  mode: z.enum(['best', 'schedule', 'now']),
  at: iso.optional(),
  timezone: zone,
})
define(
  'chats_confirm',
  'Confirmar e agendar os destinos revisados desta resposta. TikTok usa a revisão individual.',
  'publish',
  true,
  {
    id,
    posts: z.array(reviewedPost).min(1).max(1000),
  },
  async (c, i) => {
    memberOnly(c.a)
    const run = await one(
      c.q,
      `SELECT proposals,confirmed_posts FROM chat_runs WHERE workspace_id=$1 AND user_id=$2 AND id=$3 AND status='answered' FOR UPDATE`,
      [c.w, c.a.userId, i.id],
    )
    if (run.confirmed_posts) return { id: i.id, publications: run.confirmed_posts }
    const proposed = z.array(proposal).parse(run.proposals)
    const allowed = new Set<string>(),
      accounts = await c.q.query('SELECT id,platform FROM social_accounts WHERE workspace_id=$1', [
        c.w,
      ])
    const platforms = new Map(accounts.map((a) => [a.id, a.platform]))
    for (const [index, p] of proposed.entries()) {
      for (const t of p.targets) {
        if (platforms.get(t.accountId) !== 'tiktok')
          allowed.add(JSON.stringify([index, t.accountId]))
      }
    }
    const publications: string[] = []
    for (const post of i.posts.toSorted(
      (a, b) => a.accountId.localeCompare(b.accountId) || a.index - b.index,
    )) {
      if (!allowed.delete(JSON.stringify([post.index, post.accountId])))
        throw new Fault('invalid_proposal', 'O destino não faz parte desta revisão.', 409)
      const input = {
        mediaId: proposed[post.index].mediaId,
        caption: post.caption,
        hashtags: post.hashtags,
        targets: [{ accountId: post.accountId, ...post.options }],
      }
      const op = operations.publications_draft
      const draft = await op.run(c, op.schema.parse(input))
      const id = draft.publications[0].id
      await schedulePublication(c, {
        id,
        version: 1,
        at: post.at,
        timezone: post.timezone,
        mode: post.mode,
      })
      publications.push(id)
    }
    if (allowed.size)
      throw new Fault('incomplete_review', 'Confira todos os destinos da proposta.', 409)
    await c.q.query('UPDATE chat_runs SET confirmed_posts=$2 WHERE id=$1', [
      i.id,
      JSON.stringify(publications),
    ])
    return { id: i.id, publications }
  },
)
