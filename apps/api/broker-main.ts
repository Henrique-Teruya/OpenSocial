import Fastify from 'fastify'
import { join } from 'node:path'
import { ZodError } from 'zod'
import { database } from '../../packages/database/index.ts'
import { Fault, dataDir, initSecret } from '../../packages/core/config.ts'
import { configured } from '../../packages/integrations/index.ts'
import { addSocialBroker } from './social-broker.ts'

if (process.env.OPENSOCIAL_AUTH_SERVER !== 'true')
  throw Error('Ative OPENSOCIAL_AUTH_SERVER para iniciar o serviço de autorização.')

await initSecret()
const db = await database(process.env.DATABASE_URL, join(dataDir(), 'postgres'))
const app = Fastify({ bodyLimit: 128 * 1024, logger: true, disableRequestLogging: true })
app.addHook('onRequest', async (_req, reply) => {
  reply.header('Cache-Control', 'no-store')
  reply.header('Referrer-Policy', 'no-referrer')
  reply.header('X-Content-Type-Options', 'nosniff')
})
app.addContentTypeParser(
  'application/x-www-form-urlencoded',
  { parseAs: 'string' },
  (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
)
app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
  if (error instanceof Fault)
    return reply.code(error.status).send({ code: error.code, message: error.message })
  const status = error instanceof ZodError ? 400 : (error.statusCode ?? 500)
  if (status >= 500) req.log.error({ name: error.name }, 'Falha no serviço de autorização')
  return reply.code(status).send({ code: 'request_failed' })
})
app.get('/api/broker/health', async () => {
  await db.query('SELECT 1')
  return { status: 'ok', youtubeConfigured: configured('youtube') }
})
addSocialBroker(app, db)
app.addHook('onClose', () => db.close())
await app.listen({
  port: Number(process.env.API_PORT || 4100),
  host: process.env.BIND_HOST || '127.0.0.1',
})
process.once('SIGTERM', () => void app.close())
process.once('SIGINT', () => void app.close())
