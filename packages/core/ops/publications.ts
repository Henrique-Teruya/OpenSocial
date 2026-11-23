import { z } from 'zod'
import { define, id, zone, page, iso, logState, type Context } from '../catalog.ts'
import { one, uid, Fault, accountAccess } from '../config.ts'
import { capabilities, issues } from '../../integrations/index.ts'
const publicPost =
  'p.id,p.group_id,p.account_id,p.payload,p.status,p.version,p.due_at,p.timezone,p.sent_at,p.confirmed_at,p.remote_id,p.remote_url,p.error,p.created_at,a.platform,a.name AS account_name,g.project_id,m.name AS media_name'
const joins =
  ' FROM publications p JOIN social_accounts a ON a.id=p.account_id JOIN publication_groups g ON g.id=p.group_id JOIN media m ON m.id=g.media_id '
async function getPost(c: Context, id: string, lock = false) {
  const p = await one(
    c.q,
    'SELECT * FROM publications WHERE workspace_id=$1 AND id=$2' + (lock ? ' FOR UPDATE' : ''),
    [c.w, id],
  )
  accountAccess(c.a, p.account_id)
  return p
}
const payload = z.object({
  accountId: id,
  caption: z.string().max(12000).optional(),
  hashtags: z.array(z.string().max(100)).max(100).optional(),
  title: z.string().max(200).optional(),
  visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  coverMs: z.number().int().nonnegative().optional(),
  madeForKids: z.boolean().optional(),
})
const compose = {
  mediaId: id,
  caption: z.string().max(12000).default(''),
  hashtags: z.array(z.string().max(100)).max(100).default([]),
  targets: z.array(payload).min(1).max(50),
}
async function prepare(
  c: Context,
  i: { mediaId: string; caption: string; hashtags: string[]; targets: z.infer<typeof payload>[] },
) {
  const m = await one(
    c.q,
    "SELECT * FROM media WHERE workspace_id=$1 AND id=$2 AND status='ready'",
    [c.w, i.mediaId],
  )
  if ((m.metadata?.kind ?? 'video') !== 'video')
    throw new Fault('invalid_media', 'Escolha um vídeo para publicar nesta conta.')
  if (new Set(i.targets.map((t) => t.accountId)).size !== i.targets.length)
    throw new Fault('duplicate_target', 'Escolha cada conta uma vez.')
  const targets = []
  for (const t of i.targets) {
    accountAccess(c.a, t.accountId)
    const a = await one(c.q, 'SELECT * FROM social_accounts WHERE workspace_id=$1 AND id=$2', [
      c.w,
      t.accountId,
    ])
    const tags = (t.hashtags ?? i.hashtags).map((s) => '#' + s.replace(/^#+/, '')).join(' ')
    const final = { ...t, caption: [t.caption ?? i.caption, tags].filter(Boolean).join('\n\n') }
    const errors = issues(a.platform, m.metadata, final)
    if (!capabilities(a).publish) errors.push('A conta precisa de permissão para publicar.')
    targets.push({ accountId: a.id, platform: a.platform, payload: final, errors })
  }
  return { mediaId: m.id, projectId: m.project_id, targets }
}
define(
  'publications_preview',
  'Validar e visualizar o texto final para cada conta.',
  'read',
  false,
  compose,
  prepare,
)
define(
  'publications_draft',
  'Criar intenção e rascunhos independentes por destino.',
  'publish',
  true,
  compose,
  async (c, i) => {
    const p = await prepare(c, i),
      groupId = uid()
    await c.q.query(
      'INSERT INTO publication_groups(id,workspace_id,media_id,project_id,caption,hashtags) VALUES($1,$2,$3,$4,$5,$6)',
      [groupId, c.w, i.mediaId, p.projectId, i.caption, i.hashtags],
    )
    const publications = []
    for (const t of p.targets) {
      const id = uid()
      await c.q.query(
        "INSERT INTO publications(id,workspace_id,group_id,account_id,payload,status) VALUES($1,$2,$3,$4,$5,'draft')",
        [id, c.w, groupId, t.accountId, JSON.stringify(t.payload)],
      )
      await logState(c.q, id, 'draft')
      publications.push({ id, accountId: t.accountId, errors: t.errors })
    }
    return { groupId, publications }
  },
)
define(
  'publications_edit',
  'Editar o texto e configurações de um rascunho.',
  'publish',
  true,
  {
    id,
    version: z.number().int(),
    caption: z.string().max(12000),
    title: z.string().max(200).optional(),
    visibility: z.enum(['public', 'unlisted', 'private']).optional(),
    coverMs: z.number().int().nonnegative().optional(),
    madeForKids: z.boolean().optional(),
  },
  async (c, i) => {
    const p = await getPost(c, i.id, true)
    if (p.status !== 'draft' || p.version !== i.version)
      throw new Fault('conflict', 'O rascunho foi alterado.', 409)
    const { version, id, ...changes } = i
    return one(
      c.q,
      'UPDATE publications SET payload=$2,version=version+1 WHERE id=$1 RETURNING id,version,payload',
      [id, JSON.stringify({ ...p.payload, ...changes })],
    )
  },
)
define(
  'publications_list',
  'Consultar calendário e histórico por período, projeto, conta ou estado.',
  'read',
  false,
  {
    projectId: id.optional(),
    accountId: id.optional(),
    status: z.string().max(40).optional(),
    from: iso.optional(),
    to: iso.optional(),
    ...page,
  },
  async ({ q, w, a }, i) =>
    q.query(
      'SELECT ' +
        publicPost +
        joins +
        ' WHERE p.workspace_id=$1 AND ($2::text[] IS NULL OR p.account_id=ANY($2)) AND ($3::text IS NULL OR g.project_id=$3) AND ($4::text IS NULL OR p.account_id=$4) AND ($5::text IS NULL OR p.status=$5) AND ($6::timestamptz IS NULL OR coalesce(p.due_at,p.created_at)>=$6) AND ($7::timestamptz IS NULL OR coalesce(p.due_at,p.created_at)<$7) ORDER BY coalesce(p.due_at,p.created_at) DESC,p.id LIMIT $8 OFFSET $9',
      [
        w,
        a.accounts,
        i.projectId ?? null,
        i.accountId ?? null,
        i.status ?? null,
        i.from ?? null,
        i.to ?? null,
        i.limit,
        i.offset,
      ],
    ),
)
define(
  'publications_get',
  'Detalhar publicação, tentativas e resultado remoto.',
  'read',
  false,
  { id },
  async (c, i) => {
    await getPost(c, i.id)
    return {
      ...(await one(c.q, 'SELECT ' + publicPost + joins + ' WHERE p.workspace_id=$1 AND p.id=$2', [
        c.w,
        i.id,
      ])),
      attempts: await c.q.query(
        'SELECT state,detail,created_at FROM attempts WHERE publication_id=$1 ORDER BY created_at,id',
        [i.id],
      ),
    }
  },
)
define(
  'publications_schedule',
  'Publicar agora ou agendar e reagendar um destino.',
  'publish',
  true,
  { id, version: z.number().int(), at: iso.optional(), timezone: zone },
  async (c, i) => {
    const p = await getPost(c, i.id, true)
    if (
      !['draft', 'scheduled', 'action_required', 'failed'].includes(p.status) ||
      p.version !== i.version
    )
      throw new Fault('conflict', 'Atualize a publicação antes de agendar.', 409)
    if (p.checkpoint && ['failed', 'action_required'].includes(p.status))
      throw new Fault('requires_reconcile', 'Reconcilie a tentativa anterior.', 409)
    const data = await one(
      c.q,
      'SELECT a.*,m.metadata FROM social_accounts a JOIN publication_groups g ON g.id=$2 JOIN media m ON m.id=g.media_id WHERE a.id=$1',
      [p.account_id, p.group_id],
    )
    const errors = issues(data.platform, data.metadata, p.payload)
    if (!capabilities(data).publish) errors.push('Reconecte a conta para publicar.')
    if (errors.length) throw new Fault('incompatible', errors.join(' '))
    const due = i.at ? new Date(i.at) : new Date()
    if (i.at && due.getTime() < Date.now()) throw new Fault('past', 'Escolha uma data futura.')
    const result = await one(
      c.q,
      "UPDATE publications SET due_at=$2,timezone=$3,status='scheduled',actor_id=$4,grant_id=$5,version=version+1,error=null WHERE id=$1 RETURNING id,status,due_at,version",
      [i.id, due, i.timezone, c.a.userId, c.a.grantId ?? null],
    )
    await c.q.query(
      "INSERT INTO jobs(id,publication_id,kind,due_at) VALUES($1,$2,'publish',$3) ON CONFLICT(id) DO UPDATE SET due_at=excluded.due_at,retries=0",
      [i.id + ':publish', i.id, due],
    )
    await logState(c.q, i.id, 'scheduled')
    return result
  },
)
define(
  'publications_cancel',
  'Cancelar um destino antes do envio.',
  'publish',
  true,
  { id, version: z.number().int() },
  async (c, i) => {
    const p = await getPost(c, i.id, true)
    if (!['draft', 'scheduled'].includes(p.status) || p.version !== i.version)
      throw new Fault('conflict', 'Este envio já começou ou foi alterado.', 409)
    await c.q.query('DELETE FROM jobs WHERE publication_id=$1', [i.id])
    await logState(c.q, i.id, 'cancelled')
    return one(
      c.q,
      "UPDATE publications SET status='cancelled',version=version+1 WHERE id=$1 RETURNING id,status,version",
      [i.id],
    )
  },
)
define(
  'publications_reconcile',
  'Consultar novamente o estado de uma tentativa com referência remota.',
  'publish',
  true,
  { id },
  async (c, i) => {
    const p = await getPost(c, i.id, true)
    if (!['unknown', 'action_required', 'failed'].includes(p.status) || !p.checkpoint)
      throw new Fault(
        'action_required',
        'Consulte a conta da rede. Não há referência recuperável.',
        409,
      )
    await c.q.query(
      "INSERT INTO jobs(id,publication_id,kind,due_at) VALUES($1,$2,'publish',now()) ON CONFLICT(id) DO NOTHING",
      [i.id + ':publish', i.id],
    )
    return one(
      c.q,
      "UPDATE publications SET status='processing',actor_id=$2,grant_id=$3,version=version+1 WHERE id=$1 RETURNING id,status",
      [i.id, c.a.userId, c.a.grantId ?? null],
    )
  },
)
