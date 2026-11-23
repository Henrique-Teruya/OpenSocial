import { database } from '../../packages/database/index.ts'
import { initSecret } from '../../packages/core/config.ts'
import { initStorage } from '../../packages/storage/index.ts'
import { startWorker } from './engine.ts'
if (!process.env.DATABASE_URL)
  throw Error('O worker separado precisa de DATABASE_URL. Use npm run dev para o modo local.')
await initSecret()
await initStorage()
const db = await database(process.env.DATABASE_URL),
  stop = await startWorker(db)
process.once('SIGTERM', async () => {
  await stop()
  await db.close()
})
