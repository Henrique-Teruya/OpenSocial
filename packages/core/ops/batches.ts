import { deliveryDiagnosis, deliveryFields } from '../delivery.ts'
import { z } from 'zod'
import type { Row } from '../../database/index.ts'
import { issues, tiktokPosting } from '../../integrations/index.ts'
import { deleteObject, maxBytes } from '../../storage/index.ts'
import { define, id, logState, memberOnly, type Context } from '../catalog.ts'
import { accountAccess, Fault, hash, one, origin, seal, token, uid, unseal } from '../config.ts'
import { accountDiagnostic, problem } from '../diagnostics.ts'
import {
  batchManifest,
  batchTargetKey,
  tiktokOptions,
  type BatchManifest,
} from '../publication-input.ts'
import { finalCaption, queuePublication } from './publications.ts'

type Problem = ReturnType<typeof problem>
type Diagnostic = Awaited<ReturnType<typeof accountDiagnostic>>
type Source = BatchManifest['items'][number]['source']
const batchId = z.uuid()
const targetInput = { batchId, ...batchTargetKey.shape }
const planProblem = (code: string, message: string, action = 'edit_manifest') =>
  problem(code, message, action, 'batches_plan')
const reviewUrl = (id: string) => origin() + '/estudio?view=settings&batch=' + id + '#agent-batches'
const normalize = (handle: string) => handle.normalize('NFC').toLowerCase()

async function inspectMedia(c: Context, projectId: string, source: Source, lock = false) {
  if ('upload' in source)
    return { id: null, metadata: source.upload.metadata, name: source.upload.name }
  const [media] = await c.q.query(
    "SELECT id,metadata,name FROM media WHERE workspace_id=$1 AND project_id=$2 AND id=$3 AND status='ready'" +
      (lock ? ' FOR SHARE' : ''),
    [c.w, projectId, source.mediaId],
  )
  return media?.metadata && (media.metadata.kind ?? 'video') === 'video' ? media : null
}

function postProblems(account: Row, meta: Row, payload: Row, diagnosis: Diagnostic, at: Date) {
  const problems: Problem[] = []
  if (at.getTime() <= Date.now()) problems.push(planProblem('past', 'Escolha uma data futura.'))
  const errors = issues(account, meta, payload)
  if (errors.length) problems.push(planProblem('incompatible', errors.join(' ')))
  if (diagnosis.diagnosis.blocked) problems.push(diagnosis.diagnosis.blocked)
  const creator = diagnosis.publisher
  if (
    creator &&
    (!creator.privacy.includes(payload.tiktok?.privacy) ||
      meta.duration > creator.maxDuration ||
      (payload.tiktok?.comment && creator.commentDisabled) ||
      (payload.tiktok?.duet && creator.duetDisabled) ||
      (payload.tiktok?.stitch && creator.stitchDisabled))
  ) {
    problems.push(
      planProblem(
        'tiktok_options_changed',
        'Revise a duração, visibilidade e interações permitidas neste perfil do TikTok.',
      ),
    )
  }
  return problems
}

function needsOwner(c: Context, account: Row, at: Date) {
  if (account.platform === 'tiktok') return 'tiktok_consent'
  if (c.a.grantId && c.a.grantExpiresAt && at.getTime() >= Date.parse(c.a.grantExpiresAt))
    return 'delegation_expires_before_schedule'
  return null
}

async function evaluate(c: Context, manifest: BatchManifest) {
  await one(c.q, 'SELECT id FROM projects WHERE workspace_id=$1 AND id=$2', [
    c.w,
    manifest.projectId,
  ])
  if (new Set(manifest.items.map((item) => item.itemId)).size !== manifest.items.length)
    throw new Fault('duplicate_item', 'Use um identificador diferente para cada vídeo do lote.')
  const accounts = await c.q.query(
    'SELECT id,name,platform,remote_id,handle,status,scopes FROM social_accounts WHERE workspace_id=$1 AND ($2::text[] IS NULL OR id=ANY($2)) ORDER BY id',
    [c.w, c.a.accounts],
  )
  const diagnostics = new Map<string, Diagnostic>()
  const verify = async (account: Row) => {
    const known = diagnostics.get(account.id)
    if (known) return known
    const result = await accountDiagnostic(c, account, true)
    diagnostics.set(account.id, result)
    return result
  }
  const items = []
  for (const item of manifest.items) {
    const media = await inspectMedia(c, manifest.projectId, item.source)
    const commonProblems = !media
      ? [planProblem('media_not_ready', 'Escolha um vídeo pronto no projeto do lote.')]
      : media.metadata.size > maxBytes() && 'upload' in item.source
        ? [planProblem('too_large', 'O arquivo excede o limite de envio desta instalação.')]
        : []
    if ('upload' in item.source && !c.a.scopes.includes('media'))
      commonProblems.push(
        planProblem(
          'media_scope_required',
          'Autorize o envio de mídia nesta conexão.',
          'authorize_agent',
        ),
      )
    const seen = new Set<string>()
    const entries = []
    for (const target of item.targets) {
      const selector = target.account
      const matches = []
      for (const account of accounts) {
        if ('accountId' in selector) {
          if (account.id === selector.accountId) matches.push(account)
          continue
        }
        if (selector.platform !== account.platform) continue
        const { handle } = await verify(account)
        if (handle && normalize(handle) === normalize(selector.handle)) matches.push(account)
      }
      const account = matches.length === 1 ? matches[0] : null
      const problems = [...commonProblems]
      const at = new Date(target.at)
      const diagnostic = account ? await verify(account) : null
      const confirmation = account ? needsOwner(c, account, at) : null
      const payload = {
        ...target.options,
        caption: finalCaption(
          target.options.caption ?? item.caption,
          target.options.hashtags ?? item.hashtags,
        ),
      }
      if (!account || !diagnostic) {
        const mismatch =
          matches.length > 1
            ? planProblem(
                'account_ambiguous',
                'Mais de uma conta corresponde ao handle. Use o ID da conta.',
              )
            : !('accountId' in selector) && selector.platform === 'tiktok' && !tiktokPosting()
              ? planProblem(
                  'tiktok_posting_disabled',
                  'Esta instalação ainda aguarda a ativação do Direct Post.',
                  'configure_tiktok',
                )
              : planProblem(
                  'account_not_found',
                  'Destino indisponível nesta conexão. Confira a rede, o ID e as contas autorizadas.',
                  'check_accounts',
                )
        problems.push(mismatch)
      } else {
        if (seen.has(account.id))
          problems.push(planProblem('duplicate_target', 'Use esta conta uma vez por vídeo.'))
        seen.add(account.id)
        if (media) problems.push(...postProblems(account, media.metadata, payload, diagnostic, at))
      }
      entries.push({
        itemId: item.itemId,
        accountId: (account?.id as string | undefined) ?? null,
        accountName: account?.name ?? null,
        handle: diagnostic?.handle ?? ('handle' in selector ? selector.handle : null),
        platform: account?.platform ?? ('platform' in selector ? selector.platform : null),
        at: at.toISOString(),
        timezone: manifest.timezone,
        payload,
        mediaId: media?.id ?? null,
        mediaName: media?.name ?? null,
        mediaStatus: media?.id ? 'ready' : null,
        publicationId: null,
        remoteId: null,
        remoteUrl: null,
        state: problems.length ? 'blocked' : confirmation ? 'needs_approval' : 'planned',
        confirmation,
        problems,
      })
    }
    items.push({ ...item, entries })
  }
  return items
}

const batchRows = `SELECT t.*,b.project_id,i.media_id,i.source,i.group_id,m.name AS media_name,m.status AS media_status,
  a.name AS account_name,coalesce(a.handle,t.initial_handle) AS handle,a.platform,p.status AS post_status,p.remote_id,p.remote_url,p.error,p.error_code,
  p.due_at AS post_due_at,p.timezone AS post_timezone,p.sent_at,${deliveryFields}
  FROM publication_batch_targets t JOIN publication_batches b ON b.workspace_id=t.workspace_id AND b.id=t.batch_id
  JOIN publication_batch_items i ON i.workspace_id=t.workspace_id AND i.batch_id=t.batch_id AND i.id=t.item_id
  JOIN social_accounts a ON a.workspace_id=t.workspace_id AND a.id=t.account_id
  LEFT JOIN publications p ON p.workspace_id=t.workspace_id AND p.id=t.publication_id
  LEFT JOIN media m ON m.workspace_id=i.workspace_id AND m.id=i.media_id`

function asEntry(row: Row) {
  const diagnosis = deliveryDiagnosis({ ...row, status: row.post_status, due_at: row.post_due_at })
  const problems: Problem[] = row.problem ? [row.problem] : []
  if (row.error) {
    const code = row.error_code || row.post_status || 'publication_failed'
    const action =
      diagnosis.action &&
      !['delegation_inactive', 'provider_authorization_required', 'account_not_connected'].includes(
        code,
      )
        ? diagnosis.action
        : code === 'delegation_inactive'
          ? 'authorize_agent'
          : ['provider_authorization_required', 'account_not_connected'].includes(code)
            ? 'reconnect'
            : row.post_status === 'action_required'
              ? 'review_account'
              : 'review_publication'
    problems.push(problem(code, row.error, action, 'publish'))
  }
  return {
    itemId: row.item_id,
    accountId: row.account_id,
    accountName: row.account_name,
    platform: row.platform,
    handle: row.handle ?? (row.platform === 'instagram' ? '@' + row.account_name : null),
    mediaId: row.media_id,
    mediaStatus: row.media_status ?? null,
    mediaName: row.media_name ?? row.source.upload?.name ?? null,
    publicationId: row.publication_id,
    diagnosis: row.publication_id ? diagnosis : null,
    remoteId: row.remote_id,
    remoteUrl: row.remote_url,
    at: new Date(row.post_due_at ?? row.due_at).toISOString(),
    timezone: row.post_timezone ?? row.timezone,
    state: row.post_status ?? row.state,
    payload: row.payload,
    confirmation:
      row.state === 'awaiting_owner'
        ? row.platform === 'tiktok'
          ? 'tiktok_consent'
          : 'delegation_expires_before_schedule'
        : null,
    problems,
  }
}

async function status(c: Context, id: string) {
  const rows = await c.q.query(
    batchRows +
      ' WHERE t.workspace_id=$1 AND t.batch_id=$2 AND ($3::text[] IS NULL OR t.account_id=ANY($3)) ORDER BY t.due_at,t.item_id,t.account_id',
    [c.w, id, c.a.accounts],
  )
  if (!rows.length) throw new Fault('not_found', 'Lote não encontrado nesta conexão.', 404)
  return {
    batchId: id,
    projectId: rows[0].project_id,
    existing: true,
    canApply: true,
    entries: rows.map(asEntry),
  }
}

async function existingBatch(c: Context, manifest: BatchManifest) {
  const [existing] = await c.q.query(
    'SELECT fingerprint FROM publication_batches WHERE workspace_id=$1 AND id=$2',
    [c.w, manifest.batchId],
  )
  if (!existing) return null
  const result = await status(c, manifest.batchId)
  if (existing.fingerprint !== hash(JSON.stringify(manifest)))
    throw new Fault(
      'batch_conflict',
      'Este ID de lote já está vinculado a outro manifesto ou conteúdo.',
      409,
    )
  return result
}

const manifestInput = { manifest: batchManifest }
define(
  'batches_plan',
  'Pré-validar um manifesto antes do primeiro envio. Consultar o estado se o lote já existe.',
  'read',
  false,
  manifestInput,
  async (c, { manifest }) => {
    const existing = await existingBatch(c, manifest)
    if (existing) return existing
    const entries = (await evaluate(c, manifest)).flatMap((item) => item.entries)
    return {
      batchId: manifest.batchId,
      projectId: manifest.projectId,
      existing: false,
      canApply: entries.every((entry) => !entry.problems.length),
      entries,
    }
  },
)

define(
  'batches_register',
  'Registrar um lote validado com identidades persistentes para cada destino.',
  'publish',
  true,
  manifestInput,
  async (c, { manifest }) => {
    const existing = await existingBatch(c, manifest)
    if (existing) return existing
    const items = await evaluate(c, manifest)
    const entries = items.flatMap((item) => item.entries)
    if (entries.some((entry) => entry.problems.length))
      // A validação de um lote inválido não deixa um registro de aplicação nem reserva mídia.
      throw new Fault(
        'batch_invalid',
        'O lote precisa passar pela pré-validação antes de ser registrado.',
        422,
      )
    const created = await c.q.query(
      'INSERT INTO publication_batches(workspace_id,id,project_id,fingerprint,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',
      [c.w, manifest.batchId, manifest.projectId, hash(JSON.stringify(manifest)), c.a.userId],
    )
    if (!created.length) return (await existingBatch(c, manifest))!
    for (const item of items) {
      const mediaId = 'mediaId' in item.source ? item.source.mediaId : uid()
      await c.q.query(
        'INSERT INTO publication_batch_items(workspace_id,batch_id,id,source,media_id) VALUES($1,$2,$3,$4,$5)',
        [c.w, manifest.batchId, item.itemId, JSON.stringify(item.source), mediaId],
      )
      for (const entry of item.entries) {
        await c.q.query(
          'INSERT INTO publication_batch_targets(workspace_id,batch_id,item_id,account_id,payload,due_at,timezone,initial_handle) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            c.w,
            manifest.batchId,
            item.itemId,
            entry.accountId,
            JSON.stringify(entry.payload),
            entry.at,
            manifest.timezone,
            entry.handle,
          ],
        )
      }
    }
    return status(c, manifest.batchId)
  },
)

// The reservation belongs to the item. Transport tickets can change without changing the media ID.
define(
  'batches_upload',
  'Obter ou renovar o envio binário de um item do lote.',
  'media',
  true,
  { batchId, itemId: id },
  async (c, i) => {
    const item = await one(
      c.q,
      `SELECT i.*,b.project_id FROM publication_batch_items i
    JOIN publication_batches b ON b.workspace_id=i.workspace_id AND b.id=i.batch_id
    WHERE i.workspace_id=$1 AND i.batch_id=$2 AND i.id=$3
      AND EXISTS(SELECT 1 FROM publication_batch_targets t WHERE t.workspace_id=i.workspace_id AND t.batch_id=i.batch_id AND t.item_id=i.id AND ($4::text[] IS NULL OR t.account_id=ANY($4)))
    FOR UPDATE OF i`,
      [c.w, i.batchId, i.itemId, c.a.accounts],
    )
    const [media] = await c.q.query(
      'SELECT *,expires_at>now() AS current_ticket FROM media WHERE workspace_id=$1 AND id=$2 FOR UPDATE',
      [c.w, item.media_id],
    )
    const result = { mediaId: item.media_id as string }
    if (media?.status === 'ready') return { ...result, state: media.status }
    if (!item.source.upload)
      throw new Fault('media_not_ready', 'A mídia da biblioteca está indisponível.', 409)
    const interrupted = media?.status === 'uploading' && !media.current_ticket
    if (media?.status === 'uploading' && !interrupted) return { ...result, state: media.status }
    if (media && media.status !== 'upload_pending' && !interrupted)
      throw new Fault('media_not_ready', 'Aguarde a liberação da mídia antes de reenviar.', 409)
    const grant = c.a.grantId ?? null
    let ticket =
      media?.current_ticket && item.upload_grant === grant && item.upload_ticket
        ? unseal<string>(item.upload_ticket)
        : undefined
    if (!ticket) {
      ticket = token()
      // A previous stream may still finish. Give its replacement a separate object key.
      if (interrupted) await deleteObject(media.object_key)
      await c.q.query(
        `INSERT INTO media(id,workspace_id,project_id,name,object_key,status,ticket,expires_at,uploaded_by,upload_grant,expected_sha256)
       VALUES($1,$2,$3,$4,$5,'upload_pending',$6,now()+interval '1 hour',$7,$8,$9)
       ON CONFLICT(id) DO UPDATE SET object_key=excluded.object_key,status=excluded.status,ticket=excluded.ticket,expires_at=excluded.expires_at,uploaded_by=excluded.uploaded_by,upload_grant=excluded.upload_grant`,
        [
          item.media_id,
          c.w,
          item.project_id,
          item.source.upload.name,
          media && !interrupted ? media.object_key : uid(),
          hash(ticket),
          c.a.userId,
          grant,
          item.source.upload.sha256,
        ],
      )
      await c.q.query(
        'UPDATE publication_batch_items SET upload_ticket=$4,upload_grant=$5 WHERE workspace_id=$1 AND batch_id=$2 AND id=$3',
        [c.w, i.batchId, i.itemId, seal(ticket), grant],
      )
    }
    return {
      ...result,
      state: 'upload_pending',
      uploadUrl: origin() + '/api/media/' + item.media_id + '/upload?ticket=' + ticket,
    }
  },
)

async function targetRow(c: Context, i: { batchId: string; itemId: string; accountId: string }) {
  accountAccess(c.a, i.accountId)
  return one(
    c.q,
    batchRows +
      ' WHERE t.workspace_id=$1 AND t.batch_id=$2 AND t.item_id=$3 AND t.account_id=$4 FOR UPDATE OF i,t',
    [c.w, i.batchId, i.itemId, i.accountId],
  )
}

async function setState(c: Context, row: Row, state: string, issue?: Problem) {
  await c.q.query(
    'UPDATE publication_batch_targets SET state=$5,problem=$6,requested_by=coalesce(requested_by,$7),requested_grant=coalesce(requested_grant,$8) WHERE workspace_id=$1 AND batch_id=$2 AND item_id=$3 AND account_id=$4',
    [
      c.w,
      row.batch_id,
      row.item_id,
      row.account_id,
      state,
      issue ? JSON.stringify(issue) : null,
      c.a.userId,
      c.a.grantId ?? null,
    ],
  )
  return asEntry({ ...row, state, problem: issue ?? null })
}

async function currentProblems(c: Context, row: Row, payload: Row) {
  const media = await inspectMedia(c, row.project_id, { mediaId: row.media_id }, true)
  if (!media)
    return {
      problem: problem(
        'media_not_ready',
        'O vídeo precisa estar pronto antes do agendamento.',
        'upload',
        'batches_apply',
      ),
    }
  const account = await one(
    c.q,
    'SELECT * FROM social_accounts WHERE workspace_id=$1 AND id=$2 FOR SHARE',
    [c.w, row.account_id],
  )
  // Preflight checks each publisher once. TikTok options can change per creator and must still
  // be checked when preparing or approving an individual post.
  const diagnostic = await accountDiagnostic(c, account, account.platform === 'tiktok')
  const [first] = postProblems(account, media.metadata, payload, diagnostic, new Date(row.due_at))
  return { account, problem: first }
}

async function scheduleTarget(c: Context, row: Row, payload: Row, approved: boolean) {
  const group = row.group_id ?? uid()
  if (!row.group_id) {
    await c.q.query(
      'INSERT INTO publication_groups(id,workspace_id,media_id,project_id,caption,hashtags) VALUES($1,$2,$3,$4,$5,$6)',
      [group, c.w, row.media_id, row.project_id, payload.caption, payload.hashtags ?? []],
    )
    await c.q.query(
      'UPDATE publication_batch_items SET group_id=$4 WHERE workspace_id=$1 AND batch_id=$2 AND id=$3',
      [c.w, row.batch_id, row.item_id, group],
    )
  }
  const id = uid()
  await c.q.query(
    "INSERT INTO publications(id,workspace_id,group_id,account_id,payload,status) VALUES($1,$2,$3,$4,$5,'draft')",
    [id, c.w, group, row.account_id, JSON.stringify(payload)],
  )
  await logState(c.q, id, 'draft')
  await queuePublication(c, id, new Date(row.due_at), row.timezone)
  await c.q.query(
    `UPDATE publication_batch_targets SET publication_id=$5,state='applied',payload=$6,problem=null,
    requested_by=coalesce(requested_by,$7),requested_grant=coalesce(requested_grant,$8),
    approved_by=$9,approved_at=CASE WHEN $9::text IS NULL THEN NULL ELSE now() END
    WHERE workspace_id=$1 AND batch_id=$2 AND item_id=$3 AND account_id=$4`,
    [
      c.w,
      row.batch_id,
      row.item_id,
      row.account_id,
      id,
      JSON.stringify(payload),
      c.a.userId,
      c.a.grantId ?? null,
      approved ? c.a.userId : null,
    ],
  )
  return asEntry({
    ...row,
    state: 'applied',
    post_status: 'scheduled',
    payload,
    publication_id: id,
    problem: null,
  })
}

define(
  'batches_apply',
  'Agendar um destino do lote ou encaminhar ao titular. Repetir preserva a publicação original.',
  'publish',
  true,
  targetInput,
  async (c, i) => {
    const row = await targetRow(c, i)
    if (row.publication_id || row.state === 'declined') return asEntry(row)
    if (row.state === 'awaiting_owner')
      return { ...asEntry(row), approvalUrl: reviewUrl(i.batchId) }
    const check = await currentProblems(c, row, row.payload)
    if (check.problem) return setState(c, row, 'blocked', check.problem)
    if (needsOwner(c, check.account!, new Date(row.due_at)))
      return { ...(await setState(c, row, 'awaiting_owner')), approvalUrl: reviewUrl(i.batchId) }
    return scheduleTarget(c, row, row.payload, false)
  },
)

define(
  'batches_status',
  'Consultar o resultado persistido de cada destino de um lote.',
  'read',
  false,
  { batchId },
  (c, i) => status(c, i.batchId),
)

function owner(c: Context) {
  memberOnly(c.a)
  if (c.a.role !== 'owner')
    throw new Fault('forbidden', 'Somente o titular pode revisar o lote.', 403)
}

define(
  'batches_pending',
  'Listar os lotes que aguardam aprovação do titular.',
  'admin',
  false,
  {},
  async (c) => {
    owner(c)
    return c.q.query(
      `SELECT b.id AS "batchId", b.created_at AS "createdAt", count(*)::int AS pending FROM publication_batches b
     JOIN publication_batch_targets t ON t.workspace_id=b.workspace_id AND t.batch_id=b.id
     WHERE b.workspace_id=$1 AND t.state='awaiting_owner' GROUP BY b.id,b.created_at ORDER BY b.created_at DESC LIMIT 50`,
      [c.w],
    )
  },
)

define(
  'batches_approve',
  'Aprovar ou recusar os destinos exibidos ao titular. TikTok exige confirmação separada por vídeo.',
  'admin',
  true,
  {
    batchId,
    targets: z.array(batchTargetKey).min(1).max(1000),
    approve: z.boolean(),
    tiktokConsent: z.literal(true).optional(),
    tiktok: tiktokOptions.optional(),
  },
  async (c, i) => {
    owner(c)
    const keys = [...i.targets].sort(
      (a, b) => a.itemId.localeCompare(b.itemId) || a.accountId.localeCompare(b.accountId),
    )
    if (new Set(keys.map((key) => JSON.stringify(key))).size !== keys.length)
      throw new Fault('duplicate_target', 'Selecione cada destino uma vez.')
    // Lock the batch before obtaining item locks shared with an independent destination apply.
    await one(
      c.q,
      'SELECT id FROM publication_batches WHERE workspace_id=$1 AND id=$2 FOR UPDATE',
      [c.w, i.batchId],
    )
    const rows = []
    for (const key of keys) rows.push(await targetRow(c, { batchId: i.batchId, ...key }))
    const pending = rows.filter((row) => row.state === 'awaiting_owner')
    if (
      i.approve &&
      pending.some((row) => row.platform === 'tiktok') &&
      (rows.length !== 1 || !i.tiktokConsent)
    )
      throw new Fault(
        'tiktok_consent_required',
        'Confira o vídeo e confirme cada envio ao TikTok separadamente.',
        409,
      )
    if (pending.length !== rows.length)
      throw new Fault(
        'batch_review_changed',
        'Alguns destinos já foram revisados. Atualize o lote.',
        409,
      )
    for (const row of pending) {
      if (!i.approve) {
        await setState(c, row, 'declined')
        continue
      }
      const payload =
        row.platform === 'tiktok'
          ? {
              ...row.payload,
              tiktok: i.tiktok ?? row.payload.tiktok,
              tiktokConsentAt: new Date().toISOString(),
            }
          : row.payload
      const check = await currentProblems(c, row, payload)
      if (check.problem) await setState(c, row, 'awaiting_owner', check.problem)
      else await scheduleTarget(c, row, payload, true)
    }
    return status(c, i.batchId)
  },
)
