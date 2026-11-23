import { join } from 'node:path'
import { database } from '../../packages/database/index.ts'
import { dataDir, initSecret } from '../../packages/core/config.ts'
import { initStorage } from '../../packages/storage/index.ts'
import { startWorker } from '../worker/engine.ts'
import { api } from './server.ts'
await initSecret()
await initStorage()
const db = await database(process.env.DATABASE_URL, join(dataDir(), 'postgres'))
const app = api(db),
  stop = process.env.INLINE_WORKER === 'true' ? await startWorker(db) : async () => {}
await app.listen({
  port: Number(process.env.API_PORT || 4100),
  host: process.env.BIND_HOST || '127.0.0.1',
})
console.log('OpenSocial API disponível na porta ' + (process.env.API_PORT || 4100))
async function close() {
  await stop()
  await app.close()
  await db.close()
}
process.once('SIGTERM', close)
process.once('SIGINT', close)
