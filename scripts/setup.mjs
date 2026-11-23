import { readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
const fields = new Set(['APP_SECRET', 'POSTGRES_PASSWORD', 'STORAGE_SECRET'])
const sample = await readFile(new URL('../.env.example', import.meta.url), 'utf8')
const values = sample.replace(/^(\w+)=$/gm, (line, key) =>
  fields.has(key) ? key + '=' + randomBytes(32).toString('hex') : line,
)
try {
  await writeFile(new URL('../.env', import.meta.url), values, { flag: 'wx', mode: 0o600 })
  console.log('Configuração local criada em .env.')
} catch (e) {
  if (e.code !== 'EEXIST') throw e
  console.log('A instalação já tem um arquivo .env.')
}
