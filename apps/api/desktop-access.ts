import { createAuthEndpoint, getSessionFromCtx } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { z } from 'zod'
import { studioScopes } from '../../packages/core/access.ts'
import { seal, unseal, uid, token } from '../../packages/core/config.ts'
import { grant } from '../../packages/core/ops/workspace.ts'
import type { Database } from '../../packages/database/index.ts'
import { defaultWorkspace } from './auth.ts'

// Only the native desktop entry point constructs this object. Tickets are issued over
// the supervisor's authenticated control channel and disappear on service restart.
export async function desktopAccess(db: Database) {
  await db.tx(async (q) => {
    if ((await q.query('SELECT 1 FROM auth_user LIMIT 1')).length) return
    const id = uid()
    await q.query(
      'INSERT INTO auth_user(id,name,email,created,updated) VALUES($1,$2,$3,now(),now())',
      [id, 'Meu computador', id + '@desktop.invalid'],
    )
    await q.query('INSERT INTO desktop_owner(user_id) VALUES($1)', [id])
  })
  const tickets = new Map<string, number>()
  return {
    ticket() {
      const now = Date.now()
      for (const [ticket, until] of tickets) if (until <= now) tickets.delete(ticket)
      const ticket = token()
      tickets.set(ticket, now + 600_000)
      return ticket
    },
    plugin: {
      id: 'opensocial-desktop',
      endpoints: {
        desktopSession: createAuthEndpoint(
          '/desktop-session',
          { method: 'POST', body: z.object({ ticket: z.string().length(43) }) },
          async (ctx) => {
            const { ticket } = ctx.body
            const valid = () => (tickets.get(ticket) ?? 0) > Date.now()
            if (!valid())
              throw ctx.error('FORBIDDEN', { message: 'Reabra o estúdio pelo aplicativo.' })
            const [owner] = await db.query('SELECT user_id FROM desktop_owner')
            // Imported or upgraded profiles must prove which existing account to keep.
            const userId = owner?.user_id ?? (await getSessionFromCtx(ctx))?.user.id
            if (!userId) return ctx.json({ linkRequired: true })
            if (!valid() || !tickets.delete(ticket)) throw ctx.error('FORBIDDEN')
            if (!owner) {
              await db.query(
                'INSERT INTO desktop_owner(user_id) VALUES($1) ON CONFLICT DO NOTHING',
                [userId],
              )
              const [linked] = await db.query('SELECT user_id FROM desktop_owner')
              if (linked?.user_id !== userId) throw ctx.error('FORBIDDEN')
            }
            const adapter = ctx.context.internalAdapter
            const user = await adapter.findUserById(userId)
            if (!user) throw ctx.error('UNAUTHORIZED')
            const session = await adapter.createSession(user.id)
            await setSessionCookie(ctx, { session, user })
            ctx.setHeader('Cache-Control', 'no-store')
            return ctx.json({ linkRequired: false })
          },
        ),
      },
    },
    async credential(tool: 'cli' | 'mcp') {
      const [owner] = await db.query('SELECT user_id FROM desktop_owner')
      if (!owner)
        throw Error('Abra o aplicativo e entre uma vez com a conta existente neste computador.')
      const userId = owner.user_id as string
      const workspaceId = await defaultWorkspace(db, userId)
      return db.tx(async (q) => {
        await q.query('SELECT user_id FROM desktop_owner FOR UPDATE')
        const [saved] = await q.query(
          'SELECT credential FROM desktop_delegations WHERE workspace_id=$1 AND user_id=$2 AND tool=$3',
          [workspaceId, userId, tool],
        )
        // Reuse the original grant even when revoked. The API enforces live access limits.
        if (saved) return unseal<string>(saved.credential)
        const [member] = await q.query(
          'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2',
          [workspaceId, userId],
        )
        if (member?.role !== 'owner')
          throw Error('O titular deste estúdio precisa autorizar a conexão da ferramenta.')
        const { credential, id } = await grant(
          q,
          { workspaceId, userId },
          {
            name: tool === 'cli' ? 'CLI deste computador' : 'MCP deste computador',
            scopes: studioScopes,
            accounts: null,
            days: null,
          },
        )
        await q.query(
          'INSERT INTO desktop_delegations(workspace_id,user_id,tool,grant_id,credential) VALUES($1,$2,$3,$4,$5)',
          [workspaceId, userId, tool, id, seal(credential)],
        )
        return credential
      })
    },
  }
}
export type DesktopAccess = Awaited<ReturnType<typeof desktopAccess>>
