import { join, resolve, sep, extname } from 'node:path'
import { stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { initSecret, dataDir, origin } from '../packages/core/config.ts'
import { database } from '../packages/database/index.ts'
import { initStorage } from '../packages/storage/index.ts'
import { desktopAccess } from '../apps/api/desktop-access.ts'
import { api } from '../apps/api/server.ts'
import { startWorker } from '../apps/worker/engine.ts'
await initSecret()
await initStorage()
const db = await database(undefined, join(dataDir(), 'postgres'))
const access = await desktopAccess(db)
const app = api(db, access)
const ui = resolve(process.env.OPENSOCIAL_DESKTOP_UI ?? 'web')
const mime: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
}
app.addHook('onRequest', async (req, res) => {
  if (req.headers.host !== new URL(origin()).host) return res.code(403).send()
})
app.setNotFoundHandler(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.code(404).send()
  let name = decodeURIComponent(new URL(req.url, origin()).pathname)
  if (['/', '/estudio', '/estudio/'].includes(name)) name = '/estudio.html'
  if (['/termos', '/privacidade', '/exclusao-de-dados', '/contato'].includes(name))
    name = '/comercial' + name + '/index.html'
  if (name === '/conhecer') name = '/comercial/index.html'
  if (name === '/docs') name = '/docs/index.html'
  if (name.endsWith('/')) name += 'index.html'
  const path = resolve(ui, '.' + name)
  if (!path.startsWith(ui + sep) || !(await stat(path).catch(() => null))?.isFile())
    return res.code(404).send()
  return res.type(mime[extname(path)] || 'application/octet-stream').send(createReadStream(path))
})
// Acquire the listening port before dispatching any publication.
await app.listen({ host: '127.0.0.1', port: Number(new URL(origin()).port) })
const stop = await startWorker(db)
let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  await stop()
  await app.close()
  await db.close()
  process.disconnect?.()
}
process.on('message', async (msg) => {
  if (msg === 'stop') return void shutdown()
  if (!msg || typeof msg !== 'object' || !('id' in msg) || !('action' in msg)) return
  const { action, id } = msg
  if (!(action === 'window' || action === 'cli' || action === 'mcp')) return
  try {
    const value = action === 'window' ? access.ticket() : await access.credential(action)
    process.send?.({ id, value })
  } catch (error) {
    process.send?.({ id, error: error instanceof Error ? error.message : 'Falha no acesso local.' })
  }
})
process.once('disconnect', () => void shutdown())
process.once('SIGTERM', () => void shutdown())
process.send?.('ready')
