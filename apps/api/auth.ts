import { betterAuth } from 'better-auth'
import { dash } from '@better-auth/infra'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { fromNodeHeaders } from 'better-auth/node'
import type { FastifyRequest } from 'fastify'
import type { Database } from '../../packages/database/index.ts'
import * as schema from '../../packages/database/auth-schema.ts'
import {
  Fault,
  getSecret,
  hash,
  one,
  origin,
  scopes,
  uid,
  type Actor,
} from '../../packages/core/config.ts'
export function authentication(db: Database) {
  const dashboardKey = process.env.BETTER_AUTH_API_KEY?.trim()
  return betterAuth({
    appName: 'OpenSocial',
    baseURL: origin(),
    secret: getSecret(),
    trustedOrigins: [origin()],
    database: drizzleAdapter(db.orm, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    plugins: dashboardKey
      ? [dash({ apiKey: dashboardKey, activityTracking: { enabled: false } })]
      : [],
    advanced: {
      ipAddress: { ipAddressHeaders: ['x-opensocial-peer'] },
      useSecureCookies: origin().startsWith('https:'),
    },
    rateLimit: { enabled: true },
  })
}
export type Auth = ReturnType<typeof authentication>
export async function sessionUser(auth: Auth, req: FastifyRequest) {
  const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!s) throw new Fault('unauthorized', 'Entre no OpenSocial.', 401)
  return s.user
}
export async function principal(db: Database, auth: Auth, req: FastifyRequest): Promise<Actor> {
  if (req.headers.authorization) {
    const match = /^Bearer (os_[A-Za-z0-9_-]+)$/.exec(req.headers.authorization)
    if (!match) throw new Fault('unauthorized', 'Credencial inválida.', 401)
    const [g] = await db.query(
      'SELECT g.*,m.role,g.expires_at<=now() AS expired FROM effective_grants g JOIN members m ON g.workspace_id=m.workspace_id AND g.user_id=m.user_id WHERE digest=$1',
      [hash(match[1])],
    )
    if (
      !g ||
      g.revoked ||
      (req.headers['x-workspace-id'] && req.headers['x-workspace-id'] !== g.workspace_id)
    )
      throw new Fault('unauthorized', 'Delegação inválida ou revogada.', 401)
    if (g.expired)
      throw new Fault('credential_expired', 'A delegação expirou. Entre novamente.', 401)
    return {
      workspaceId: g.workspace_id,
      userId: g.user_id,
      role: g.role,
      scopes: g.scopes,
      accounts: g.accounts,
      grantId: g.id,
      grantExpiresAt: g.expires_at ? new Date(g.expires_at).toISOString() : undefined,
    }
  }
  const user = await sessionUser(auth, req)
  const workspaceId = String(req.headers['x-workspace-id'] || user.id)
  if (workspaceId === user.id) {
    await db.tx(async (q) => {
      const inserted = await q.query(
        'INSERT INTO workspaces(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',
        [user.id, 'Estúdio de ' + user.name],
      )
      if (!inserted.length) return
      await q.query("INSERT INTO members VALUES($1,$1,'owner')", [user.id])
      await q.query('INSERT INTO projects VALUES($1,$2,$3)', [uid(), user.id, 'Principal'])
    })
  }
  const m = await one(db, 'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [
    workspaceId,
    user.id,
  ])
  return { userId: user.id, workspaceId, role: m.role, scopes, accounts: null }
}
