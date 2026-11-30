import assert from 'node:assert/strict'
import childProcess, { type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { dashboardTunnelOptions, startDashboardTunnel } from '../scripts/dashboard-tunnel.ts'

const env = {
  NODE_ENV: 'test' as const,
  PORT: '3001',
  BETTER_AUTH_API_KEY: 'dashboard-test-key',
  BETTER_AUTH_TUNNEL_URL: 'https://dashboard.example.ngrok-free.dev',
  BETTER_AUTH_NGROK_BIN: '/test/ngrok',
  BETTER_AUTH_NGROK_CONFIG: '/test/ngrok.yml',
}

test('o túnel é opt-in e acompanha a porta mantendo a política e a inspeção desativada', () => {
  assert.equal(
    dashboardTunnelOptions({ NODE_ENV: 'test', BETTER_AUTH_API_KEY: 'configured' }),
    undefined,
  )
  for (const port of ['3001', '3099']) {
    const options = dashboardTunnelOptions({ ...env, PORT: port })!
    assert.equal(options.upstream, `http://127.0.0.1:${port}`)
    assert.equal(options.command, env.BETTER_AUTH_NGROK_BIN)
    assert.deepEqual(options.args, [
      'http',
      `http://127.0.0.1:${port}`,
      '--url',
      env.BETTER_AUTH_TUNNEL_URL,
      '--config',
      resolve(env.BETTER_AUTH_NGROK_CONFIG),
      '--traffic-policy-file',
      resolve('scripts/ngrok-better-auth.yml'),
      '--inspect=false',
      '--log',
      'stdout',
      '--log-format',
      'json',
    ])
  }
  assert.throws(
    () => dashboardTunnelOptions({ ...env, BETTER_AUTH_API_KEY: '' }),
    /BETTER_AUTH_API_KEY/,
  )
  for (const url of [
    'http://dashboard.example',
    'https://token@example.com',
    'https://example.com/api/auth',
  ])
    assert.throws(
      () => dashboardTunnelOptions({ ...env, BETTER_AUTH_TUNNEL_URL: url }),
      /origem HTTPS/,
    )
  assert.throws(() => dashboardTunnelOptions({ ...env, PORT: '65536' }), /porta válida/)
})

test('sem configuração não consulta a rede nem inicia processos', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch')
  const spawnMock = t.mock.method(childProcess, 'spawn')
  await startDashboardTunnel({ NODE_ENV: 'test' }, new AbortController().signal)
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.equal(spawnMock.mock.callCount(), 0)
})

test('aguarda a API e encerra o ngrok junto com o supervisor', async (t) => {
  t.mock.method(console, 'log', () => {})
  let killed = 0,
    healthChecks = 0
  const tunnel = Object.assign(new EventEmitter(), {
    kill(signal: string) {
      assert.equal(signal, 'SIGTERM')
      killed++
      tunnel.emit('exit', 0)
      return true
    },
  }) as ChildProcess
  t.mock.method(globalThis, 'fetch', async (url: any) => {
    healthChecks++
    assert.equal(
      url,
      healthChecks < 3 ? 'http://127.0.0.1:4100/health' : 'http://127.0.0.1:3001/health',
    )
    return healthChecks === 1 ? new Response('', { status: 503 }) : Response.json({ status: 'ok' })
  })
  const spawnMock = t.mock.method(childProcess, 'spawn', () => tunnel)
  const shutdown = new AbortController()
  assert.equal(await startDashboardTunnel(env, shutdown.signal), tunnel)
  assert.equal(healthChecks, 3)
  assert.equal(spawnMock.mock.callCount(), 1)
  assert.equal(killed, 0)
  shutdown.abort()
  shutdown.abort()
  assert.equal(killed, 1)
})

test('parar durante a inicialização impede abrir um túnel depois', async (t) => {
  let respond!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    respond = resolve
  })
  t.mock.method(globalThis, 'fetch', () => pending)
  const spawnMock = t.mock.method(childProcess, 'spawn')
  const shutdown = new AbortController()
  const starting = startDashboardTunnel(env, shutdown.signal)
  shutdown.abort()
  respond(Response.json({ status: 'ok' }))
  assert.equal(await starting, undefined)
  assert.equal(spawnMock.mock.callCount(), 0)
})

test('falha do executável é informada sem encerrar o OpenSocial', async (t) => {
  t.mock.method(console, 'log', () => {})
  const errors = t.mock.method(console, 'error', () => {})
  const tunnel = new EventEmitter() as ChildProcess
  t.mock.method(childProcess, 'spawn', () => tunnel)
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok' }))
  const shutdown = new AbortController()
  await startDashboardTunnel(env, shutdown.signal)
  tunnel.emit('error', Object.assign(Error('not found'), { code: 'ENOENT' }))
  assert.match(String(errors.mock.calls[0].arguments[0]), /continua disponível localmente/)
  assert.equal(shutdown.signal.aborted, false)
  shutdown.abort()
})
