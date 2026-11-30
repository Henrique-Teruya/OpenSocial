import { betterAuth } from 'better-auth'
import { dash } from '@better-auth/infra'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { fromNodeHeaders } from 'better-auth/node'
import { APIError } from 'better-auth/api'
import { organization } from 'better-auth/plugins'
import { memberAc, ownerAc } from 'better-auth/plugins/organization/access'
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

import type { DesktopAccess } from './desktop-access.ts'

export async function defaultWorkspace(db: Database, userId: string) {
  const [existing] = await db.query(
    `SELECT m.workspace_id FROM members m JOIN auth_user u ON u.id=m.user_id
     WHERE m.user_id=$1
     ORDER BY (m.workspace_id=u.last_workspace_id) DESC NULLS LAST,
              (m.workspace_id=u.id) DESC,m.created_at,m.workspace_id LIMIT 1`,
    [userId],
  )
  if (existing) return existing.workspace_id as string
  const user = await one(db, 'SELECT name FROM auth_user WHERE id=$1', [userId])
  await db.tx(async (q) => {
    const inserted = await q.query(
      'INSERT INTO workspaces(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',
      [userId, 'Estúdio de ' + user.name],
    )
    // Only provision membership for a workspace created here, never claim an existing one.
    if (!inserted.length) return
    await q.query("INSERT INTO members(workspace_id,user_id,role) VALUES($1,$1,'owner')", [userId])
    await q.query('INSERT INTO projects VALUES($1,$2,$3)', [uid(), userId, 'Principal'])
  })
  return userId
}

function editableRole(role: string) {
  if (!['editor', 'viewer'].includes(role))
    throw new APIError('BAD_REQUEST', { message: 'Escolha a função editor ou viewer.' })
}

export function authentication(db: Database, desktop?: DesktopAccess) {
  const dashboardKey = process.env.BETTER_AUTH_API_KEY?.trim()
  return betterAuth({
    appName: 'OpenSocial',
    baseURL: origin(),
    secret: getSecret(),
    trustedOrigins: [origin()],
    database: drizzleAdapter(db.orm, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, disableSignUp: !!desktop },
    user: {
      additionalFields: {
        lastWorkspaceId: { type: 'string', required: false, input: false, returned: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => ({
            data: { ...session, activeOrganizationId: await defaultWorkspace(db, session.userId) },
          }),
        },
        update: {
          after: async (session) => {
            if (typeof session.activeOrganizationId !== 'string') return
            await db.query(
              `UPDATE auth_user SET last_workspace_id=$2 WHERE id=$1
               AND EXISTS(SELECT 1 FROM members WHERE user_id=$1 AND workspace_id=$2)`,
              [session.userId, session.activeOrganizationId],
            )
          },
        },
      },
    },
    plugins: [
      organization({
        roles: { owner: ownerAc, editor: memberAc, viewer: memberAc },
        disableOrganizationDeletion: true,
        organizationHooks: {
          afterCreateOrganization: async ({ organization }) => {
            await db.query('INSERT INTO projects VALUES($1,$2,$3)', [
              uid(),
              organization.id,
              'Principal',
            ])
          },
          beforeAddMember: async ({ member }) => {
            if (
              member.role === 'owner' &&
              !(
                await db.query('SELECT 1 FROM members WHERE workspace_id=$1 LIMIT 1', [
                  member.organizationId,
                ])
              ).length
            )
              return
            editableRole(member.role)
          },
          beforeCreateInvitation: async ({ invitation }) => {
            editableRole(invitation.role)
          },
          beforeUpdateMemberRole: async ({ member, newRole }) => {
            if (member.role === 'owner')
              throw new APIError('FORBIDDEN', {
                message: 'O proprietário mantém a administração do workspace.',
              })
            editableRole(newRole)
          },
          beforeRemoveMember: async ({ member }) => {
            if (member.role === 'owner')
              throw new APIError('FORBIDDEN', {
                message: 'O proprietário mantém a administração do workspace.',
              })
          },
          afterRemoveMember: async ({ member }) => {
            await db.query('UPDATE grants SET revoked=true WHERE workspace_id=$1 AND user_id=$2', [
              member.organizationId,
              member.userId,
            ])
          },
        },
      }),
      ...(desktop ? [desktop.plugin] : []),
      ...(dashboardKey
        ? [dash({ apiKey: dashboardKey, activityTracking: { enabled: false } })]
        : []),
    ],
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
  const current = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!current) throw new Fault('unauthorized', 'Entre no OpenSocial.', 401)
  const { user, session } = current
  const requested = req.headers['x-workspace-id']
  let workspaceId = String(requested || session.activeOrganizationId || '')
  if (
    !requested &&
    (!workspaceId ||
      !(
        await db.query('SELECT 1 FROM members WHERE workspace_id=$1 AND user_id=$2', [
          workspaceId,
          user.id,
        ])
      ).length)
  ) {
    workspaceId = await defaultWorkspace(db, user.id)
    await db.query('UPDATE auth_session SET active_organization_id=$2 WHERE id=$1', [
      session.id,
      workspaceId,
    ])
  }
  const m = await one(db, 'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [
    workspaceId,
    user.id,
  ])
  return { userId: user.id, workspaceId, role: m.role, scopes, accounts: null }
}
