import { authorizationPage } from './authorization-page.ts'
import type { FastifyInstance } from 'fastify'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { Database, Row } from '../../packages/database/index.ts'
import { Fault, hash, origin, seal, token, uid, unseal } from '../../packages/core/config.ts'
import { brokerPlatform, type BrokerPlatform } from '../../packages/integrations/broker-client.ts'
import {
  configured,
  consentUrl,
  exchange,
  ProviderError,
  refreshCredentials,
} from '../../packages/integrations/index.ts'

const redirect = (p: string) => origin() + '/api/broker/callback/' + p
const invalid = () =>
  new Fault('authorization_expired', 'A autorização expirou ou foi recusada.', 410)
function credentials(platform: BrokerPlatform, t: Row) {
  if (typeof t.access_token !== 'string' || (t.expires !== null && !Number.isFinite(t.expires)))
    throw new ProviderError(502)
  // The opaque grant carries only the provider token needed to renew. Application keys stay here.
  const grant = {
    kind: 'social-refresh-v1',
    platform,
    refresh_token: t.refresh_token,
    ...(platform === 'instagram' && {
      access_token: t.access_token,
      mode: t.mode,
      expires: t.expires,
    }),
  }
  return { access_token: t.access_token, expires: t.expires, brokerGrant: seal(grant) }
}
export function addSocialBroker(app: FastifyInstance, db: Database) {
  if (process.env.OPENSOCIAL_AUTH_SERVER !== 'true') return
  if (!origin().startsWith('https://'))
    throw Error('O serviço de autorização requer PUBLIC_URL HTTPS.')
  app.addHook('onReady', async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS social_broker_requests (
      id text PRIMARY KEY, platform text NOT NULL, proof text NOT NULL, code_hash text NOT NULL,
      attempts int NOT NULL DEFAULT 0, state_hash text UNIQUE, verifier text, profiles text,
      denied boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL)`)
    await db.query('CREATE INDEX IF NOT EXISTS broker_expiry ON social_broker_requests(expires_at)')
    await db.query('DELETE FROM social_broker_requests WHERE expires_at <= now()')
  })
  const purge = setInterval(() => {
    void db.query('DELETE FROM social_broker_requests WHERE expires_at <= now()').catch(() => {})
  }, 60000)
  purge.unref()
  app.addHook('onClose', async () => clearInterval(purge))
  app.post('/api/broker/start', async (req, reply) => {
    const { platform, proof } = z
      .object({ platform: brokerPlatform, proof: z.string().regex(/^[\da-f]{64}$/) })
      .parse(req.body)
    if (!configured(platform)) throw new Fault('unavailable', 'Esta rede aguarda ativação.', 503)
    const id = uid(),
      userCode = randomBytes(4).toString('hex').toUpperCase()
    await db.query(
      "INSERT INTO social_broker_requests (id,platform,proof,code_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes')",
      [id, platform, proof, hash(userCode)],
    )
    reply.header('Cache-Control', 'no-store')
    return { id, userCode }
  })
  app.get('/api/broker/authorize/:id', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const [row] = await db.query(
      'SELECT platform FROM social_broker_requests WHERE id=$1 AND expires_at>now() AND attempts<5 AND state_hash IS NULL AND NOT denied',
      [id],
    )
    if (!row) throw invalid()
    const platform = brokerPlatform.parse(row.platform)
    return authorizationPage(reply, platform)
  })
  app.post('/api/broker/authorize/:id', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    const { userCode } = z.object({ userCode: z.string().trim().max(12) }).parse(req.body)
    const state = token(),
      verifier = token()
    const [row] = await db.query(
      `UPDATE social_broker_requests SET attempts=attempts+1,
      state_hash=CASE WHEN code_hash=$2 THEN $3 END, verifier=CASE WHEN code_hash=$2 THEN $4 END
      WHERE id=$1 AND expires_at>now() AND attempts<5 AND state_hash IS NULL AND NOT denied RETURNING platform,state_hash`,
      [id, hash(userCode.toUpperCase()), hash(state), seal(verifier)],
    )
    if (!row?.state_hash) throw invalid()
    return reply
      .header('Cache-Control', 'no-store')
      .header(
        'Set-Cookie',
        'os_broker_' +
          id +
          '=' +
          hash(state) +
          '; Secure; HttpOnly; SameSite=Lax; Path=/api/broker/callback; Max-Age=600',
      )
      .redirect(consentUrl(row.platform, state, verifier, undefined, redirect(row.platform)), 303)
  })
  app.get('/api/broker/callback/:platform', async (req, reply) => {
    const platform = brokerPlatform.parse((req.params as Row).platform)
    const { state, code, error } = z
      .object({
        state: z.string().max(200),
        code: z.string().max(4096).optional(),
        error: z.string().optional(),
      })
      .parse(req.query)
    const status = await db.tx(async (q) => {
      const [row] = await q.query(
        'SELECT * FROM social_broker_requests WHERE platform=$1 AND state_hash=$2 AND expires_at>now() AND verifier IS NOT NULL FOR UPDATE',
        [platform, hash(state)],
      )
      if (
        !row ||
        !(req.headers.cookie || '').split('; ').includes('os_broker_' + row.id + '=' + hash(state))
      )
        throw invalid()
      const profiles =
        code && !error
          ? (
              await exchange(platform, code, unseal(row.verifier), undefined, redirect(platform))
            ).map((p) => ({ ...p, credentials: credentials(platform, p.credentials) }))
          : null
      await q.query(
        'UPDATE social_broker_requests SET verifier=NULL,denied=$2,profiles=$3 WHERE id=$1',
        [row.id, !profiles, profiles ? seal(profiles) : null],
      )
      return profiles
        ? 'Autorização concluída. Volte ao OpenSocial para conectar a conta.'
        : 'Autorização cancelada.'
    })
    return reply.header('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(status)
  })
  app.post('/api/broker/claim', async (req, reply) => {
    const { id, secret } = z
      .object({ id: z.uuid(), secret: z.string().min(32).max(128) })
      .parse(req.body)
    const [row] = await db.query(
      'SELECT proof,profiles,denied FROM social_broker_requests WHERE id=$1 AND expires_at>now()',
      [id],
    )
    if (!row || !timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(row.proof)) || row.denied)
      throw invalid()
    if (!row.profiles) throw new Fault('authorization_pending', 'Aguardando autorização.', 409)
    return reply.header('Cache-Control', 'no-store').send(unseal(row.profiles))
  })
  app.post('/api/broker/refresh', async (req, reply) => {
    const { grant } = z.object({ grant: z.string().min(32).max(64000) }).parse(req.body)
    let stored
    try {
      stored = unseal(grant)
    } catch {
      throw invalid()
    }
    if (stored?.kind !== 'social-refresh-v1') throw invalid()
    const platform = brokerPlatform.parse(stored.platform)
    if (platform === 'instagram' && stored.mode === 'instagram_unified') {
      if (stored.expires !== null && stored.expires <= Date.now()) throw invalid()
      return reply.header('Cache-Control', 'no-store').send(credentials(platform, stored))
    }
    try {
      const renewed = await refreshCredentials(platform, stored)
      return reply.header('Cache-Control', 'no-store').send(
        credentials(platform, {
          ...stored,
          ...renewed,
          expires: Date.now() + Number(renewed.expires_in) * 1000,
        }),
      )
    } catch (e) {
      if (e instanceof ProviderError && e.status === 401) throw invalid()
      throw e
    }
  })
}
