import { z } from 'zod'
import { define, id, iso, memberOnly, zone, logState } from '../catalog.ts'
import { one, accountAccess, Fault, seal, unseal } from '../config.ts'
import {
  accountAccessToken,
  postReadScope,
  remotePage,
  ProviderError,
} from '../../integrations/index.ts'
import { schedulePublication } from './publications.ts'
import { deliveryDiagnosis } from '../delivery.ts'
import { tiktokOptions } from '../publication-input.ts'

import { historyFilter, historyParams, historyWhere } from '../history.ts'
define(
  'publications_summary',
  'Contar todo o período por estado e identificar os destinos com atraso.',
  'read',
  false,
  historyFilter,
  async ({ q, w, a }, i) => {
    if (i.accountId) accountAccess(a, i.accountId)
    const groups = await q.query(
      `SELECT p.status,count(*)::int AS count,array_agg(p.id ORDER BY p.id) AS ids, array_remove(array_agg(CASE WHEN p.status='scheduled' AND p.due_at<now() THEN p.id END),null) AS overdue FROM publications p JOIN publication_groups g ON g.id=p.group_id` +
        historyWhere(i.timeBasis) +
        ' GROUP BY p.status ORDER BY p.status',
      historyParams(w, a.accounts, i),
    )
    return {
      total: groups.reduce((n, r) => n + r.count, 0),
      groups,
      coverage: a.accounts ? 'selected_accounts' : 'workspace',
      accounts: a.accounts,
    }
  },
)
define(
  'delivery_health',
  'Consultar atividade do publicador, atraso da fila e alertas por destino.',
  'read',
  false,
  {},
  async ({ q, w, a }) => {
    const [worker] = await q.query("SELECT * FROM delivery_worker WHERE id='dispatcher'")
    const [queue] = await q.query(
      `SELECT count(*)::int AS overdue,min(j.due_at) AS oldest_at FROM delivery_pending j WHERE j.due_at<now() AND (j.lease_until IS NULL OR j.lease_until<now()) AND j.workspace_id=$1 AND ($2::text[] IS NULL OR j.account_id=ANY($2))`,
      [w, a.accounts],
    )
    const alerts = await q.query(
      `SELECT a.id,a.account_id,a.status,a.error_code,a.kind,coalesce(d.opened_at,a.since) AS since
      FROM delivery_attention a LEFT JOIN delivery_alerts d ON d.publication_id=a.id AND d.kind=a.kind AND d.resolved_at IS NULL
      WHERE a.workspace_id=$1 AND ($2::text[] IS NULL OR a.account_id=ANY($2)) ORDER BY since,a.id`,
      [w, a.accounts],
    )
    const age = worker?.heartbeat_at ? Date.now() - Number(new Date(worker.heartbeat_at)) : null
    return {
      state:
        age === null
          ? 'unobserved'
          : age > 90000
            ? 'offline'
            : worker.storage_ready === false
              ? 'storage_unavailable'
              : !worker.dispatch_at || Date.now() - Date.parse(worker.dispatch_at) > 90000
                ? 'dispatch_stalled'
                : 'ready',
      heartbeatAt: worker?.heartbeat_at ?? null,
      lastDispatchAt: worker?.dispatch_at ?? null,
      storageReady: worker?.storage_ready ?? null,
      ...queue,
      oldestDelaySeconds: queue.oldest_at
        ? Math.max(0, Math.floor((Date.now() - Date.parse(queue.oldest_at)) / 1000))
        : 0,
      alerts,
      coverage: a.accounts ? 'selected_accounts' : 'workspace',
    }
  },
)
define(
  'accounts_remote_posts',
  'Consultar uma página de publicações diretamente na conta da rede.',
  'read',
  false,
  { accountId: id, from: iso, to: iso, cursor: z.string().min(1).max(2048).optional() },
  async ({ q, w, a }, i) => {
    accountAccess(a, i.accountId)
    const row = await one(q, 'SELECT * FROM social_accounts WHERE id=$1 AND workspace_id=$2', [
      i.accountId,
      w,
    ])
    historyParams(w, a.accounts, i)
    const base = {
      accountId: row.id,
      from: i.from,
      to: i.to,
      coverage: row.platform === 'tiktok' ? 'public_only' : 'provider_visible',
      items: [],
      next: null,
    }
    const scope = postReadScope(row)
    if (!scope) return { ...base, state: 'unsupported', reason: 'platform_unsupported' }
    if (row.status !== 'connected' || !row.scopes?.includes(scope))
      return { ...base, state: 'authorization_required', reason: scope }
    try {
      const page = await remotePage(row, await accountAccessToken(q, row), i.from, i.to, i.cursor)
      return {
        ...base,
        ...page,
        state: 'ready',
        items: page.items.map((v) => ({
          ...v,
          receipt: seal({
            type: 'remote_post',
            workspace: w,
            account: row.id,
            remote: v.id,
            visibility: v.visibility ?? null,
            url: v.url ?? null,
            expires: Date.now() + 600000,
          }),
        })),
      }
    } catch (e) {
      if (
        (e instanceof ProviderError && [401, 403].includes(e.status)) ||
        (e instanceof Fault && e.code === 'authorization_required')
      )
        return { ...base, state: 'authorization_required', reason: scope }
      if (e instanceof Fault) throw e
      throw new Fault(
        'provider_unavailable',
        'A rede não concluiu a consulta. Tente novamente.',
        502,
      )
    }
  },
)
define(
  'publications_review',
  'Registrar a conferência do titular e vincular um resultado ou retomar o mesmo destino.',
  'publish',
  true,
  {
    id,
    version: z.number().int(),
    decision: z.enum(['link', 'retry_absent', 'resume', 'revise']),
    receipt: z.string().max(5000).optional(),
    confirm: z.literal(true),
    timezone: zone,
    at: iso.optional(),
    tiktokConsent: z.literal(true).optional(),
    tiktok: tiktokOptions.optional(),
  },
  async (c, i) => {
    memberOnly(c.a)
    if (c.a.role !== 'owner')
      throw new Fault('forbidden', 'Somente o titular pode confirmar a revisão.', 403)
    const p = await one(
      c.q,
      'SELECT p.*,a.platform FROM publications p JOIN social_accounts a ON a.id=p.account_id WHERE p.id=$1 AND p.workspace_id=$2 FOR UPDATE OF p',
      [i.id, c.w],
    )
    accountAccess(c.a, p.account_id)
    if (p.version !== i.version || !['unknown', 'action_required', 'failed'].includes(p.status))
      throw new Fault('conflict', 'Atualize o resultado antes de confirmar.', 409)
    if (i.decision === 'revise') {
      if (!deliveryDiagnosis(p).canRevise)
        throw new Fault('conflict', 'A rede precisa confirmar a rejeição antes da revisão.', 409)
      await logState(c.q, p.id, 'owner_revising', c.a.userId)
      return one(
        c.q,
        "UPDATE publications SET status='draft',delivery_stage=null,checkpoint=null,remote_started=false,error=null,error_code=null,version=version+1 WHERE id=$1 RETURNING id,status,version",
        [p.id],
      )
    }
    if (i.decision === 'link') {
      let proof
      try {
        proof = unseal(i.receipt ?? '')
      } catch {
        throw new Fault('invalid_receipt', 'Escolha um resultado da consulta remota.')
      }
      if (
        proof.type !== 'remote_post' ||
        proof.workspace !== c.w ||
        proof.account !== p.account_id ||
        proof.expires < Date.now()
      )
        throw new Fault('invalid_receipt', 'Confira novamente a conta e o vídeo.')
      await c.q.query('SELECT id FROM social_accounts WHERE id=$1 FOR UPDATE', [p.account_id])
      if (
        (
          await c.q.query(
            'SELECT id FROM publications WHERE account_id=$1 AND remote_id=$2 AND id<>$3',
            [p.account_id, proof.remote, p.id],
          )
        ).length
      )
        throw new Fault('conflict', 'Este vídeo já está vinculado a outra publicação.', 409)
      await logState(c.q, p.id, 'owner_linked', c.a.userId)
      return one(
        c.q,
        "UPDATE publications SET status='confirmed',delivery_stage='owner_linked',confirmed_at=now(),error=null,error_code=null,remote_id=$2,remote_url=$3,verified_visibility=$4,remote_id_kind='post',version=version+1 WHERE id=$1 RETURNING id,status,version",
        [p.id, proof.remote, proof.url, proof.visibility ?? null],
      )
    }
    const resume = i.decision === 'resume'
    if (resume && !deliveryDiagnosis(p).canResume)
      throw new Fault('conflict', 'Consulte a referência antes de continuar.', 409)
    await logState(c.q, p.id, resume ? 'owner_resumed' : 'owner_verified_absence', c.a.userId)
    await c.q.query(
      "UPDATE publications SET status='draft',checkpoint=CASE WHEN $2 THEN checkpoint END,remote_started=CASE WHEN $2 THEN remote_started ELSE false END WHERE id=$1",
      [p.id, resume],
    )
    return schedulePublication(c, i)
  },
)
