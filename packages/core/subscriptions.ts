import { Fault, origin } from './config.ts'
import type { Sql } from '../database/index.ts'

export function billingMode(): 'local' | 'preview' | 'test' | 'live' {
  const url = new URL(origin())
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const mode = process.env.BILLING_MODE
  if (mode === 'live') return url.protocol === 'https:' && !local ? 'live' : 'preview'
  if (mode === 'test') return 'test'
  return local && (!mode || mode === 'local' || mode === 'auto') ? 'local' : 'preview'
}
export async function requireSubscription(q: Sql, workspace: string) {
  const mode = billingMode()
  if (mode === 'local') return
  if (
    (
      await q.query(
        "SELECT 1 FROM studio_billing WHERE workspace_id=$1 AND mode=$2 AND status='active' AND paid_until>now()",
        [workspace, mode],
      )
    ).length
  )
    return
  throw new Fault(
    'subscription_required',
    'O titular precisa ativar a assinatura deste estúdio.',
    402,
  )
}
