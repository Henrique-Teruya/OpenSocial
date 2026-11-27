import { checkSuggestedSlot } from './scheduling.ts'
import { deliveryDiagnosis, deliveryFields } from '../delivery.ts'
import { historyFilter, historyWhere, historyParams } from '../history.ts'
import { z } from 'zod'
import { define, id, zone, page, iso, logState, type Context } from '../catalog.ts'
import { one, uid, Fault, accountAccess } from '../config.ts'
import { capabilities, issues } from '../../integrations/index.ts'
import { publicationOptions, tiktokOptions } from '../publication-input.ts'
const publicPost =
  'p.id,p.group_id,p.account_id,p.payload,p.status,p.version,p.due_at,p.timezone,p.sent_at,p.confirmed_at,p.remote_id,p.remote_url,p.error,p.error_code,p.created_at,a.platform,a.name AS account_name,a.handle AS account_handle,g.project_id,m.id AS media_id,m.name AS media_name,' +
  deliveryFields
function present(row: Record<string, any>) {
  const { checkpoint, ...safe } = row
  return { ...safe, diagnosis: deliveryDiagnosis(row) }
}
const joins =
  ' FROM publications p JOIN social_accounts a ON a.id=p.account_id JOIN publication_groups g ON g.id=p.group_id JOIN media m ON m.id=g.media_id '
async function getPost(c: Context, id: string, lock = false) {
  const p = await one(
    c.q,
    'SELECT p.*,a.platform FROM publications p JOIN social_accounts a ON a.id=p.account_id WHERE p.workspace_id=$1 AND p.id=$2' +
      (lock ? ' FOR UPDATE OF p' : ''),
    [c.w, id],
  )
  accountAccess(c.a, p.account_id)
  return p
}
const payload = z.object({ ...publicationOptions.shape, accountId: id })
export function finalCaption(caption: string, hashtags: string[]) {
  const tags = hashtags.map((tag) => '#' + tag.replace(/^#+/, '')).join(' ')
  return [caption, tags].filter(Boolean).join('\n\n')
}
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
    const final = { ...t, caption: finalCaption(t.caption ?? i.caption, t.hashtags ?? i.hashtags) }
    const errors = issues(a, m.metadata, final)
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
  { ...historyFilter, ...page },
  async ({ q, w, a }, i) => {
    if (i.accountId) accountAccess(a, i.accountId)
    const rows = await q.query(
      'SELECT ' +
        publicPost +
        joins +
        historyWhere(i.timeBasis) +
        ' ORDER BY coalesce(p.due_at,p.created_at) DESC,p.id LIMIT $8 OFFSET $9',
      [...historyParams(w, a.accounts, i), i.limit, i.offset],
    )
    return rows.map(present)
  },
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
      ...present(
        await one(c.q, 'SELECT ' + publicPost + joins + ' WHERE p.workspace_id=$1 AND p.id=$2', [
          c.w,
          i.id,
        ]),
      ),
      attempts: await c.q.query(
        'SELECT state,detail,created_at,attempt_id,source,code,http_status,support_id,next_at FROM attempts WHERE publication_id=$1 ORDER BY created_at,id',
        [i.id],
      ),
    }
  },
)
const scheduleInput = {
  id,
  version: z.number().int(),
  at: iso.optional(),
  mode: z.enum(['best', 'schedule', 'now']).optional(),
  timezone: zone,
  tiktokConsent: z.literal(true).optional(),
  tiktok: tiktokOptions.optional(),
}
type ScheduleInput = z.infer<z.ZodObject<typeof scheduleInput>>
export async function schedulePublication(c: Context, i: ScheduleInput) {
  const p = await getPost(c, i.id, true)
  if (
    (!['draft', 'scheduled', 'action_required', 'failed'].includes(p.status) &&
      !(p.status === 'unknown' && deliveryDiagnosis(p).canRetry)) ||
    p.version !== i.version
  )
    throw new Fault('conflict', 'Atualize a publicação antes de agendar.', 409)
  if (['failed', 'action_required'].includes(p.status) && !deliveryDiagnosis(p).canRetry)
    throw new Fault('requires_reconcile', 'Reconcilie a tentativa anterior.', 409)
  const data = await one(
    c.q,
    'SELECT a.*,m.metadata FROM social_accounts a JOIN publication_groups g ON g.id=$2 JOIN media m ON m.id=g.media_id WHERE a.id=$1' +
      (i.mode === 'best' ? ' FOR UPDATE OF a' : ' FOR SHARE OF a'),
    [p.account_id, p.group_id],
  )
  if ((i.mode === 'now' && i.at) || ((i.mode === 'best' || i.mode === 'schedule') && !i.at))
    throw new Fault(
      'invalid_input',
      'Informe a data revisada para agendar ou escolha publicar agora.',
    )
  const approvedPayload =
    data.platform === 'tiktok'
      ? { tiktok: i.tiktok ?? p.payload.tiktok, tiktokConsentAt: new Date().toISOString() }
      : {}
  const errors = issues(data, data.metadata, { ...p.payload, ...approvedPayload })
  if (!capabilities(data).publish) errors.push('Reconecte a conta para publicar.')
  if (data.platform === 'tiktok' && (!i.tiktokConsent || c.a.grantId))
    errors.push('Revise o vídeo e confirme o envio ao TikTok na tela de publicação do estúdio.')
  if (errors.length) throw new Fault('incompatible', errors.join(' '))
  const due = i.at ? new Date(i.at) : new Date()
  if (i.at && due.getTime() < Date.now()) throw new Fault('past', 'Escolha uma data futura.')
  if (i.mode === 'best') {
    await checkSuggestedSlot(c, p.account_id, i.id, due)
  }
  return queuePublication(c, i.id, due, i.timezone, approvedPayload)
}

export async function queuePublication(
  c: Context,
  id: string,
  due: Date,
  timezone: string,
  approvedPayload: Record<string, unknown> = {},
) {
  const result = await one(
    c.q,
    "UPDATE publications SET run_started_at=null,original_due_at=coalesce(original_due_at,$2),due_at=$2,timezone=$3,status='scheduled',actor_id=$4,grant_id=$5,version=version+1,error=null,error_code=null,payload=payload || $6::jsonb WHERE id=$1 RETURNING id,status,due_at,version",
    [id, due, timezone, c.a.userId, c.a.grantId ?? null, JSON.stringify(approvedPayload)],
  )
  await c.q.query(
    "INSERT INTO jobs(id,publication_id,kind,due_at) VALUES($1,$2,'publish',$3) ON CONFLICT(id) DO UPDATE SET due_at=excluded.due_at,retries=0,inspect_only=false",
    [id + ':publish', id, due],
  )
  await logState(c.q, id, 'scheduled')
  return result
}
define(
  'publications_schedule',
  'Publicar agora ou agendar e reagendar um destino.',
  'publish',
  true,
  scheduleInput,
  schedulePublication,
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
    if (!deliveryDiagnosis(p).canReconcile)
      throw new Fault(
        'action_required',
        'Consulte a conta da rede. Não há referência recuperável.',
        409,
      )
    await c.q.query(
      "INSERT INTO jobs(id,publication_id,kind,due_at,inspect_only) VALUES($1,$2,'publish',now(),true) ON CONFLICT(id) DO NOTHING",
      [i.id + ':publish', i.id],
    )
    return one(
      c.q,
      "UPDATE publications SET status='processing',run_started_at=now(),actor_id=$2,grant_id=$3,version=version+1 WHERE id=$1 RETURNING id,status",
      [i.id, c.a.userId, c.a.grantId ?? null],
    )
  },
)
