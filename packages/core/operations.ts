import type { Database } from '../database/index.ts'
import { allow, Fault, hash, one, origin, seal, uid, unseal, type Actor } from './config.ts'
import { results } from './results.ts'
import { operations } from './catalog.ts'
import { supervised } from './ops/approvals.ts'
import { requireSubscription } from './subscriptions.ts'
import './ops/workspace.ts'
import './ops/accounts.ts'
import './ops/media.ts'
import './ops/chats.ts'
import './ops/publications.ts'
import './ops/batches.ts'
import './ops/delivery.ts'
import './ops/manual.ts'
import './ops/analytics.ts'
export { operations, logState } from './catalog.ts'
export { grant } from './ops/workspace.ts'
export async function execute(
  db: Database,
  a: Actor,
  name: string,
  args: Record<string, unknown>,
  key?: string,
) {
  const op = Object.hasOwn(operations, name) ? operations[name] : undefined
  if (!op) throw new Fault('not_found', 'Operação desconhecida.', 404)
  if (name !== 'agents_connection') allow(a, op.scope)
  const input = op.schema.parse(args)
  if (op.write && (!key || key.length > 160))
    throw new Fault(
      'idempotency_required',
      'Informe uma chave de idempotência com até 160 caracteres.',
    )
  return db.tx(async (q) => {
    const member = await one(
      q,
      'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2 FOR SHARE',
      [a.workspaceId, a.userId],
    )
    a = { ...a, role: member.role }
    if (a.grantId) {
      const g = await one(
        q,
        'SELECT scopes,accounts,expires_at FROM effective_grants WHERE id=$1 AND workspace_id=$2 AND user_id=$3 AND active FOR SHARE',
        [a.grantId, a.workspaceId, a.userId],
      )
      a = {
        ...a,
        scopes: g.scopes,
        accounts: g.accounts,
        grantExpiresAt: g.expires_at ? new Date(g.expires_at).toISOString() : undefined,
      }
    }
    if (name !== 'agents_connection') allow(a, op.scope)
    if (
      ![
        'workspace_list',
        'members_accept',
        'accounts_disconnect',
        'agents_revoke',
        'studio_disconnect',
        'agents_connection',
        'docs_search',
        'docs_read',
      ].includes(name)
    )
      await requireSubscription(q, a.workspaceId)
    const c = { q, a, w: a.workspaceId }
    const wire = (v: unknown) => results[name].parse(JSON.parse(JSON.stringify(v))) as any
    if (!op.write) return wire(await op.run(c, input))
    const fingerprint = hash(JSON.stringify(input)),
      refs = [a.workspaceId, a.grantId || a.userId, name, key!]
    await q.query(
      'INSERT INTO requests(workspace_id,actor,operation,key,fingerprint) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [...refs, fingerprint],
    )
    const old = await one(
      q,
      'SELECT fingerprint,result FROM requests WHERE workspace_id=$1 AND actor=$2 AND operation=$3 AND key=$4 FOR UPDATE',
      refs,
    )
    if (old.fingerprint !== fingerprint)
      throw new Fault('idempotency_conflict', 'Chave já utilizada com outros parâmetros.', 409)
    if (old.result) return unseal(old.result)
    let result
    if (a.grantId && supervised.has(name)) {
      const handoffId = uid()
      await q.query(
        'INSERT INTO handoffs(id,workspace_id,grant_id,operation,input) VALUES($1,$2,$3,$4,$5)',
        [handoffId, a.workspaceId, a.grantId, name, JSON.stringify(input)],
      )
      result = {
        id: handoffId,
        status: 'action_required',
        reason: 'Confirmação do titular necessária.',
        url: origin() + '/?view=settings&handoff=' + handoffId,
      }
    } else result = await op.run(c, input)
    result = wire(result)
    await q.query(
      'UPDATE requests SET result=$5 WHERE workspace_id=$1 AND actor=$2 AND operation=$3 AND key=$4',
      [...refs, JSON.stringify(seal(result))],
    )
    await q.query(
      'INSERT INTO audit(id,workspace_id,user_id,grant_id,operation,subject) VALUES($1,$2,$3,$4,$5,$6)',
      [
        uid(),
        a.workspaceId,
        a.userId,
        a.grantId ?? null,
        name,
        result.id || result.groupId || null,
      ],
    )
    return result
  })
}
