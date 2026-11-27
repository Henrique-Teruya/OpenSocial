import { logState } from '../../packages/core/catalog.ts'
import type { Sql, Row } from '../../packages/database/index.ts'

// The dispatcher already holds this publication and its account lock.
export async function adjustBacklog(q: Sql, p: Row) {
  if (
    !['scheduled', 'sending'].includes(p.status) ||
    p.remote_started === true ||
    p.checkpoint ||
    (p.remote_started == null && (p.status === 'sending' || p.sent_at || p.first_request_at)) ||
    !p.due_at ||
    +new Date(p.due_at) >= Date.now() - 300000
  )
    return false
  await q.query(
    "UPDATE publications SET status='action_required',original_due_at=coalesce(original_due_at,due_at),remote_started=false,delivery_stage='backlog_review',error_code='backlog_review',error='O horário passou. Escolha reagendar ou publicar agora.',version=version+1 WHERE id=$1",
    [p.id],
  )
  await q.query("DELETE FROM jobs WHERE publication_id=$1 AND kind='publish'", [p.id])
  await logState(q, p.id, 'backlog_review')
  return true
}
