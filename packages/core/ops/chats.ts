import { z } from 'zod'
import { define, id, page, memberOnly, type Context } from '../catalog.ts'
import { Fault, one, uid, seal, hash, origin } from '../config.ts'
import { provider, toolLibrary } from '../edit-tools.ts'
import type { Sql } from '../../database/index.ts'

export const runState =
  "CASE WHEN status='running' AND lease_until<=now() THEN 'interrupted' ELSE status END"
export async function transcript(q: Sql, w: string, chat: string) {
  const runs = await q.query(
    `SELECT id,seq,provider,model,prompt,tools,${runState} AS status,reply,created_at FROM edit_runs WHERE workspace_id=$1 AND chat_id=$2 ORDER BY seq`,
    [w, chat],
  )
  const assets = await q.query(
    `SELECT e.run_id,e.direction,m.id,m.name,m.metadata FROM edit_assets e JOIN media m ON m.id=e.media_id JOIN edit_runs r ON r.id=e.run_id WHERE r.workspace_id=$1 AND r.chat_id=$2 ORDER BY r.seq,e.position`,
    [w, chat],
  )
  return runs.map((r) => ({ ...r, assets: assets.filter((m) => m.run_id === r.id) }))
}
define(
  'edit_tools_list',
  'Ler os documentos Markdown disponíveis para o prompt.',
  'read',
  false,
  {},
  async () => toolLibrary(),
)
define(
  'studio_status',
  'Consultar os agentes anunciados pelas pontes locais deste workspace.',
  'read',
  false,
  {},
  async ({ q, w }) =>
    q.query(
      "SELECT DISTINCT unnest(p.providers) AS provider FROM studio_presence p JOIN grants g ON g.id=p.grant_id JOIN members m ON m.workspace_id=g.workspace_id AND m.user_id=g.user_id WHERE g.workspace_id=$1 AND m.role='owner' AND NOT g.revoked AND g.expires_at>now() AND p.seen_at>now()-interval '45 seconds'",
      [w],
    ),
)
define(
  'chats_list',
  'Listar conversas por atividade recente.',
  'read',
  false,
  page,
  async ({ q, w }, i) =>
    q.query(
      'SELECT id,title,updated_at FROM chats WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2 OFFSET $3',
      [w, i.limit, i.offset],
    ),
)
define(
  'chats_get',
  'Abrir conversa com mensagens, instruções originais e versões de mídia.',
  'read',
  false,
  { id },
  async ({ q, w }, i) => ({
    ...(await one(q, 'SELECT id,title,project_id FROM chats WHERE workspace_id=$1 AND id=$2', [
      w,
      i.id,
    ])),
    runs: await transcript(q, w, i.id),
  }),
)
const ids = z
  .array(id)
  .max(16)
  .refine((a) => new Set(a).size === a.length, 'Item repetido.')
define(
  'chats_send',
  'Enviar um pedido de edição, anexos e ferramentas. Omitir chatId inicia uma conversa.',
  'media',
  true,
  {
    chatId: id.optional(),
    projectId: id.optional(),
    provider,
    model: id.optional(),
    prompt: z.string().trim().min(1).max(16000),
    mediaIds: ids.default([]),
    toolIds: ids.default([]),
  },
  async ({ q, w, a }, i) => {
    if (i.model) {
      const [link] = await q.query(
        'SELECT models FROM studio_links l JOIN grants g ON g.id=l.grant_id JOIN members m ON m.user_id=g.user_id AND m.workspace_id=g.workspace_id WHERE l.workspace_id=$1 AND provider=$2 AND NOT revoked AND expires_at>now() AND m.role=$3',
        [w, i.provider, 'owner'],
      )
      if (!link?.models.some((m: { id: string }) => m.id === i.model))
        throw new Fault(
          'model_unavailable',
          'Este modelo não está conectado. Escolha outro no chat.',
          409,
        )
    }
    const chatId = i.chatId || uid()
    if (i.chatId) {
      await one(q, 'SELECT id FROM chats WHERE workspace_id=$1 AND id=$2 FOR UPDATE', [w, chatId])
      const [prior] = await q.query(
        `SELECT ${runState} AS state FROM edit_runs WHERE chat_id=$1 ORDER BY seq DESC LIMIT 1`,
        [chatId],
      )
      if (['queued', 'running'].includes(prior?.state))
        throw new Fault('busy', 'Aguarde ou cancele a edição em andamento.', 409)
    } else {
      const project = await one(
        q,
        'SELECT id FROM projects WHERE workspace_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY name,id LIMIT 1',
        [w, i.projectId ?? null],
      )
      await q.query('INSERT INTO chats(id,workspace_id,project_id,title) VALUES($1,$2,$3,$4)', [
        chatId,
        w,
        project.id,
        i.prompt.slice(0, 72),
      ])
    }
    const catalog = await toolLibrary()
    const tools = i.toolIds.map((id) => {
      const tool = catalog.find((t) => t.id === id)
      if (!tool)
        throw new Fault(
          'missing_tool',
          'Uma ferramenta selecionada saiu do catálogo. Revise a seleção.',
          409,
        )
      return tool
    })
    const runId = uid()
    await q.query(
      'INSERT INTO edit_runs(id,workspace_id,chat_id,seq,user_id,grant_id,provider,prompt,tools,model) SELECT $1,$2,$3,coalesce(max(seq),0)+1,$4,$5,$6,$7,$8,$9 FROM edit_runs WHERE chat_id=$3',
      [
        runId,
        w,
        chatId,
        a.userId,
        a.grantId ?? null,
        i.provider,
        i.prompt,
        JSON.stringify(tools),
        i.model ?? null,
      ],
    )
    for (const [index, m] of i.mediaIds.entries()) {
      await one(
        q,
        "SELECT id FROM media WHERE workspace_id=$1 AND id=$2 AND status='ready' FOR SHARE",
        [w, m],
      )
      await q.query("INSERT INTO edit_assets VALUES($1,$2,$3,'input',$4)", [w, runId, m, index])
    }
    await q.query('UPDATE chats SET updated_at=now() WHERE id=$1', [chatId])
    return { id: runId, chatId, status: 'queued' }
  },
)
async function latest({ q, w }: Context, run: string) {
  const chat = await one(
    q,
    'SELECT c.id FROM chats c JOIN edit_runs r ON r.chat_id=c.id WHERE r.workspace_id=$1 AND r.id=$2 FOR UPDATE OF c',
    [w, run],
  )
  const row = await one(
    q,
    `SELECT id,${runState} AS state FROM edit_runs WHERE chat_id=$1 ORDER BY seq DESC LIMIT 1 FOR UPDATE`,
    [chat.id],
  )
  if (row.id !== run)
    throw new Fault('conflict', 'A conversa já possui uma mensagem posterior.', 409)
  return row
}
define(
  'chats_cancel',
  'Cancelar o pedido em fila ou em execução.',
  'media',
  true,
  { id },
  async (c, i) => {
    const r = await latest(c, i.id)
    if (!['queued', 'running', 'interrupted'].includes(r.state))
      throw new Fault('conflict', 'A edição já terminou.', 409)
    return one(
      c.q,
      "UPDATE edit_runs SET status='cancelled',lease=NULL WHERE id=$1 RETURNING id,status",
      [i.id],
    )
  },
)
define(
  'chats_retry',
  'Retomar o último pedido com os anexos e documentos originais.',
  'media',
  true,
  { id },
  async (c, i) => {
    const r = await latest(c, i.id)
    if (!['failed', 'cancelled', 'interrupted'].includes(r.state))
      throw new Fault('conflict', 'Esta edição não está disponível para retomar.', 409)
    return one(
      c.q,
      "UPDATE edit_runs SET status='queued',lease=NULL,runner_id=NULL,reply='',user_id=$2,grant_id=$3 WHERE id=$1 RETURNING id,status",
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
  async ({ q, w }) =>
    q.query(
      `SELECT l.provider,l.models,coalesce(p.seen_at>now()-interval '45 seconds',false) AS online FROM studio_links l JOIN grants g ON g.id=l.grant_id JOIN members m ON m.user_id=g.user_id AND m.workspace_id=g.workspace_id LEFT JOIN studio_presence p ON p.grant_id=g.id WHERE l.workspace_id=$1 AND m.role='owner' AND NOT g.revoked AND g.expires_at>now() ORDER BY l.provider`,
      [w],
    ),
)
define(
  'studio_pair_start',
  'Iniciar conexão local a um provedor de IA neste workspace.',
  'admin',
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
    await q.query('DELETE FROM studio_pairings WHERE expires_at<=now()')
    await q.query("INSERT INTO studio_pairings VALUES($1,now()+interval '10 minutes')", [
      hash(ticket),
    ])
    return { ticket }
  },
)
define(
  'studio_disconnect',
  'Desconectar uma IA e retirar seus modelos do chat.',
  'admin',
  true,
  { provider },
  async ({ q, w }, i) => {
    await q.query(
      'UPDATE grants SET revoked=true WHERE id IN (SELECT grant_id FROM studio_links WHERE workspace_id=$1 AND provider=$2)',
      [w, i.provider],
    )
    await q.query('DELETE FROM studio_links WHERE workspace_id=$1 AND provider=$2', [w, i.provider])
    return { provider: i.provider, status: 'disconnected' }
  },
)
