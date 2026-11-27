import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve, join } from 'node:path'
import { hash, initSecret, origin } from '../../packages/core/config.ts'
import { pairShape, pairing, linkProof } from '../../packages/core/studio-link.ts'
import { accessToken, listModels, persist, revoke, signIn, type ChatGPTAccount } from './chatgpt.ts'
import { runChat } from './main.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const base = origin()
const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)
if (local) await initSecret()
else if (new URL(base).protocol !== 'https:') throw Error('Use HTTPS no servidor próprio.')
const dir = resolve(process.env.DATA_DIR || '.data', 'ai-connections')
await mkdir(dir, { recursive: true, mode: 0o700 })
const port = Number(process.env.STUDIO_PORT || 41731)
type Binding = {
  origin: string
  user: string
  workspace: string
  credential: string
  model: string
  account: ChatGPTAccount
}
const pathFor = (user: string, workspace: string) =>
  join(dir, hash(JSON.stringify([base, user, workspace])) + '.json')
const sessions = new Map<string, { stop: AbortController; work: Promise<void> }>()
const pending = new Set<string>()
async function halt(path: string) {
  const session = sessions.get(path)
  if (session) {
    session.stop.abort()
    await session.work
  }
}
async function start(b: Binding) {
  const path = pathFor(b.user, b.workspace)
  await halt(path)
  const stop = new AbortController()
  const work = runChat(
    base,
    b.credential,
    () => accessToken(b.account, () => persist(path, b)),
    b.model,
    stop.signal,
  )
    .catch(async (e) => {
      if (!stop.signal.aborted && e.status === 401) {
        await revoke(b.account).catch(() => {})
        await unlink(path).catch(() => {})
      }
    })
    .finally(() => sessions.delete(path))
  sessions.set(path, { stop, work })
}
async function readBinding(path: string): Promise<Binding | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (e: any) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
const server = createServer(async (req, res) => {
  function send(status: number, data: unknown) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  if (req.headers.host !== '127.0.0.1:' + port || req.headers.origin !== base)
    return send(403, { message: 'Origem não autorizada.' })
  res.setHeader('Access-Control-Allow-Origin', base)
  res.setHeader('Vary', 'Origin')
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    return send(200, {})
  }
  if (
    req.method !== 'POST' ||
    !['/connect', '/disconnect'].includes(req.url || '') ||
    !req.headers['content-type']?.startsWith('application/json')
  )
    return send(404, {})
  let operation: string | undefined
  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 16000) return send(413, {})
    }
    const { ticket, changeAccount } = JSON.parse(body)
    const identity = local
      ? pairing(ticket)
      : await (async () => {
          const r = await fetch(new URL('/api/studio/pair-preview', base), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ticket }),
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          })
          if (!r.ok) throw Error('A autorização expirou.')
          return pairShape
            .pick({ provider: true, user: true, workspace: true, nonce: true })
            .parse(await r.json())
        })()
    const path = pathFor(identity.user, identity.workspace)
    if (pending.has(path)) return send(409, { message: 'Uma conexão já está em andamento.' })
    operation = path
    pending.add(path)
    const previous = await readBinding(path)
    if (req.url === '/disconnect') {
      await halt(path)
      let revoked = true
      if (previous)
        try {
          await revoke(previous.account)
        } catch {
          revoked = false
        }
      await unlink(path).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
      return send(200, { revoked })
    }
    const account = await signIn(dir, changeAccount ? undefined : previous?.account)
    let saved = false
    try {
      const models = await listModels(account.access)
      await halt(path)
      const linked = await fetch(new URL('/api/studio/link', base), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ticket,
          models,
          accountLabel: account.label,
          proof: local ? linkProof(ticket) : undefined,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      if (!linked.ok) throw Error('Não foi possível vincular o ChatGPT ao workspace.')
      const binding: Binding = {
        origin: base,
        user: identity.user,
        workspace: identity.workspace,
        credential: (await linked.json()).credential,
        model: models[0].id,
        account,
      }
      await persist(path, binding)
      saved = true
      await start(binding)
      if (previous && previous.account.clientId !== account.clientId)
        await revoke(previous.account).catch(() => {})
      send(200, { models })
    } catch (e) {
      if (!saved) {
        await revoke(account).catch(() => {})
        if (previous && !sessions.has(path)) await start(previous)
      }
      throw e
    }
  } catch (e) {
    send(400, { message: (e as Error).message.slice(0, 500) })
  } finally {
    if (operation) pending.delete(operation)
  }
})
server.listen(port, '127.0.0.1', async () => {
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.json')) continue
    try {
      const binding = await readBinding(join(dir, name))
      if (binding?.origin === base) await start(binding)
    } catch {
      console.error('Uma conexão local está indisponível. Conecte o ChatGPT novamente.')
    }
  }
})
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.once(sig, () => {
    server.close()
    server.closeAllConnections()
    for (const { stop } of sessions.values()) stop.abort()
  })
