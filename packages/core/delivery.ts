import { unseal, uid, origin } from './config.ts'
import type { Row, Sql } from '../database/index.ts'

export const deliveryFields = `p.remote_id_kind,p.verified_visibility,p.attempt_id,p.first_request_at,p.last_checked_at,p.delivery_stage,p.original_due_at,p.remote_started,p.checkpoint,
 (SELECT j.due_at FROM delivery_pending j WHERE j.publication_id=p.id) AS next_at`

export function recoverable(row: Row) {
  if (!row.checkpoint) return false
  try {
    const cp = unseal(row.checkpoint)
    const ref = (v: unknown) => typeof v === 'string' && v.length > 0
    switch (row.platform) {
      case 'youtube':
        return (
          ref(cp.id) ||
          (ref(cp.session) && /^https:\/\/[a-z0-9.-]+\.googleapis\.com\//i.test(cp.session))
        )
      case 'instagram':
        return ref(cp.id) || (ref(cp.container) && !cp.submitted)
      case 'tiktok':
        return ref(cp.publish)
      case 'simulated':
        return ref(cp.id)
      default:
        return false
    }
  } catch {
    return false
  }
}

export function deliveryDiagnosis(row: Row) {
  const terminal = ['unknown', 'failed', 'action_required'].includes(row.status)
  const canRevise = row.status === 'failed' && row.delivery_stage === 'rejected'
  const hasReference = terminal && !canRevise && recoverable(row)
  const canResume = hasReference && row.error_code === 'resume_required'
  const canReconcile = hasReference && !canResume
  const canRetry = terminal && !row.checkpoint && row.remote_started === false
  const needsReview = terminal && !hasReference && !canRetry && !canRevise
  const due = row.due_at && +new Date(row.due_at)
  const lag =
    due && (row.sent_at || row.status === 'scheduled')
      ? Math.max(0, Math.floor(((row.sent_at ? +new Date(row.sent_at) : Date.now()) - due) / 1000))
      : null
  return {
    attemptId: row.attempt_id ?? null,
    stage: row.delivery_stage ?? null,
    firstRequestAt: row.first_request_at ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
    reviewUrl:
      terminal && (row.publication_id || row.id)
        ? origin() +
          '/estudio?view=publications&publication=' +
          encodeURIComponent(row.publication_id ?? row.id)
        : null,
    cause: row.attempt_id || row.delivery_stage ? (row.error_code ?? null) : null,
    originalDueAt: row.original_due_at ?? row.due_at ?? null,
    effectiveDueAt: row.due_at ?? null,
    delaySeconds: lag,
    nextAt: row.next_at ?? null,
    canReconcile,
    canResume,
    canRevise,
    canRetry,
    needsReview,
    action: canRevise
      ? 'correct_publication'
      : canResume
        ? 'owner_resume'
        : canReconcile
          ? 'reconcile'
          : canRetry
            ? 'retry'
            : needsReview
              ? 'verify_remote'
              : null,
  }
}

export async function deliveryEvent(
  q: Sql,
  publicationId: string,
  attemptId: string,
  stage: string,
  source: string,
  evidence: { code?: string; http?: number; support?: string; next?: Date } = {},
) {
  await q.query(
    'INSERT INTO attempts(id,publication_id,attempt_id,state,source,code,http_status,support_id,next_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      uid(),
      publicationId,
      attemptId,
      stage,
      source,
      evidence.code ?? null,
      evidence.http ?? null,
      evidence.support ?? null,
      evidence.next ?? null,
    ],
  )
}

export async function refreshDeliveryAlerts(q: Sql) {
  await q.query(`INSERT INTO delivery_alerts(publication_id,kind,opened_at)
    SELECT id,kind,since FROM delivery_attention
    ON CONFLICT(publication_id,kind) DO UPDATE SET opened_at=excluded.opened_at,resolved_at=null WHERE delivery_alerts.resolved_at IS NOT NULL`)
  await q.query(`UPDATE delivery_alerts d SET resolved_at=now() WHERE d.resolved_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM delivery_attention a WHERE a.id=d.publication_id AND a.kind=d.kind)`)
}
