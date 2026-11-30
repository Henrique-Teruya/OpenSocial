import assert from 'node:assert/strict'
import { test } from 'node:test'
import { database } from '../packages/database/index.ts'
import { initSecret } from '../packages/core/config.ts'
import { api } from '../apps/api/server.ts'
import { desktopAccess } from '../apps/api/desktop-access.ts'

process.env.APP_SECRET = 'isolated-desktop-auth-test-secret-32-characters'
process.env.PUBLIC_URL = 'http://127.0.0.1:42567'
await initSecret()

test('desktop cria uma identidade privada e mantém delegações independentes e revogáveis', async () => {
  const db = await database()
  const desktop = await desktopAccess(db)
  const app = api(db, desktop)
  try {
    const issue = (ticket: string) =>
      app.inject({ method: 'POST', url: '/api/auth/desktop-session', payload: { ticket } })
    const op = (credential: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/operations/agents_connection',
        headers: { authorization: 'Bearer ' + credential },
        payload: {},
      })
    assert.equal((await issue('x'.repeat(43))).statusCode, 403)
    const ticket = desktop.ticket()
    const results = await Promise.all([issue(ticket), issue(ticket)])
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 403])
    assert.ok(results.find((r) => r.statusCode === 200)!.cookies.some((c) => c.httpOnly))
    const [cli, mcp, duplicate] = await Promise.all([
      desktop.credential('cli'),
      desktop.credential('mcp'),
      desktop.credential('cli'),
    ])
    assert.equal(duplicate, cli)
    assert.notEqual(cli, mcp)
    const connection = (await op(cli)).json()
    assert.equal(connection.auth, 'delegated')
    assert.ok(!connection.scopes.includes('admin'))
    await db.query('UPDATE grants SET revoked=true WHERE id=$1', [connection.grantId])
    const reopened = await desktopAccess(db)
    assert.equal((await op(await reopened.credential('cli'))).statusCode, 401)
    assert.equal((await op(await reopened.credential('mcp'))).statusCode, 200)
    assert.equal((await db.query('SELECT id FROM auth_user')).length, 1)
    assert.equal((await db.query('SELECT id FROM projects')).length, 1)
    assert.notEqual(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/sign-up/email',
          payload: { name: 'Outro', email: 'outro@example.test', password: 'senha-de-teste-123' },
        })
      ).statusCode,
      200,
    )
  } finally {
    await app.close()
    await db.close()
  }
})

test('atualização vincula apenas a conta comprovada, e servidor e cloud exigem login', async () => {
  const db = await database()
  const server = api(db)
  let app: ReturnType<typeof api> | undefined
  try {
    for (const mode of ['local', 'test', 'live']) {
      process.env.PUBLIC_URL =
        mode === 'live' ? 'https://studio.example.test' : 'http://127.0.0.1:42567'
      process.env.BILLING_MODE = mode
      assert.equal((await server.inject('/api/v1/info')).json().personalDesktop, false)
      assert.equal(
        (
          await server.inject({
            method: 'POST',
            url: '/api/auth/desktop-session',
            payload: { ticket: 'x'.repeat(43) },
          })
        ).statusCode,
        404,
      )
      assert.equal(
        (
          await server.inject({
            method: 'POST',
            url: '/api/v1/operations/workspace_get',
            payload: {},
          })
        ).statusCode,
        401,
      )
    }
    process.env.PUBLIC_URL = 'http://127.0.0.1:42567'
    process.env.BILLING_MODE = 'local'
    for (const name of ['Alice', 'Bruno']) {
      const signup = await server.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        payload: { name, email: name + '@example.test', password: 'senha-de-teste-123' },
      })
      assert.equal(signup.statusCode, 200, signup.body)
    }
    const desktop = await desktopAccess(db)
    app = api(db, desktop)
    await assert.rejects(desktop.credential('cli'))
    const payload = { ticket: desktop.ticket() }
    const issue = (cookie = '') =>
      app!.inject({
        method: 'POST',
        url: '/api/auth/desktop-session',
        payload,
        headers: { cookie, origin: process.env.PUBLIC_URL },
      })
    assert.equal((await issue()).json().linkRequired, true)
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      payload: { email: 'bruno@example.test', password: 'senha-de-teste-123' },
    })
    assert.equal(login.statusCode, 200, login.body)
    const cookie = login.cookies.map((c) => c.name + '=' + c.value).join('; ')
    const bound = await issue(cookie)
    assert.equal(bound.statusCode, 200, bound.body)
    assert.equal(
      (await db.query('SELECT user_id FROM desktop_owner'))[0].user_id,
      login.json().user.id,
    )
    assert.equal((await issue(cookie)).statusCode, 403)
    const grant = await desktop.credential('cli')
    assert.ok(grant.startsWith('os_'))
    assert.equal((await db.query('SELECT id FROM auth_user')).length, 2)
  } finally {
    await app?.close()
    await server.close()
    await db.close()
  }
})
