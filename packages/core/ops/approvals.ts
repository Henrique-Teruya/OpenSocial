import { z } from 'zod'
import { define, id, operations, memberOnly } from '../catalog.ts'
import { one, Fault, allow } from '../config.ts'
export const supervised = new Set([
  'profile_update',
  'agents_create',
  'members_set',
  'members_remove',
  'workspace_create',
])
define(
  'handoffs_list',
  'Ver ações delegadas aguardando o titular.',
  'admin',
  false,
  {},
  async ({ q, w, a }) =>
    q.query(
      "SELECT id,operation,input,status,created_at FROM handoffs WHERE workspace_id=$1 AND status='pending' AND ($2::text IS NULL OR grant_id=$2) ORDER BY created_at",
      [w, a.grantId ?? null],
    ),
)
define(
  'handoffs_get',
  'Acompanhar confirmação humana por ID.',
  'admin',
  false,
  { id },
  async ({ q, w, a }, i) =>
    one(
      q,
      'SELECT id,operation,status,resolved_at FROM handoffs WHERE workspace_id=$1 AND id=$2 AND ($3::text IS NULL OR grant_id=$3)',
      [w, i.id, a.grantId ?? null],
    ),
)
define(
  'handoffs_resolve',
  'Aprovar ou recusar uma operação solicitada por agente.',
  'admin',
  true,
  { id, approve: z.boolean() },
  async (c, i) => {
    memberOnly(c.a)
    const h = await one(
      c.q,
      "SELECT * FROM handoffs WHERE workspace_id=$1 AND id=$2 AND status='pending' FOR UPDATE",
      [c.w, i.id],
    )
    let status = i.approve ? 'approved' : 'declined',
      result
    if (i.approve) {
      const g = (
        await c.q.query(
          "SELECT g.id FROM effective_grants g JOIN members m ON m.workspace_id=g.workspace_id AND m.user_id=g.user_id WHERE g.id=$1 AND g.active AND 'admin'=ANY(g.scopes) AND m.role='owner'",
          [h.grant_id],
        )
      )[0]
      if (!g) status = 'expired'
      else {
        const op = operations[h.operation]
        if (!supervised.has(h.operation)) throw new Fault('invalid', 'Operação inválida.')
        allow(c.a, op.scope)
        result = await op.run(c, op.schema.parse(h.input))
      }
    }
    await c.q.query('UPDATE handoffs SET status=$2,resolved_at=now() WHERE id=$1', [h.id, status])
    return { id: h.id, status, result }
  },
)
