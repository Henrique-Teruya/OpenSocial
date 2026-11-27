import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, open, readFile, rename, link, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname, resolve, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'

export const root = fileURLToPath(new URL('../', import.meta.url))
const dataHome =
  process.platform === 'darwin'
    ? join(homedir(), 'Library', 'Application Support')
    : process.platform === 'win32'
      ? process.env.LOCALAPPDATA
      : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
export const home = resolve(process.env.OPENSOCIAL_DESKTOP_HOME || join(dataHome, 'OpenSocial'))
export const node = process.execPath
export const packagedPath = join(root, 'bin') + delimiter + (process.env.PATH || '')
const installation = join(home, 'installation.json')
const profile = join(home, 'profile.json')

async function store(path, value, exclusive) {
  const tmp = path + '.' + randomUUID()
  const file = await open(tmp, 'wx', 0o600)
  try {
    try {
      await file.writeFile(JSON.stringify(value))
      await file.sync()
    } finally {
      await file.close()
    }
    if (exclusive) await link(tmp, path)
    else await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}
async function availablePort() {
  const probe = createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  return port
}
export async function config() {
  await mkdir(dirname(installation), { recursive: true, mode: 0o700 })
  try {
    return JSON.parse(await readFile(installation, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const port = await availablePort()
  let control = await availablePort()
  while (control === port) control = await availablePort()
  const value = { key: randomBytes(32).toString('hex'), port, control }
  try {
    await store(installation, value, true)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  return JSON.parse(await readFile(installation, 'utf8'))
}
export async function active(cfg) {
  const localOrigin = 'http://127.0.0.1:' + cfg.port
  try {
    const { remote } = JSON.parse(await readFile(profile, 'utf8'))
    return { selected: true, local: !remote, origin: remote ? validate(remote) : localOrigin }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return { selected: false, local: true, origin: localOrigin }
}
function validate(value) {
  const u = URL.parse(value)
  if (
    !u ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw Error('Informe apenas a origem HTTPS do servidor.')
  return u.origin
}
export async function select(remote) {
  await store(profile, { remote: remote === null ? null : validate(remote) }, false)
}
export const signature = (key, data) => createHmac('sha256', key).update(data).digest('hex')
export function matches(a, b) {
  return (
    typeof a === 'string' &&
    /^[0-9a-f]{64}$/.test(a) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
export async function control(cfg, action) {
  const nonce = Date.now() + '.' + randomUUID()
  const response = await fetch('http://127.0.0.1:' + cfg.control + '/' + action, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(150000),
    headers: { 'x-os-nonce': nonce, 'x-os-proof': signature(cfg.key, action + nonce) },
  })
  const data = await response.text()
  if (!matches(response.headers.get('x-os-proof'), signature(cfg.key, nonce + data)))
    throw Error('A porta de controle está ocupada por outro processo.')
  const result = JSON.parse(data)
  if (!response.ok) throw Error(result.error)
  return result
}
