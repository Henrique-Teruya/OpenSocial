import assert from 'node:assert/strict'
import { test } from 'node:test'
import { api } from '../apps/api/server.ts'
import { database } from '../packages/database/index.ts'
import { hash, initSecret, token, unseal } from '../packages/core/config.ts'

test('managed social authorization binds browser, installation and approved account; keys remain on broker', async () => {
  const host = 'https://authorize.example.test'
  Object.assign(process.env, {
    PUBLIC_URL: host,
    APP_SECRET: token(),
    OPENSOCIAL_AUTH_SERVER: 'true',
    YOUTUBE_CLIENT_ID: 'operator-client',
    YOUTUBE_CLIENT_SECRET: 'operator-secret',
  })
  await initSecret()
  const db = await database(),
    app = api(db),
    original = globalThis.fetch
  const secret = token()
  try {
    const request = (path: string, body: object) =>
      app.inject({ method: 'POST', url: '/api/broker/' + path, payload: body })
    const started = await request('start', { platform: 'youtube', proof: hash(secret) })
    assert.equal(started.statusCode, 200, started.body)
    const { id, userCode } = started.json()
    assert.equal((await request('claim', { id, secret })).statusCode, 409)
    assert.equal((await request('claim', { id, secret: token() })).statusCode, 410)
    assert.equal((await request('authorize/' + id, { userCode: 'incorrect' })).statusCode, 410)
    const authorized = await request('authorize/' + id, { userCode })
    assert.equal(authorized.statusCode, 303, authorized.body)
    const redirect = new URL(authorized.headers.location!),
      state = redirect.searchParams.get('state')!
    assert.equal(redirect.searchParams.get('redirect_uri'), host + '/api/broker/callback/youtube')
    const callback = '/api/broker/callback/youtube?code=approved&state=' + state
    assert.equal((await app.inject(callback)).statusCode, 410)
    globalThis.fetch = async (url, options) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        const body = new URLSearchParams(String(options?.body))
        assert.equal(body.get('client_secret'), 'operator-secret')
        return Response.json({
          access_token: body.has('refresh_token') ? 'renewed' : 'authorized',
          refresh_token: 'provider-refresh',
          expires_in: 3600,
          scope: 'youtube.upload',
        })
      }
      assert.ok(String(url).includes('youtube/v3/channels'))
      return Response.json({
        items: [{ id: 'my-channel', snippet: { title: 'My channel', customUrl: '@creator' } }],
      })
    }
    const providerFetch = globalThis.fetch
    const ok = await app.inject({
      url: callback,
      headers: { cookie: authorized.cookies.map((c) => c.name + '=' + c.value).join('; ') },
    })
    assert.equal(ok.statusCode, 200, ok.body)
    const claim = await request('claim', { id, secret })
    assert.equal(claim.statusCode, 200, claim.body)
    assert.doesNotMatch(claim.body, /operator-secret|provider-refresh/)
    const profiles = claim.json()
    assert.equal(profiles[0].id, 'my-channel')
    assert.equal(
      (await request('refresh', { grant: profiles[0].credentials.brokerGrant })).json()
        .access_token,
      'renewed',
    )
    assert.equal((await request('refresh', { grant: 'x'.repeat(48) })).statusCode, 410)
    assert.equal((await app.inject(callback)).statusCode, 410)

    // On the user's installation, the managed service holds the app credentials.
    delete process.env.YOUTUBE_CLIENT_ID
    delete process.env.YOUTUBE_CLIENT_SECRET
    process.env.OPENSOCIAL_AUTH_URL = host
    process.env.OPENSOCIAL_AUTH_NETWORKS = 'youtube'
    let proof = ''
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(String(options?.body))
      if (String(url).endsWith('/start')) {
        proof = body.proof
        return Response.json({ id, userCode })
      }
      assert.equal(hash(body.secret), proof)
      return Response.json(profiles)
    }
    const signed = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: host },
      payload: { email: 'owner@example.test', name: 'Owner', password: 'password-for-test' },
    })
    assert.equal(signed.statusCode, 200, signed.body)
    const cookie = signed.cookies.map((c) => c.name + '=' + c.value).join('; ')
    const op = (name: string, body: object) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/operations/' + name,
        headers: { cookie, 'Idempotency-Key': token() },
        payload: body,
      })
    const start = await op('accounts_connect', { platform: 'youtube' })
    assert.equal(start.statusCode, 200, start.body)
    const flow = start.json()
    assert.equal(flow.userCode, userCode)
    const result = await op('accounts_connection_finish', { id: flow.id })
    assert.equal(result.statusCode, 200, result.body)
    assert.equal(
      (await op('accounts_connection_finish', { id: flow.id })).json().status,
      'completed',
    )
    const [row] = await db.query('SELECT sealed FROM credentials')
    assert.equal(unseal(row.sealed).brokerOrigin, host)
    assert.equal(unseal(row.sealed).access_token, 'authorized')
    assert.equal(unseal(row.sealed).app, undefined)

    // BYO applications can complete sign-in in the system browser, outside the desktop session.
    globalThis.fetch = providerFetch
    process.env.YOUTUBE_CLIENT_ID = 'operator-client'
    process.env.YOUTUBE_CLIENT_SECRET = 'operator-secret'
    const own = (
      await op('accounts_connect', { platform: 'youtube', externalBrowser: true })
    ).json()
    const path = new URL(own.url).pathname
    assert.match(path, /^\/api\/social\/authorize\//)
    const launch = await app.inject({
      method: 'POST',
      url: path,
      payload: { userCode: own.userCode },
    })
    assert.equal(launch.statusCode, 303, launch.body)
    const ownState = new URL(launch.headers.location!).searchParams.get('state')!
    const direct = '/api/social/youtube/callback?code=approved&state=' + ownState
    assert.equal((await app.inject({ url: direct })).statusCode, 401)
    const connected = await app.inject({
      url: direct,
      headers: { cookie: launch.cookies.map((c) => c.name + '=' + c.value).join('; ') },
    })
    assert.equal(connected.statusCode, 200, connected.body)
    assert.equal(
      (await op('accounts_connection_finish', { id: own.id })).json().status,
      'completed',
    )
  } finally {
    globalThis.fetch = original
    await app.close()
    await db.close()
  }
})
