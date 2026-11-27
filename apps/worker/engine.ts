import { adjustBacklog } from './backlog.ts'
import { collectAudience } from './audience.ts'
import { queueMissingMetrics } from './metrics.ts'
import { deliveryEvent, refreshDeliveryAlerts, recoverable } from '../../packages/core/delivery.ts'
import { Queue, Worker } from 'bullmq'
import type { Database, Row } from '../../packages/database/index.ts'
import {
  allow,
  accountAccess,
  Fault,
  one,
  seal,
  uid,
  scopes,
  type Actor,
} from '../../packages/core/config.ts'
import { logState } from '../../packages/core/operations.ts'
import {
  accessToken,
  advance,
  capabilities,
  canReadPublicationCounts,
  insights,
  youtubeVideoExists,
  ProviderError,
} from '../../packages/integrations/index.ts'
import { deleteObject, probeMedia, storageReady } from '../../packages/storage/index.ts'

import { requireSubscription } from '../../packages/core/subscriptions.ts'
const hours = 3600000
export async function tick(
  db: Database,
  adapter = { probe: probeMedia, advance },
): Promise<boolean> {
  const job = await db.tx(async (q) => {
    const [j] = await q.query(`SELECT j.* FROM jobs j JOIN publications p ON p.id=j.publication_id
      JOIN social_accounts ac ON ac.id=p.account_id
      WHERE NOT EXISTS (SELECT 1 FROM provider_limits pl WHERE pl.platform=ac.platform AND pl.not_before>now()) AND j.due_at<=now() AND (j.lease_until IS NULL OR j.lease_until<now())
      AND (j.kind<>'publish' OR p.checkpoint IS NOT NULL OR ac.upload_retry_after IS NULL OR ac.upload_retry_after<=now())
      AND NOT EXISTS (SELECT 1 FROM jobs other JOIN publications p2 ON p2.id=other.publication_id
        WHERE other.id<>j.id AND p2.account_id=p.account_id AND other.lease_until>now())
      ORDER BY (j.kind<>'publish'),j.due_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`)
    if (!j) return
    const p = await one(q, 'SELECT * FROM publications WHERE id=$1 FOR UPDATE', [j.publication_id])
    const [locked] = await q.query(
      'SELECT * FROM social_accounts WHERE id=$1 FOR UPDATE SKIP LOCKED',
      [p.account_id],
    )
    if (!locked) return
    const busy = await q.query(
      'SELECT j.id FROM jobs j JOIN publications p ON p.id=j.publication_id WHERE p.account_id=$1 AND j.id<>$2 AND j.lease_until>now() LIMIT 1',
      [p.account_id, j.id],
    )
    if (busy.length) return
    if (j.kind === 'publish' && (await adjustBacklog(q, p))) return { handled: true } as const
    if (
      j.kind === 'publish' &&
      j.lease_id &&
      !recoverable({ ...p, platform: locked.platform }) &&
      (p.remote_started !== false || p.checkpoint)
    ) {
      await q.query(
        "UPDATE publications SET status='unknown',error_code='lease_lost',error='Tentativa interrompida. Confira o destino antes de repetir.',version=version+1 WHERE id=$1",
        [p.id],
      )
      await q.query('DELETE FROM jobs WHERE id=$1', [j.id])
      await logState(q, p.id, 'unknown', 'Tentativa interrompida sem referência recuperável.')
      return { handled: true } as const
    }
    await q.query("UPDATE delivery_worker SET dispatch_at=now() WHERE id='dispatcher'")
    const lease = uid()
    await q.query(
      "UPDATE jobs SET lease_id=$2,lease_until=now()+interval '4 minutes' WHERE id=$1",
      [j.id, lease],
    )
    if (j.kind === 'publish') {
      const state = p.checkpoint ? 'processing' : 'sending'
      await deliveryEvent(q, p.id, lease, 'claimed', 'worker')
      await q.query(
        "UPDATE publications SET status=$2,attempt_id=$3,delivery_stage='claimed',run_started_at=coalesce(run_started_at,now()),remote_started=coalesce(remote_started,checkpoint IS NOT NULL),sent_at=coalesce(sent_at,now()),version=version+1 WHERE id=$1",
        [p.id, state, lease],
      )
      if (p.status !== state) await logState(q, p.id, state)
    }
    return {
      id: String(j.id),
      kind: String(j.kind),
      retries: Number(j.retries),
      lease,
      p: { ...p, inspect_only: j.inspect_only } as Row,
      a: locked,
    }
  })
  if (!job) return false
  if ('handled' in job) return true
  const { p, a, lease } = job
  let stage = 'verification'
  let remote = Boolean(p.remote_started || p.checkpoint)
  const mark = async (value: string, source = 'worker', start = false) => {
    await db.tx(async (q) => {
      await one(q, 'SELECT id FROM jobs WHERE id=$1 AND lease_id=$2 FOR UPDATE', [job.id, lease])
      await q.query(
        'UPDATE publications SET delivery_stage=$2,remote_started=remote_started OR $3,first_request_at=CASE WHEN $3 THEN coalesce(first_request_at,now()) ELSE first_request_at END WHERE id=$1',
        [p.id, value, start],
      )
      await deliveryEvent(q, p.id, lease, value, source)
    })
    stage = value
    if (start) remote = true
  }
  const renew = setInterval(
    () =>
      void db
        .query(
          "WITH active_job AS (UPDATE jobs SET lease_until=now()+interval '4 minutes' WHERE id=$1 AND lease_id=$2 RETURNING id) UPDATE delivery_worker SET dispatch_at=now() WHERE id='dispatcher' AND EXISTS(SELECT 1 FROM active_job)",
          [job.id, lease],
        )
        .catch(() => {}),
    30000,
  )
  let failure: { code?: string; http?: number; support?: string } = {}
  const source = () =>
    stage === 'file_read'
      ? 'storage'
      : stage.startsWith('provider_')
        ? 'provider'
        : stage === 'credentials'
          ? 'authorization'
          : 'worker'
  const next = async (delay: number, withRetry = false) => {
    const nextAt = new Date(Date.now() + delay)
    await db.tx(async (q) => {
      const updated = await q.query(
        'UPDATE jobs SET lease_id=null,lease_until=null,due_at=$3,retries=retries+$4 WHERE id=$1 AND lease_id=$2 RETURNING id',
        [job.id, lease, nextAt, withRetry ? 1 : 0],
      )
      if (updated.length && job.kind === 'publish') {
        await deliveryEvent(q, p.id, lease, 'retry_scheduled', source(), {
          ...failure,
          next: nextAt,
        })
        await q.query('UPDATE publications SET error_code=$2 WHERE id=$1', [
          p.id,
          failure.code ?? null,
        ])
      }
    })
  }
  const finish = async (state: string, message: string, code: string) =>
    db.tx(async (q) => {
      if (
        !(
          await q.query('DELETE FROM jobs WHERE id=$1 AND lease_id=$2 RETURNING id', [
            job.id,
            lease,
          ])
        ).length
      )
        return
      if (job.kind === 'publish') {
        await q.query(
          "UPDATE publications SET status=$2,error=$3,error_code=$4,delivery_stage=CASE WHEN $5 THEN 'rejected' ELSE delivery_stage END,version=version+1 WHERE id=$1",
          [
            p.id,
            state,
            message,
            code,
            state === 'failed' &&
              (code === 'rejected' || (!p.checkpoint && stage === 'provider_request')),
          ],
        )
        await q.query(
          "INSERT INTO delivery_alerts(publication_id,kind) VALUES($1,'review') ON CONFLICT(publication_id,kind) DO UPDATE SET opened_at=CASE WHEN delivery_alerts.resolved_at IS NULL THEN delivery_alerts.opened_at ELSE now() END,resolved_at=null",
          [p.id],
        )
        await deliveryEvent(q, p.id, lease, 'attempt_ended', source(), {
          ...failure,
          code: failure.code ?? code,
        })
        await logState(q, p.id, state, message)
      } else await logState(q, p.id, 'analytics_error', message)
    })
  try {
    if (job.kind === 'publish') await mark('verification')
    await requireSubscription(db, p.workspace_id)
    if (a.status !== 'connected')
      throw new Fault('account_not_connected', 'Reconecte a conta social.')
    if (job.kind === 'publish') {
      if (
        p.status === 'processing' &&
        p.run_started_at &&
        +new Date(p.run_started_at) < Date.now() - 48 * hours
      )
        throw new Fault('unknown', 'Processamento prolongado. Confira o resultado na rede.')
      const m = (
        await db.query('SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [
          p.workspace_id,
          p.actor_id,
        ])
      )[0]
      if (!m) throw new Fault('action_required', 'O autor perdeu o acesso ao workspace.')
      let actor: Actor = {
        role: m.role,
        userId: p.actor_id,
        workspaceId: p.workspace_id,
        scopes,
        accounts: null,
      }
      if (p.grant_id) {
        const g = (
          await db.query(
            'SELECT scopes,accounts FROM effective_grants WHERE id=$1 AND workspace_id=$2 AND active',
            [p.grant_id, p.workspace_id],
          )
        )[0]
        if (!g) throw new Fault('delegation_inactive', 'A delegação expirou ou foi revogada.')
        actor = { ...actor, scopes: g.scopes, accounts: g.accounts }
        accountAccess(actor, a.id)
      }
      allow(actor, 'publish')
      if (!capabilities(a).publish)
        throw new Fault('action_required', 'Permissão de publicação indisponível.')
      const mfile = await one(
        db,
        'SELECT m.* FROM media m JOIN publication_groups g ON m.id=g.media_id WHERE g.id=$1',
        [p.group_id],
      )
      if (!remote && (a.platform !== 'simulated' || adapter.probe !== probeMedia)) {
        await mark('file_read', 'storage')
        await adapter.probe(mfile.object_key)
      }
      await mark('credentials')
      const access = a.platform === 'simulated' ? '' : await accessToken(db, a)
      const save = async (cp: Record<string, string>) => {
        const checkpoint = seal(cp)
        await one(
          db,
          'UPDATE publications SET checkpoint=$2 WHERE id=$1 AND EXISTS(SELECT 1 FROM jobs WHERE id=$3 AND lease_id=$4) RETURNING id',
          [p.id, JSON.stringify(checkpoint), job.id, lease],
        )
        p.checkpoint = checkpoint
      }
      await mark('provider_check', 'provider')
      const result = await adapter.advance(a, p, mfile, access, save, async () => {
        if (p.inspect_only)
          throw new Fault(
            'unknown',
            'Confira a rede. A consulta não pôde confirmar o resultado anterior.',
          )
        await mark('provider_request', 'provider', true)
      })
      await db.tx(async (q) => {
        if (
          !(
            await q.query('SELECT id FROM jobs WHERE id=$1 AND lease_id=$2 FOR UPDATE', [
              job.id,
              lease,
            ])
          ).length
        )
          return
        await q.query(
          "UPDATE publications SET status=$2,checkpoint=coalesce($3::jsonb,checkpoint),remote_id=coalesce($4,remote_id),remote_url=coalesce($5,remote_url),remote_id_kind=coalesce($6,remote_id_kind),verified_visibility=coalesce($7,verified_visibility),confirmed_at=CASE WHEN $2='confirmed' THEN now() ELSE confirmed_at END,error=null,error_code=null,version=version+1 WHERE id=$1",
          [
            p.id,
            result.status,
            result.checkpoint ? JSON.stringify(seal(result.checkpoint)) : null,
            result.remoteId ?? null,
            result.url ?? null,
            result.remoteIdKind ?? (result.remoteId ? 'post' : null),
            result.visibility ?? null,
          ],
        )
        await q.query(
          'UPDATE publications SET delivery_stage=$2,last_checked_at=now() WHERE id=$1',
          [p.id, result.status],
        )
        await deliveryEvent(
          q,
          p.id,
          lease,
          result.status === 'confirmed' ? 'confirmed' : 'provider_response',
          'provider',
        )
        if (p.status !== result.status || result.warning)
          await logState(q, p.id, result.status, result.warning)
        if (result.status === 'confirmed') {
          await q.query('DELETE FROM jobs WHERE id=$1', [job.id])
          for (const [slot, delay] of Object.entries({
            '1h': hours,
            '24h': 24 * hours,
            '7d': 168 * hours,
            '30d': 720 * hours,
          }))
            await q.query(
              'INSERT INTO jobs(id,publication_id,kind,due_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
              [p.id + ':' + slot, p.id, slot, new Date(Date.now() + delay)],
            )
        } else
          await q.query(
            'UPDATE jobs SET lease_id=null,lease_until=null,due_at=$2,retries=0 WHERE id=$1',
            [job.id, new Date(Date.now() + (a.platform === 'simulated' ? 100 : 15000))],
          )
      })
    } else {
      const available = capabilities(a).analytics || canReadPublicationCounts(a, p)
      const report = available
        ? await insights(
            a,
            p,
            a.platform === 'simulated' ? '' : await accessToken(db, a, AbortSignal.timeout(10_000)),
            job.kind === 'baseline',
          )
        : { values: {}, period: 'indisponível' }
      const keys =
        job.kind === 'baseline'
          ? ['views', 'likes', 'comments']
          : a.platform === 'youtube'
            ? ['views', 'likes', 'comments', 'shares', 'estimatedMinutesWatched']
            : a.platform === 'instagram'
              ? ['views', 'reach', 'likes', 'comments', 'shares', 'saved']
              : a.platform === 'tiktok'
                ? ['views', 'likes', 'comments']
                : ['views']
      await db.tx(async (q) => {
        if (
          !(
            await q.query('DELETE FROM jobs WHERE id=$1 AND lease_id=$2 RETURNING id', [
              job.id,
              lease,
            ])
          ).length
        )
          return
        for (const metric of keys) {
          const value = report.values[metric] ?? null
          const availability =
            value !== null
              ? 'available'
              : !available || a.platform === 'simulated'
                ? 'unavailable'
                : 'pending'
          await q.query('INSERT INTO metrics VALUES($1,$2,1,$3) ON CONFLICT DO NOTHING', [
            a.platform,
            metric,
            metric === 'estimatedMinutesWatched' ? 'min' : 'count',
          ])
          await q.query(
            'INSERT INTO snapshots(id,publication_id,slot,platform,metric,value,availability,period) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
            [
              uid(),
              p.id,
              job.kind,
              a.platform,
              metric,
              value,
              availability,
              report.metricPeriods?.[metric] ?? report.period,
            ],
          )
        }
      })
    }
  } catch (e) {
    failure =
      e instanceof ProviderError
        ? { code: e.reason ?? 'provider_http_' + e.status, http: e.status, support: e.supportId }
        : e instanceof Fault
          ? { code: e.code }
          : {
              code:
                stage === 'file_read'
                  ? 'storage_read_failed'
                  : remote
                    ? 'remote_result_unknown'
                    : 'local_unavailable',
            }
    if (job.kind !== 'publish') {
      if (job.retries < 3 && (!(e instanceof ProviderError) || e.status === 429 || e.status >= 500))
        await next(60000 * 2 ** job.retries, true)
      else await finish('analytics_error', 'A rede não forneceu métricas.', failure.code!)
    } else if (
      job.kind === 'publish' &&
      !remote &&
      !(e instanceof Fault) &&
      !(e instanceof ProviderError) &&
      job.retries < 5
    ) {
      await next(15000 * 2 ** job.retries, true)
    } else if (
      job.kind === 'publish' &&
      !remote &&
      !(e instanceof Fault) &&
      !(e instanceof ProviderError)
    ) {
      await finish(
        'action_required',
        stage === 'file_read'
          ? 'O arquivo não pôde ser lido. O envio ainda não começou.'
          : 'A preparação local falhou antes do envio.',
        failure.code!,
      )
    } else if (
      e instanceof ProviderError &&
      e.reason === 'uploadLimitExceeded' &&
      a.platform === 'youtube' &&
      job.kind === 'publish' &&
      !p.checkpoint
    ) {
      // The channel rejected videos.insert before accepting an upload.
      const retryAt = new Date(
        Date.now() + Math.max(e.delay, Math.min(6, 2 ** job.retries) * hours),
      )
      await db.tx(async (q) => {
        const [active] = await q.query(
          'SELECT id FROM jobs WHERE id=$1 AND lease_id=$2 FOR UPDATE',
          [job.id, lease],
        )
        if (!active) return
        await q.query(
          'UPDATE social_accounts SET upload_retry_after=greatest(upload_retry_after,$2) WHERE id=$1',
          [a.id, retryAt],
        )
        const automatic = job.retries < 6
        if (automatic)
          await q.query(
            'UPDATE jobs SET lease_id=null,lease_until=null,due_at=$2,retries=retries+1 WHERE id=$1',
            [job.id, retryAt],
          )
        else await q.query('DELETE FROM jobs WHERE id=$1', [job.id])
        await q.query(
          `UPDATE publications SET status=$2,remote_started=false,delivery_stage=$3,
           error_code='youtube_upload_limit',error='O canal atingiu o limite de uploads do YouTube.',
           original_due_at=coalesce(original_due_at,due_at),due_at=coalesce($4,due_at),
           version=version+1 WHERE id=$1 AND checkpoint IS NULL`,
          [
            p.id,
            automatic ? 'scheduled' : 'action_required',
            automatic ? 'retry_scheduled' : 'provider_request',
            automatic ? retryAt : null,
          ],
        )
        await deliveryEvent(
          q,
          p.id,
          lease,
          automatic ? 'retry_scheduled' : 'attempt_ended',
          'provider',
          {
            ...failure,
            ...(automatic && { next: retryAt }),
          },
        )
      })
    } else if (
      e instanceof ProviderError &&
      (e.status === 429 ||
        (e.status === 403 &&
          a.platform === 'youtube' &&
          [
            'quotaExceeded',
            'dailyLimitExceeded',
            'rateLimitExceeded',
            'userRateLimitExceeded',
          ].includes(e.reason ?? '')))
    ) {
      let delay = Math.max(e.delay, 1000 * 2 ** job.retries)
      if (['dailyLimitExceeded', 'quotaExceeded'].includes(e.reason ?? '')) {
        const [quota] = await db.query(
          "SELECT ((date_trunc('day',now() AT TIME ZONE 'America/Los_Angeles')+interval '1 day') AT TIME ZONE 'America/Los_Angeles') AS resets",
        )
        delay = Math.max(delay, +new Date(quota.resets) - Date.now())
      }
      await db.query(
        'INSERT INTO provider_limits VALUES($1,$2) ON CONFLICT(platform) DO UPDATE SET not_before=greatest(provider_limits.not_before,excluded.not_before)',
        [a.platform, new Date(Date.now() + delay)],
      )
      if (job.retries < 6) await next(delay, true)
      else
        await finish(
          'action_required',
          'A rede manteve o limite de envio. Confira a quota da conta.',
          'provider_rate_limited',
        )
    } else if (e instanceof ProviderError && [401, 403].includes(e.status)) {
      if (e.status === 401)
        await db.query("UPDATE social_accounts SET status='reconnect' WHERE id=$1", [a.id])
      await finish(
        'action_required',
        'Verifique a autorização e a quota da conta.',
        e.status === 401 ? 'provider_authorization_required' : 'provider_forbidden',
      )
    } else if (e instanceof Fault && e.code === 'upload_retry' && job.retries < 5) {
      await next(15000 * 2 ** job.retries, true)
    } else if (e instanceof Fault) {
      await finish(
        e.code === 'unknown' ? 'unknown' : e.code === 'rejected' ? 'failed' : 'action_required',
        e.message,
        e.code,
      )
    } else if (e instanceof ProviderError && [400, 413, 422].includes(e.status)) {
      await finish('failed', 'A rede rejeitou os parâmetros ou o arquivo.', 'provider_rejected')
    } else
      await finish(
        'unknown',
        'Resultado remoto incerto. Consulte o histórico e reconcilie antes de tentar novamente.',
        'remote_result_unknown',
      )
  } finally {
    clearInterval(renew)
  }
  return true
}
export async function maintenance(db: Database) {
  const stale =
    "(status='deleted' OR (status IN ('upload_pending','uploading','failed') AND expires_at<now()))"
  for (const candidate of await db.query('SELECT id FROM media WHERE ' + stale + ' LIMIT 30'))
    await db.tx(async (q) => {
      const [media] = await q.query(
        'SELECT id,object_key FROM media WHERE id=$1 AND ' + stale + ' FOR UPDATE SKIP LOCKED',
        [candidate.id],
      )
      if (!media) return
      await deleteObject(media.object_key)
      await q.query('DELETE FROM media WHERE id=$1', [media.id])
    })
  await db.query('DELETE FROM member_invitations WHERE expires_at<now()')
  await db.query('DELETE FROM oauth_flows WHERE expires_at<now()')
  await db.query('DELETE FROM agent_codes WHERE expires_at<now()')
  await queueMissingMetrics(db)
  await collectAudience(db)
  // Revalidate before the 30-day limit. Withhold expired data even during outages.
  const candidates = await db.query(
    "SELECT p.id,p.remote_id,p.account_id FROM publications p JOIN social_accounts a ON a.id=p.account_id WHERE a.platform='youtube' AND p.status='confirmed' AND a.status='connected' AND coalesce(p.rights_checked_at,p.confirmed_at)<now()-interval '27 days' AND EXISTS(SELECT 1 FROM snapshots s WHERE s.publication_id=p.id) ORDER BY coalesce(p.rights_checked_at,p.confirmed_at) LIMIT 40",
  )
  for (const p of candidates) {
    const a = await one(db, 'SELECT * FROM social_accounts WHERE id=$1', [p.account_id])
    try {
      const exists = await youtubeVideoExists(a, p, await accessToken(db, a))
      if (exists)
        await db.query('UPDATE publications SET rights_checked_at=now() WHERE id=$1', [p.id])
      else await db.query('DELETE FROM snapshots WHERE publication_id=$1', [p.id])
    } catch (e) {
      if (e instanceof ProviderError && [401, 403].includes(e.status)) {
        await db.query('DELETE FROM snapshots WHERE publication_id=$1', [p.id])
        if (e.status === 401)
          await db.query("UPDATE social_accounts SET status='reconnect' WHERE id=$1", [a.id])
      }
    }
  }
  await db.query(
    "DELETE FROM snapshots s USING publications p,social_accounts a WHERE s.publication_id=p.id AND a.id=p.account_id AND a.platform='youtube' AND coalesce(p.rights_checked_at,p.confirmed_at)<now()-interval '30 days'",
  )
}
export async function startWorker(db: Database) {
  const beat = async () => {
    const ready = await storageReady().then(
      () => true,
      () => false,
    )
    await db.query(
      "INSERT INTO delivery_worker(id,heartbeat_at,storage_ready) VALUES('dispatcher',now(),$1) ON CONFLICT(id) DO UPDATE SET heartbeat_at=now(),storage_ready=excluded.storage_ready",
      [ready],
    )
    await db.tx(refreshDeliveryAlerts)
  }
  let active = false
  const work = async () => {
    if (active) return
    active = true
    try {
      await db.query("UPDATE delivery_worker SET dispatch_at=now() WHERE id='dispatcher'")
      for (let i = 0; i < 40 && (await tick(db)); i++) {}
    } finally {
      active = false
    }
  }
  const handle = (e: unknown) =>
    console.error(
      JSON.stringify({ event: 'worker_error', name: e instanceof Error ? e.name : 'error' }),
    )
  await beat()
  const beatTimer = setInterval(() => void beat().catch(handle), 30000)
  const maintenanceTimer = setInterval(() => void maintenance(db).catch(handle), 60000)
  const url = process.env.REDIS_URL
  if (!url) {
    const timer = setInterval(() => void work().catch(handle), 500)
    return async () => {
      clearInterval(timer)
      clearInterval(maintenanceTimer)
      clearInterval(beatTimer)
      while (active) await new Promise((r) => setTimeout(r, 20))
    }
  }
  const u = new URL(url),
    connection = {
      host: u.hostname,
      port: Number(u.port || 6379),
      password: u.password || undefined,
      username: u.username || undefined,
      maxRetriesPerRequest: null,
    }
  const queue = new Queue('opensocial-dispatch', { connection })
  await queue.upsertJobScheduler(
    'sweep',
    { every: 1000 },
    { name: 'dispatch', opts: { removeOnComplete: 20, removeOnFail: 50 } },
  )
  const worker = new Worker('opensocial-dispatch', work, { connection })
  worker.on('error', handle)
  return async () => {
    clearInterval(maintenanceTimer)
    clearInterval(beatTimer)
    await worker.close()
    await queue.close()
  }
}
