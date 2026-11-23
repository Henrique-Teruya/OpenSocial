import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { provider } from '../../packages/core/edit-tools.ts'
import { command, inputsFor, runEdit, type EditRun } from './render.ts'
const base = new URL(process.env.OPENSOCIAL_URL || 'http://localhost:3000')
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) && base.protocol !== 'https:')
  throw Error('Use HTTPS fora do computador local.')
const key = process.env.OPENSOCIAL_STUDIO_TOKEN
if (!key) throw Error('Conecte a IA em Configurações para iniciar esta ponte.')
const stop = new AbortController()
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => stop.abort())
const image = process.env.OPENSOCIAL_RENDER_IMAGE || 'opensocial-local:0.1'
await command('docker', ['image', 'inspect', '--format', '{{.Id}}', image], {
  cwd: process.cwd(),
  signal: stop.signal,
}).catch(() => {
  throw Error(
    'Prepare o renderizador com docker compose build api. Para dublagem, execute npm run studio:voice.',
  )
})
const providers = [provider.parse(process.env.OPENSOCIAL_STUDIO_PROVIDER)]
async function http(path: string, options: RequestInit = {}, signal = stop.signal) {
  const res = await fetch(new URL('/api/studio/' + path, base), {
    ...options,
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    redirect: 'error',
    headers: { authorization: 'Bearer ' + key, ...options.headers },
  })
  if (!res.ok)
    throw Object.assign(
      new Error((await res.json().catch(() => ({}))).message || 'Conexão recusada pelo estúdio.'),
      { status: res.status },
    )
  return res
}
function json(path: string, data: unknown, lease?: string) {
  return http(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(lease ? { 'x-studio-lease': lease } : {}) },
    body: JSON.stringify(data),
  }).then((r) => r.json())
}
async function processRun(run: EditRun) {
  const task = new AbortController(),
    signal = AbortSignal.any([stop.signal, task.signal])
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-studio-'))
  const folder = join(dir, 'input'),
    headers = { 'x-studio-lease': run.lease }
  let heartBusy = false
  const heartbeat = setInterval(async () => {
    if (heartBusy) return
    heartBusy = true
    try {
      await json('poll', { providers, active: { id: run.id, lease: run.lease } })
    } catch {
      task.abort()
    } finally {
      heartBusy = false
    }
  }, 10000)
  try {
    await mkdir(folder)
    for (const media of inputsFor(run)) {
      const r = await http(run.id + '/input/' + encodeURIComponent(media.id), { headers }, signal)
      await pipeline(
        Readable.fromWeb(r.body as any),
        createWriteStream(join(folder, basename(media.file)), { flags: 'wx' }),
        { signal },
      )
    }
    const result = await runEdit(run, dir, signal, image, async (path, name) => {
      const r = await http(
        run.id + '/output?name=' + encodeURIComponent(name),
        {
          method: 'PUT',
          headers: { ...headers, 'content-type': 'application/octet-stream' },
          body: createReadStream(path),
          duplex: 'half',
        } as any,
        signal,
      )
      return (await r.json()).id
    })
    if (!signal.aborted) await json(run.id + '/finish', result, run.lease)
  } catch (e) {
    if (!signal.aborted) {
      const diagnostic = e instanceof Error ? e.message : ''
      const reply = /auth|login|signed in|credentials|token expired|unauthenticated/i.test(
        diagnostic,
      )
        ? 'O agente precisa de login. Entre na conta dele neste computador e clique em Retomar.'
        : /quota|rate.limit|usage.limit/i.test(diagnostic)
          ? 'O limite de uso do agente foi atingido. Retome quando houver saldo ou cota.'
          : 'A edição não terminou. ' +
            diagnostic.replace(/(?:os_|sk-)[\w-]+/g, '[credencial]').slice(-650)
      await json(run.id + '/finish', { status: 'failed', reply }, run.lease)
    }
  } finally {
    clearInterval(heartbeat)
    await rm(dir, { recursive: true, force: true })
  }
}
console.log(
  'Ponte pronta para ' +
    base.origin +
    ' · ' +
    providers.join(', ') +
    '. Mantenha este processo aberto.',
)
while (!stop.signal.aborted) {
  try {
    const { run } = await json('poll', { providers })
    if (run) {
      await processRun(run)
      continue
    }
  } catch (e: any) {
    if (stop.signal.aborted) break
    if ([401, 403].includes(e.status))
      throw Error('A chave expirou ou foi revogada. Conecte a IA novamente em Configurações.')
    console.error(e.message)
  }
  await delay(3000, undefined, { signal: stop.signal }).catch(() => {})
}
