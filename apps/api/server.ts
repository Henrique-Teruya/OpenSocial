import Fastify from 'fastify'
import { z, ZodError } from 'zod'
import { Readable } from 'node:stream'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Database } from '../../packages/database/index.ts'
import { Fault, hash, one, origin, validSignature, previewUrl } from '../../packages/core/config.ts'
import { results } from '../../packages/core/results.ts'
import { operations, execute } from '../../packages/core/operations.ts'
import { mcpServer } from '../../packages/core/mcp.ts'
import { deleteObject, ingest, openMedia } from '../../packages/storage/index.ts'
import { authentication, principal } from './auth.ts'
import { addStudio } from './studio.ts'
import { addBilling } from './billing.ts'
import { requireSubscription } from '../../packages/core/subscriptions.ts'
import { addSocialBroker } from './social-broker.ts'
import { addOAuth } from './oauth.ts'
import { installationInfo } from '../../packages/core/diagnostics.ts'

import type { DesktopAccess } from './desktop-access.ts'

export function api(db: Database, desktop?: DesktopAccess) {
  const app = Fastify({
      logger: { level: process.env.LOG_LEVEL || 'warn' },
      disableRequestLogging: true,
      bodyLimit: 1048576,
    }),
    auth = authentication(db, desktop)
  const rate = new Map<string, { n: number; until: number }>()
  const purge = setInterval(() => {
    for (const [k, v] of rate) if (v.until <= Date.now()) rate.delete(k)
  }, 60000)
  purge.unref()
  app.addHook('onClose', async () => clearInterval(purge))
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Request-Id', req.id)
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer')
    if (req.url !== '/health') {
      const k = req.ip + (req.url.startsWith('/api/oauth/register') ? ':register' : ':general'),
        now = Date.now()
      let usage = rate.get(k)
      if (!usage || usage.until <= now) {
        usage = { n: 0, until: now + 60000 }
        rate.set(k, usage)
      }
      if (++usage.n > (k.endsWith(':register') ? 20 : 1200)) {
        reply.header('Retry-After', '60')
        throw new Fault('rate_limited', 'Tente novamente em um minuto.', 429)
      }
    }
    if (
      req.headers.origin &&
      req.headers.origin !== origin() &&
      !['GET', 'HEAD'].includes(req.method)
    )
      throw new Fault('origin', 'Origem não autorizada.', 403)
  })
  app.setErrorHandler((err: any, req, reply) => {
    const operation = (req.params as { name?: unknown })?.name
    const context =
      typeof operation === 'string' && Object.hasOwn(operations, operation) ? { operation } : {}
    if (err instanceof ZodError)
      return reply.code(400).send({
        code: 'invalid_input',
        message: err.issues.map((x) => x.path.join('.') + ' ' + x.message).join(' · '),
        ...context,
      })
    if (err instanceof Fault) {
      if (err.status === 401)
        reply.header(
          'WWW-Authenticate',
          'Bearer resource_metadata="' + origin() + '/.well-known/oauth-protected-resource/mcp"',
        )
      return reply.code(err.status).send({
        code: err.code,
        message: err.message,
        ...context,
        ...(err.code === 'action_required' ? { url: origin() + '/?view=settings' } : {}),
      })
    }
    const status = err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500
    app.log.error({ requestId: req.id, name: err.name, code: err.code }, 'request failed')
    return reply.code(status).send({
      code: 'request_failed',
      message: status === 500 ? 'Falha ao concluir a operação.' : 'Requisição inválida.',
    })
  })
  app.get('/health', async () => {
    await db.query('SELECT 1')
    return { status: 'ok' }
  })
  app.get('/api/v1/info', async () => ({ ...installationInfo(), personalDesktop: !!desktop }))
  app.addContentTypeParser('application/octet-stream', (req, payload, done) => done(null, payload))
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  )
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    handler: async (req, reply) => {
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers))
        if (v && typeof v === 'string') headers.set(k, v)
      headers.set('x-opensocial-peer', req.ip)
      const res = await auth.handler(
        new Request(origin() + req.url, {
          method: req.method,
          headers,
          ...(req.method === 'POST' ? { body: JSON.stringify(req.body || {}) } : {}),
        }),
      )
      for (const [k, v] of res.headers)
        if (k !== 'set-cookie' && k !== 'content-length') reply.header(k, v)
      if (res.headers.getSetCookie().length) reply.header('set-cookie', res.headers.getSetCookie())
      return reply.code(res.status).send(await res.text())
    },
  })
  app.get('/api/v1/openapi.json', async () => ({
    openapi: '3.1.0',
    info: { title: 'OpenSocial', version: installationInfo().apiVersion },
    components: {
      securitySchemes: {
        agent: { type: 'http', scheme: 'bearer' },
        session: { type: 'apiKey', in: 'cookie', name: 'better-auth.session_token' },
      },
    },
    security: [{ agent: [] }, { session: [] }],
    paths: Object.fromEntries(
      Object.entries(operations).map(([name, op]) => [
        '/api/v1/operations/' + name,
        {
          post: {
            operationId: name,
            description: op.description,
            parameters: op.write
              ? [
                  {
                    in: 'header',
                    name: 'Idempotency-Key',
                    required: true,
                    schema: { type: 'string' },
                  },
                ]
              : [],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: z.toJSONSchema(op.schema, { unrepresentable: 'any', io: 'input' }),
                },
              },
            },
            responses: {
              '200': {
                description: 'Resultado da operação',
                content: {
                  'application/json': {
                    schema: z.toJSONSchema(results[name], { unrepresentable: 'any' }),
                  },
                },
              },
              '403': { description: 'Acesso insuficiente' },
            },
          },
        },
      ]),
    ),
  }))
  app.get('/api/v1/catalog', async (req) => {
    const a = await principal(db, auth, req)
    return Object.entries(operations).map(([name, op]) => ({
      name,
      description: op.description,
      scope: op.scope,
      write: op.write,
      result: z.toJSONSchema(results[name], { unrepresentable: 'any' }),
      schema: z.toJSONSchema(op.schema, { unrepresentable: 'any', io: 'input' }),
    }))
  })
  app.post('/api/v1/operations/:name', async (req) =>
    execute(
      db,
      await principal(db, auth, req),
      (req.params as any).name,
      (req.body || {}) as Record<string, unknown>,
      req.headers['idempotency-key'] as string | undefined,
    ),
  )
  app.put('/api/media/:id/upload', async (req) => {
    const { id } = req.params as any,
      { ticket } = z.object({ ticket: z.string().max(100) }).parse(req.query)
    if (!(req.body instanceof Readable))
      throw new Fault('content_type', 'Use application/octet-stream.', 415)
    const owner = await one(
      db,
      'SELECT workspace_id FROM media WHERE id=$1 AND ticket=$2 AND expires_at>now()',
      [id, hash(ticket)],
    )
    await requireSubscription(db, owner.workspace_id)
    const asset = await one(
      db,
      "UPDATE media SET status='uploading',expires_at=CASE WHEN expected_sha256 IS NOT NULL THEN now()+interval '6 minutes' ELSE expires_at END WHERE id=$1 AND ticket=$2 AND expires_at>now() AND status='upload_pending' AND (media.uploaded_by IS NULL OR EXISTS(SELECT 1 FROM members m WHERE m.user_id=media.uploaded_by AND m.workspace_id=media.workspace_id AND m.role IN ('editor','owner'))) AND (upload_grant IS NULL OR EXISTS(SELECT 1 FROM effective_grants g WHERE g.id=media.upload_grant AND g.active AND 'media'=ANY(g.scopes))) RETURNING *",
      [id, hash(ticket)],
    )
    let stored = false
    try {
      const metadata = await ingest(req.body, asset.object_key, asset.name, asset.expected_sha256)
      stored = true
      return await one(
        db,
        "UPDATE media SET metadata=$2,status='ready',ticket=null WHERE id=$1 AND status='uploading' AND ticket=$3 RETURNING id,name,status,metadata",
        [id, JSON.stringify(metadata), hash(ticket)],
      )
    } catch (e) {
      const restored = await db.query(
        "UPDATE media SET status='upload_pending' WHERE id=$1 AND status='uploading' AND ticket=$2 RETURNING id",
        [id, hash(ticket)],
      )
      if (stored && !restored.length) await deleteObject(asset.object_key)
      throw e
    }
  })
  app.get('/api/media/:id/thumbnail', async (req, reply) => {
    const { id } = req.params as any,
      { exp, sig } = z.object({ exp: z.string(), sig: z.string() }).parse(req.query)
    if (!validSignature(id + '.jpg', exp, sig))
      throw new Fault('expired', 'Link da miniatura expirado.', 403)
    const m = await one(
      db,
      "SELECT object_key FROM media WHERE id=$1 AND status='ready' AND metadata->>'thumbnail'='true'",
      [id],
    )
    const f = await openMedia(m.object_key + '.jpg')
    return reply.type('image/jpeg').header('Cache-Control', 'private, max-age=300').send(f.stream)
  })
  app.get('/api/media/:id/content', async (req, reply) => {
    const { id } = req.params as any,
      { exp, sig } = z.object({ exp: z.string(), sig: z.string() }).parse(req.query)
    if (!validSignature(id, exp, sig)) throw new Fault('expired', 'Link de mídia expirado.', 403)
    const m = await one(
        db,
        "SELECT object_key,metadata FROM media WHERE id=$1 AND status='ready'",
        [id],
      ),
      f = await openMedia(m.object_key, req.headers.range)
    reply
      .header('Cache-Control', 'private, no-store')
      .header('Accept-Ranges', 'bytes')
      .header('Content-Length', f.size)
      .type(m.metadata?.mime || 'video/mp4')
    if (f.contentRange) reply.code(206).header('Content-Range', f.contentRange)
    return reply.send(f.stream)
  })
  app.post('/mcp', async (req, reply) => {
    if (!req.headers.authorization)
      throw new Fault('unauthorized', 'Delegação necessária para MCP.', 401)
    const actor = await principal(db, auth, req)
    const server = mcpServer((name, input, key) => execute(db, actor, name, input, key))
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    reply.hijack()
    reply.raw.on('close', () => {
      void server.close()
    })
    await transport.handleRequest(req.raw, reply.raw, req.body)
  })
  addStudio(app, db, auth)
  addBilling(app, db, auth)
  addSocialBroker(app, db)
  addOAuth(app, db, auth)
  return app
}
