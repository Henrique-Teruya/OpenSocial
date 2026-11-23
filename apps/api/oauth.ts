import type { FastifyInstance } from 'fastify'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  Fault,
  getSecret,
  hash,
  origin,
  scopes,
  seal,
  token,
  uid,
  unseal,
  one,
} from '../../packages/core/config.ts'
import { grant } from '../../packages/core/operations.ts'
import { exchange } from '../../packages/integrations/index.ts'
import type { Database } from '../../packages/database/index.ts'
import { principal, sessionUser, type Auth } from './auth.ts'

import { requireSubscription } from '../../packages/core/subscriptions.ts'
const safeRedirect = (s: string) => {
  try {
    const u = new URL(s)
    return (
      !u.hash &&
      !u.username &&
      !u.password &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
    )
  } catch {
    return false
  }
}
export function addOAuth(app: FastifyInstance, db: Database, auth: Auth) {
  const accountsResult = (result: string) => origin() + '/?view=accounts&connection=' + result
  app.get(
    '/api/social/:platform/callback',
    {
      errorHandler(error, req, reply) {
        if (!req.headers.accept?.includes('text/html')) throw error
        const reason =
          error instanceof Fault &&
          ['unauthorized', 'channel_required', 'not_found'].includes(error.code)
            ? error.code
            : 'failed'
        return reply.redirect(accountsResult(reason))
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
      const user = await sessionUser(auth, req),
        p = z.enum(['youtube', 'instagram', 'tiktok']).parse((req.params as any).platform)
      const { code, state, error } = z
        .object({
          code: z.string().min(1).optional(),
          state: z.string().min(1),
          error: z.string().optional(),
        })
        .parse(req.query)
      const result = await db.tx(async (q) => {
        const f = await one(
          q,
          'SELECT * FROM oauth_flows WHERE state_hash=$1 AND platform=$2 AND user_id=$3 AND expires_at>now() AND NOT completed AND verifier IS NOT NULL FOR UPDATE',
          [hash(state), p, user.id],
        )
        if (error === 'access_denied') {
          await q.query('UPDATE oauth_flows SET verifier=NULL WHERE id=$1', [f.id])
          return 'cancelled'
        }
        if (error || !code)
          throw new Fault('connection_failed', 'A rede não concluiu a autorização.')
        await requireSubscription(q, f.workspace_id)
        const stored = unseal(f.verifier)
        const m = await one(q, 'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [
          f.workspace_id,
          user.id,
        ])
        if (m.role === 'viewer') throw new Fault('forbidden', 'Acesso insuficiente.', 403)
        if (stored.grantId)
          await one(
            q,
            "SELECT id FROM grants WHERE id=$1 AND workspace_id=$2 AND NOT revoked AND expires_at>now() AND 'accounts'=ANY(scopes)",
            [stored.grantId, f.workspace_id],
          )
        const profile = await exchange(p, code, stored.verifier, stored.keys)
        if (stored.accountId)
          await one(
            q,
            'SELECT id FROM social_accounts WHERE id=$1 AND workspace_id=$2 AND remote_id=$3 AND platform=$4',
            [stored.accountId, f.workspace_id, profile.id, p],
          )
        const a = await one(
          q,
          "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name,scopes) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id,platform,remote_id) DO UPDATE SET status='connected',name=excluded.name,scopes=excluded.scopes RETURNING id",
          [uid(), f.workspace_id, p, profile.id, profile.name, profile.scopes],
        )
        await q.query(
          'INSERT INTO credentials VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET sealed=excluded.sealed',
          [a.id, seal(profile.credentials)],
        )
        await q.query('UPDATE oauth_flows SET completed=true,verifier=null WHERE id=$1', [f.id])
        return 'connected'
      })
      return reply.redirect(accountsResult(result))
    },
  )
  const resource = origin() + '/mcp'
  const protectedMetadata = () => ({
    resource,
    authorization_servers: [origin()],
    scopes_supported: scopes,
    bearer_methods_supported: ['header'],
  })
  app.get('/.well-known/oauth-protected-resource/mcp', protectedMetadata)
  app.get('/.well-known/oauth-protected-resource', protectedMetadata)
  app.get('/.well-known/oauth-authorization-server', async () => ({
    issuer: origin(),
    authorization_endpoint: origin() + '/api/oauth/authorize',
    token_endpoint: origin() + '/api/oauth/token',
    registration_endpoint: origin() + '/api/oauth/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: scopes,
  }))
  app.post('/api/oauth/register', async (req, reply) => {
    const i = z
      .object({
        redirect_uris: z.array(z.string().max(2048).refine(safeRedirect)).min(1).max(6),
        client_name: z.string().max(100).default('Cliente MCP'),
        token_endpoint_auth_method: z.literal('none').optional(),
      })
      .parse(req.body)
    const id = uid()
    await db.query('INSERT INTO agent_clients VALUES($1,$2,$3)', [
      id,
      i.client_name,
      i.redirect_uris,
    ])
    return reply.code(201).send({
      client_id: id,
      client_name: i.client_name,
      redirect_uris: i.redirect_uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
    })
  })
  const authParams = z.object({
    client_id: z.string(),
    redirect_uri: z.string(),
    response_type: z.literal('code'),
    code_challenge_method: z.literal('S256'),
    code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    state: z.string().max(2048).default(''),
    resource: z.literal(resource).optional(),
    scope: z.string().default('read'),
  })
  async function validated(params: unknown) {
    const v = authParams.parse(params),
      client = await one(db, 'SELECT * FROM agent_clients WHERE id=$1 AND $2=ANY(redirects)', [
        v.client_id,
        v.redirect_uri,
      ])
    const requested = [...new Set(v.scope.split(' ').filter(Boolean))]
    if (requested.some((s) => !scopes.includes(s as any)))
      throw new Fault('invalid_scope', 'Escopo inválido.')
    return { v, client, requested }
  }
  app.get('/api/oauth/authorize', async (req, reply) => {
    const { v } = await validated(req.query)
    return reply.redirect(
      origin() +
        '/?authorize=' +
        encodeURIComponent(new URLSearchParams(v as Record<string, string>).toString()),
    )
  })
  app.post('/api/oauth/consent', async (req) => {
    const a = await principal(db, auth, req)
    if (a.grantId || a.role !== 'owner')
      throw new Fault('forbidden', 'Apenas o titular pode delegar.', 403)
    const input = z
      .object({
        params: z.record(z.string(), z.string()),
        accounts: z.array(z.string()).nullable(),
        approve: z.boolean(),
      })
      .parse(req.body)
    const { v, client, requested } = await validated(input.params),
      url = new URL(v.redirect_uri)
    url.searchParams.set('state', v.state)
    if (!input.approve) {
      url.searchParams.set('error', 'access_denied')
      return { url: url.toString() }
    }
    await requireSubscription(db, a.workspaceId)
    const code = token()
    await db.tx(async (q) => {
      const g = await grant(q, a, {
        name: client.name,
        scopes: requested,
        accounts: input.accounts,
        days: 1,
      })
      await q.query("INSERT INTO agent_codes VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes')", [
        hash(code),
        client.id,
        v.redirect_uri,
        v.code_challenge,
        g.id,
      ])
      await q.query(
        'INSERT INTO audit(id,workspace_id,user_id,operation,subject) VALUES($1,$2,$3,$4,$5)',
        [uid(), a.workspaceId, a.userId, 'oauth_consent', g.id],
      )
    })
    url.searchParams.set('code', code)
    return { url: url.toString() }
  })
  app.post('/api/oauth/token', async (req, reply) => {
    const i = z
      .object({
        grant_type: z.literal('authorization_code'),
        client_id: z.string(),
        redirect_uri: z.string(),
        code: z.string(),
        code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
        resource: z.literal(resource).optional(),
      })
      .parse(req.body)
    const access = 'os_' + token()
    const issued = await db.tx(async (q) => {
      const c = await one(
        q,
        'DELETE FROM agent_codes WHERE digest=$1 AND client_id=$2 AND redirect_uri=$3 AND challenge=$4 AND expires_at>now() RETURNING grant_id',
        [
          hash(i.code),
          i.client_id,
          i.redirect_uri,
          createHash('sha256').update(i.code_verifier).digest('base64url'),
        ],
      )
      return one(
        q,
        'UPDATE grants SET digest=$2 WHERE id=$1 AND NOT revoked AND expires_at>now() RETURNING scopes,expires_at',
        [c.grant_id, hash(access)],
      )
    })
    reply.header('Cache-Control', 'no-store')
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: Math.max(0, Math.floor((+new Date(issued.expires_at) - Date.now()) / 1000)),
      scope: issued.scopes.join(' '),
    }
  })
}
