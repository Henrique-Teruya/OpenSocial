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
  insights,
  youtubeVideoExists,
  ProviderError,
} from '../../packages/integrations/index.ts'
import { deleteObject } from '../../packages/storage/index.ts'

import { requireSubscription } from '../../packages/core/subscriptions.ts'
const hours = 3600000
export async function tick(db: Database): Promise<boolean> {
  const job = await db.tx(async (q) => {
    const [j] = await q.query(`SELECT j.* FROM jobs j JOIN publications p ON p.id=j.publication_id
      JOIN social_accounts ac ON ac.id=p.account_id
      WHERE NOT EXISTS (SELECT 1 FROM provider_limits pl WHERE pl.platform=ac.platform AND pl.not_before>now()) AND j.due_at<=now() AND (j.lease_until IS NULL OR j.lease_until<now())
      AND NOT EXISTS (SELECT 1 FROM jobs other JOIN publications p2 ON p2.id=other.publication_id
        WHERE other.id<>j.id AND p2.account_id=p.account_id AND other.lease_until>now())
      ORDER BY j.due_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`)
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
    const lease = uid()
    await q.query(
      "UPDATE jobs SET lease_id=$2,lease_until=now()+interval '4 minutes' WHERE id=$1",
      [j.id, lease],
    )
    if (j.kind === 'publish') {
      const state = p.checkpoint ? 'processing' : 'sending'
      await q.query(
        'UPDATE publications SET status=$2,sent_at=coalesce(sent_at,now()),version=version+1 WHERE id=$1',
        [p.id, state],
      )
      if (p.status !== state) await logState(q, p.id, state)
    }
    return {
      id: String(j.id),
      kind: String(j.kind),
      retries: Number(j.retries),
      lease,
      p,
      a: locked,
    }
  })
  if (!job) return false
  const { p, a, lease } = job
  const next = async (delay: number, withRetry = false) => {
    await db.query(
      'UPDATE jobs SET lease_id=null,lease_until=null,due_at=$3,retries=retries+$4 WHERE id=$1 AND lease_id=$2',
      [job.id, lease, new Date(Date.now() + delay), withRetry ? 1 : 0],
    )
  }
  const finish = async (state: string, message: string) =>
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
        await q.query('UPDATE publications SET status=$2,error=$3,version=version+1 WHERE id=$1', [
          p.id,
          state,
          message,
        ])
        await logState(q, p.id, state, message)
      } else await logState(q, p.id, 'analytics_error', message)
    })
  try {
    await requireSubscription(db, p.workspace_id)
    if (a.status !== 'connected') throw new Fault('action_required', 'Reconecte a conta social.')
    if (job.kind === 'publish') {
      if (p.status === 'processing' && p.sent_at && +new Date(p.sent_at) < Date.now() - 48 * hours)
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
            'SELECT scopes,accounts FROM grants WHERE id=$1 AND workspace_id=$2 AND NOT revoked AND expires_at>now()',
            [p.grant_id, p.workspace_id],
          )
        )[0]
        if (!g) throw new Fault('action_required', 'A delegação expirou ou foi revogada.')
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
      const access = a.platform === 'simulated' ? '' : await accessToken(db, a)
      const save = async (cp: Record<string, string>) => {
        await one(
          db,
          'UPDATE publications SET checkpoint=$2 WHERE id=$1 AND EXISTS(SELECT 1 FROM jobs WHERE id=$3 AND lease_id=$4) RETURNING id',
          [p.id, JSON.stringify(seal(cp)), job.id, lease],
        )
      }
      const result = await advance(a, p, mfile, access, save)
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
          "UPDATE publications SET status=$2,checkpoint=coalesce($3::jsonb,checkpoint),remote_id=coalesce($4,remote_id),remote_url=coalesce($5,remote_url),confirmed_at=CASE WHEN $2='confirmed' THEN now() ELSE confirmed_at END,error=null,version=version+1 WHERE id=$1",
          [
            p.id,
            result.status,
            result.checkpoint ? JSON.stringify(seal(result.checkpoint)) : null,
            result.remoteId ?? null,
            result.url ?? null,
          ],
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
      const available = capabilities(a).analytics
      const report = available
        ? await insights(a, p, a.platform === 'simulated' ? '' : await accessToken(db, a))
        : { values: {}, period: 'indisponível' }
      const keys =
        a.platform === 'youtube'
          ? ['views', 'likes', 'comments', 'shares', 'estimatedMinutesWatched']
          : a.platform === 'instagram'
            ? ['views', 'reach', 'likes', 'comments', 'shares', 'saved']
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
            [uid(), p.id, job.kind, a.platform, metric, value, availability, report.period],
          )
        }
      })
    }
  } catch (e) {
    if (e instanceof ProviderError && [401, 403].includes(e.status)) {
      if (e.status === 401)
        await db.query("UPDATE social_accounts SET status='reconnect' WHERE id=$1", [a.id])
      await finish('action_required', 'Verifique a autorização e a quota da conta.')
    } else if (e instanceof Fault) {
      await finish(
        e.code === 'unknown' ? 'unknown' : e.code === 'rejected' ? 'failed' : 'action_required',
        e.message,
      )
    } else if (e instanceof ProviderError && e.status === 429 && job.retries < 6) {
      const delay = Math.max(e.delay, 1000 * 2 ** job.retries)
      await db.query(
        'INSERT INTO provider_limits VALUES($1,$2) ON CONFLICT(platform) DO UPDATE SET not_before=greatest(provider_limits.not_before,excluded.not_before)',
        [a.platform, new Date(Date.now() + delay)],
      )
      await next(delay, true)
    } else if (e instanceof ProviderError && [400, 413, 422].includes(e.status)) {
      await finish('failed', 'A rede rejeitou os parâmetros ou o arquivo.')
    } else if (job.kind !== 'publish' && job.retries < 5) await next(30000 * 2 ** job.retries, true)
    else
      await finish(
        'unknown',
        'Resultado remoto incerto. Consulte o histórico e reconcilie antes de tentar novamente.',
      )
  }
  return true
}
export async function maintenance(db: Database) {
  for (const m of await db.query(
    "SELECT id,object_key FROM media WHERE status='deleted' OR (status IN ('upload_pending','uploading','failed','studio_staged') AND expires_at<now()) LIMIT 30",
  )) {
    await deleteObject(m.object_key)
    await db.query("DELETE FROM media WHERE id=$1 AND status<>'ready'", [m.id])
  }
  await db.query('DELETE FROM member_invitations WHERE expires_at<now()')
  await db.query('DELETE FROM oauth_flows WHERE expires_at<now()')
  await db.query('DELETE FROM agent_codes WHERE expires_at<now()')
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
  let active = false
  const work = async () => {
    if (active) return
    active = true
    try {
      for (let i = 0; i < 40 && (await tick(db)); i++) {}
    } finally {
      active = false
    }
  }
  const handle = (e: unknown) =>
    console.error(
      JSON.stringify({ event: 'worker_error', name: e instanceof Error ? e.name : 'error' }),
    )
  const maintenanceTimer = setInterval(() => void maintenance(db).catch(handle), 60000)
  const url = process.env.REDIS_URL
  if (!url) {
    const timer = setInterval(() => void work().catch(handle), 500)
    return async () => {
      clearInterval(timer)
      clearInterval(maintenanceTimer)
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
    await worker.close()
    await queue.close()
  }
}
