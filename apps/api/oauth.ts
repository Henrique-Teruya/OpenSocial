import { authorizationPage } from './authorization-page.ts'
import { brokerPlatform } from '../../packages/integrations/broker-client.ts'
import { finishConnection } from '../../packages/integrations/finish-connection.ts'
import { studioScopes } from '../../packages/core/access.ts'
import type { FastifyInstance } from 'fastify'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { fromNodeHeaders } from 'better-auth/node'
import {
  Fault,
  accountAccess,
  allow,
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
import {
  accessToken,
  capabilities,
  exchange,
  profileAvatar,
  ProviderError,
  tiktokCreatorInfo,
} from '../../packages/integrations/index.ts'
import type { Database } from '../../packages/database/index.ts'
import { principal, type Auth } from './auth.ts'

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
  app.get('/api/social/accounts/:id/avatar', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const actor = await principal(db, auth, req)
    allow(actor, 'read')
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(req.params)
    accountAccess(actor, id)
    await requireSubscription(db, actor.workspaceId)
    const account = await one(
      db,
      "SELECT id, platform, remote_id, scopes, handle FROM social_accounts WHERE id=$1 AND workspace_id=$2 AND status='connected' AND platform IN ('youtube','instagram','tiktok')",
      [id, actor.workspaceId],
    )
    return { url: await profileAvatar(db, account).catch(() => null) }
  })
  app.get('/api/social/accounts/:id/tiktok-creator', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const actor = await principal(db, auth, req)
    allow(actor, 'publish')
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(req.params)
    accountAccess(actor, id)
    await requireSubscription(db, actor.workspaceId)
    const account = await one(
      db,
      "SELECT id,platform,status,scopes FROM social_accounts WHERE id=$1 AND workspace_id=$2 AND platform='tiktok'",
      [id, actor.workspaceId],
    )
    if (!capabilities(account).publish)
      throw new Fault(
        'tiktok_unavailable',
        'A conta precisa de autorização para publicar no TikTok.',
      )
    try {
      return await tiktokCreatorInfo(await accessToken(db, account))
    } catch (error) {
      if (error instanceof ProviderError) {
        if (error.status === 401)
          throw new Fault('tiktok_unavailable', 'Reconecte a conta para publicar no TikTok.')
        throw new Fault(
          'tiktok_unavailable',
          'O TikTok não conseguiu carregar as opções de publicação. Tente mais tarde.',
          503,
        )
      }
      throw error
    }
  })
  app.get('/api/social/authorize/:id', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const f = await one(
      db,
      'SELECT platform,verifier FROM oauth_flows WHERE id=$1 AND expires_at>now() AND verifier IS NOT NULL AND NOT completed',
      [id],
    )
    if (!unseal(f.verifier).providerUrl)
      throw new Fault('authorization_expired', 'Inicie uma nova autorização.', 410)
    return authorizationPage(reply, brokerPlatform.parse(f.platform))
  })
  app.post('/api/social/authorize/:id', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const { userCode } = z.object({ userCode: z.string().trim().max(12) }).parse(req.body)
    const proof = token()
    const redirect = await db.tx(async (q) => {
      const f = await one(
        q,
        'SELECT verifier FROM oauth_flows WHERE id=$1 AND expires_at>now() AND verifier IS NOT NULL AND NOT completed FOR UPDATE',
        [id],
      )
      const stored = unseal(f.verifier)
      if (!stored.providerUrl || !stored.browserCode || stored.attempts >= 5) return null
      const valid = stored.browserCode === hash(userCode.toUpperCase())
      const url = stored.providerUrl
      stored.attempts++
      if (valid) {
        delete stored.providerUrl
        stored.browserProof = hash(proof)
      }
      await q.query('UPDATE oauth_flows SET verifier=$2 WHERE id=$1', [id, seal(stored)])
      return valid ? url : null
    })
    if (!redirect)
      throw new Fault(
        'authorization_expired',
        'Confira o código ou inicie uma nova autorização.',
        410,
      )
    return reply
      .header('Cache-Control', 'no-store')
      .header(
        'Set-Cookie',
        'os_social_' +
          id +
          '=' +
          proof +
          '; HttpOnly; SameSite=Lax; Max-Age=600; Path=/api/social/' +
          (origin().startsWith('https:') ? '; Secure' : ''),
      )
      .redirect(redirect, 303)
  })
  app.get(
    '/api/social/:platform/callback',
    {
      errorHandler(error, req, reply) {
        if (!req.headers.accept?.includes('text/html')) throw error
        req.log.warn(
          {
            platform: (req.params as { platform?: string }).platform,
            outcome: error instanceof Fault ? error.code : error.name,
            providerStatus: error instanceof ProviderError ? error.status : undefined,
            providerReason: error instanceof ProviderError ? error.reason : undefined,
            receivedCode: typeof (req.query as { code?: unknown }).code === 'string',
          },
          'social authorization failed',
        )
        const reason =
          error instanceof Fault &&
          ['unauthorized', 'channel_required', 'instagram_account_required', 'not_found'].includes(
            error.code,
          )
            ? error.code
            : 'failed'
        return reply.redirect(accountsResult(reason))
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
      const p = z.enum(['youtube', 'instagram', 'tiktok']).parse((req.params as any).platform)
      const { code, state, error } = z
        .object({
          code: z.string().min(1).optional(),
          state: z.string().min(1),
          error: z.string().optional(),
        })
        .parse(req.query)
      // Session lookup uses its own connection. Resolve it before locking the embedded database.
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
      let browserCompletion = false
      const result = await db.tx(async (q) => {
        const f = await one(
          q,
          'SELECT * FROM oauth_flows WHERE state_hash=$1 AND platform=$2 AND expires_at>now() AND NOT completed AND verifier IS NOT NULL FOR UPDATE',
          [hash(state), p],
        )
        const stored = unseal(f.verifier)
        if (stored.browserCode) {
          const cookieName = 'os_social_' + f.id + '='
          const cookie = (req.headers.cookie || '')
            .split(';')
            .map((c) => c.trim())
            .find((c) => c.startsWith(cookieName))
          if (
            !cookie ||
            !stored.browserProof ||
            hash(cookie.slice(cookieName.length)) !== stored.browserProof
          )
            throw new Fault('unauthorized', 'Abra a autorização pelo OpenSocial.', 401)
          browserCompletion = true
        } else if (session?.user.id !== f.user_id)
          throw new Fault('unauthorized', 'Entre com a conta que iniciou a autorização.', 401)
        if (error === 'access_denied') {
          await q.query('UPDATE oauth_flows SET verifier=NULL WHERE id=$1', [f.id])
          return 'cancelled'
        }
        if (error || !code)
          throw new Fault('connection_failed', 'A rede não concluiu a autorização.')
        await requireSubscription(q, f.workspace_id)
        await finishConnection(q, f, stored, p, () =>
          exchange(p, code, stored.verifier, stored.keys),
        )
        return 'connected'
      })
      if (browserCompletion)
        return reply
          .type('text/plain; charset=utf-8')
          .send(
            result === 'connected'
              ? 'Conta autorizada. Volte ao OpenSocial e confirme a conexão.'
              : 'Autorização cancelada.',
          )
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
    scope: z.string().default(studioScopes.join(' ')),
  })
  async function validated(params: unknown) {
    const v = authParams.parse(params),
      client = await one(db, 'SELECT * FROM agent_clients WHERE id=$1 AND $2=ANY(redirects)', [
        v.client_id,
        v.redirect_uri,
      ])
    const requested = [...new Set(v.scope.split(' ').filter(Boolean))]
    if (!requested.length || requested.some((s) => !scopes.includes(s as any)))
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
  app.post('/api/oauth/consent/preview', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    const actor = await principal(db, auth, req)
    if (actor.grantId || actor.role !== 'owner')
      throw new Fault('forbidden', 'Apenas o titular pode delegar.', 403)
    const { v, client, requested } = await validated(req.body)
    return {
      clientName: client.name,
      redirectUri: v.redirect_uri,
      scopes: requested,
      validForHours: null,
      workspace: await one(db, 'SELECT id,name FROM workspaces WHERE id=$1', [actor.workspaceId]),
    }
  })
  app.post('/api/oauth/consent', async (req) => {
    const a = await principal(db, auth, req)
    if (a.grantId || a.role !== 'owner')
      throw new Fault('forbidden', 'Apenas o titular pode delegar.', 403)
    const input = z
      .object({
        params: z.record(z.string(), z.string()),
        accounts: z.array(z.string()).nullable().default(null),
        scopes: z.array(z.enum(scopes)).min(1).optional(),
        days: z.number().int().min(1).max(365).nullable().default(null),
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
    if (input.scopes?.some((s) => !requested.includes(s)))
      throw new Fault('invalid_scope', 'Escolha somente ações solicitadas pela ferramenta.')
    await requireSubscription(db, a.workspaceId)
    const code = token()
    await db.tx(async (q) => {
      const g = await grant(q, a, {
        name: client.name,
        scopes: input.scopes ?? requested,
        accounts: input.accounts,
        days: input.days,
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
      await one(
        q,
        'UPDATE grants SET digest=$2 WHERE id=$1 AND NOT revoked AND (expires_at IS NULL OR expires_at>now()) RETURNING id',
        [c.grant_id, hash(access)],
      )
      return one(q, 'SELECT scopes,expires_at FROM effective_grants WHERE id=$1 AND active', [
        c.grant_id,
      ])
    })
    reply.header('Cache-Control', 'no-store')
    return {
      access_token: access,
      token_type: 'Bearer',
      ...(issued.expires_at && {
        expires_in: Math.max(0, Math.floor((+new Date(issued.expires_at) - Date.now()) / 1000)),
      }),
      scope: issued.scopes.join(' '),
    }
  })
}
