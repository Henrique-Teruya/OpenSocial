import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { config, active, root, node, home, packagedPath, signature, matches } from './state.mjs'

const cfg = await config()
let api,
  bridge,
  bridgeOrigin,
  pending = Promise.resolve()
const seen = new Map()
const defaults = JSON.parse(
  await readFile(join(root, 'desktop', 'defaults.json'), 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return '{}'
    throw e
  }),
)
function alive(p) {
  return !!p && p.exitCode === null && p.signalCode === null
}
async function child(file, profile) {
  const folder = profile.local
    ? join(home, 'local')
    : join(home, 'servers', createHash('sha256').update(profile.origin).digest('hex'))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  // Older local installations encrypt credentials with their installation key.
  const appSecret = profile.local
    ? await readFile(join(folder, 'app.key'), 'utf8')
        .then((key) => key.trim())
        .catch((error) => {
          if (error.code !== 'ENOENT') throw error
          return cfg.key
        })
    : cfg.key
  const env = {
    ...process.env,
    ...defaults,
    PATH: packagedPath,
    NODE_ENV: 'production',
    PUBLIC_URL: profile.origin,
    OPENSOCIAL_URL: profile.origin,
    APP_SECRET: appSecret,
    DATA_DIR: folder,
    BILLING_MODE: profile.local ? 'local' : 'selfhost',
    ENABLE_SIMULATED: process.env.ENABLE_SIMULATED || 'true',
  }
  // Packaged desktop is always local-disk backed; self-hosted configuration belongs to its server.
  for (const key of ['DATABASE_URL', 'REDIS_URL', 'S3_ENDPOINT']) delete env[key]
  return spawn(node, ['--import', 'tsx', file], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
}
async function stopChild(c, graceful = false) {
  if (!alive(c)) return
  const exited = once(c, 'exit')
  if (graceful && c.connected) c.send('stop', () => {})
  else c.kill()
  const timedOut = await Promise.race([
    exited.then(() => false),
    delay(10000, true, { ref: false }),
  ])
  if (timedOut && alive(c)) {
    c.kill('SIGKILL')
    await exited
  }
}
let localProfile,
  recovering = false
async function ensureLocal(profile) {
  if (alive(api)) return
  api = await child('desktop/server.ts', profile)
  const current = api
  try {
    await Promise.race([
      once(current, 'message').then(([msg]) => {
        if (msg !== 'ready') throw Error('Resposta de início inválida.')
      }),
      once(current, 'exit').then(() => {
        throw Error('O serviço local não iniciou. Consulte o log do desktop.')
      }),
      delay(120000, null, { ref: false }).then(() => {
        throw Error('Tempo de início excedido.')
      }),
    ])
  } catch (e) {
    await stopChild(current, true)
    throw e
  }
  localProfile = profile
}
// Requests run serially in the supervisor. Correlation also isolates late replies after a timeout.
function desktopRequest(action) {
  const current = api,
    id = randomUUID()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(Error('O serviço local não respondeu.')), 45000)
    function finish(error, value) {
      clearTimeout(timeout)
      current.off('message', reply)
      current.off('exit', exited)
      if (error) reject(error)
      else resolve(value)
    }
    function reply(msg) {
      if (msg?.id === id) finish(msg.error ? Error(msg.error) : null, msg.value)
    }
    function exited() {
      finish(Error('O serviço local foi encerrado.'))
    }
    current.on('message', reply)
    current.once('exit', exited)
    current.send({ action, id }, (error) => {
      if (error) finish(error)
    })
  })
}
async function handle(action) {
  const profile = await active(cfg)
  if (['window', 'cli', 'mcp'].includes(action)) {
    if (!profile.local) {
      if (action === 'window') return { url: profile.origin + '/estudio' }
      throw Error('O perfil remoto exige autorização no servidor.')
    }
    await ensureLocal(profile)
    const value = await desktopRequest(action)
    return action === 'window'
      ? { url: profile.origin + '/estudio#desktop=' + value }
      : { origin: profile.origin, credential: value }
  }
  if (action === 'start') {
    if (profile.local) await ensureLocal(profile)
    else if ((await stat(join(home, 'local', 'postgres')).catch(() => null))?.isDirectory())
      await ensureLocal({ local: true, origin: 'http://127.0.0.1:' + cfg.port })
    if (bridgeOrigin !== profile.origin || !alive(bridge)) {
      await stopChild(bridge)
      bridgeOrigin = profile.origin
      bridge = await child('apps/studio/connections.ts', profile)
    }
  } else if (action === 'stop') {
    localProfile = undefined
    await stopChild(bridge)
    await stopChild(api, true)
    server.close(() => process.exit(0))
  }
  return {
    ...profile,
    running: action !== 'stop' && (profile.local ? alive(api) : alive(bridge)),
    bridge: alive(bridge),
  }
}
const server = createServer((req, res) => {
  const nonce = req.headers['x-os-nonce'],
    action = req.url?.slice(1)
  if (
    req.method !== 'POST' ||
    !['start', 'stop', 'status', 'window', 'cli', 'mcp'].includes(action) ||
    typeof nonce !== 'string' ||
    !/^\d{13}\.[0-9a-f-]{36}$/.test(nonce) ||
    Math.abs(Date.now() - Number(nonce.slice(0, 13))) > 30000 ||
    seen.has(nonce) ||
    !matches(req.headers['x-os-proof'], signature(cfg.key, action + nonce))
  ) {
    res.writeHead(403)
    res.end()
    return
  }
  for (const [n, t] of seen) if (Date.now() - t > 30000) seen.delete(n)
  seen.set(nonce, Date.now())
  function send(code, data) {
    const body = JSON.stringify(data)
    res.writeHead(code, {
      'content-type': 'application/json',
      'x-os-proof': signature(cfg.key, nonce + body),
    })
    res.end(body)
  }
  pending = pending
    .then(() => handle(action))
    .then(
      (r) => send(200, r),
      (e) => send(500, { error: e.message }),
    )
})
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') console.error(e.message)
  process.exit(1)
})
setInterval(() => {
  if (localProfile && !alive(api) && !recovering) {
    recovering = true
    pending = pending
      .then(async () => {
        if (localProfile) await ensureLocal(localProfile)
      })
      .catch((e) => console.error('Falha na retomada do serviço:', e.message))
      .finally(() => {
        recovering = false
      })
  }
}, 15000).unref()
server.listen(cfg.control, '127.0.0.1')
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    pending.then(() => handle('stop'))
  })
