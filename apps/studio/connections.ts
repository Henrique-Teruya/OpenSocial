import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile, mkdtemp } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { createServer } from 'node:http'
import { spawn, type ChildProcess } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { hash, initSecret, origin } from '../../packages/core/config.ts'
import { billingMode } from '../../packages/core/subscriptions.ts'
import { pairShape, pairing, linkProof, modelList } from '../../packages/core/studio-link.ts'
import { antigravityCLI, command, cliEnv, type EditRun } from './render.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const localPairing = billingMode() === 'local'
if (localPairing) await initSecret()
const dir = resolve(process.env.DATA_DIR || '.data', 'studio-links')
const cwd = await mkdtemp(join(tmpdir(), 'opensocial-connect-'))
await mkdir(dir, { recursive: true, mode: 0o700 })
const port = Number(process.env.STUDIO_PORT || 41731)
const stop = new AbortController()
const sessions = new Map<string, ChildProcess>()
const run = (bin: string, args: string[], stdin?: string, timeout = 30000) =>
  command(bin === 'agy' ? antigravityCLI() : bin, args, {
    includeStderr: bin === 'agy' && (args.includes('--help') || args[0] === 'models'),
    cwd,
    stdin,
    signal: stop.signal,
    timeout,
    env: bin === 'docker' ? process.env : cliEnv(),
  })
const defaultModel = (name: string) => [{ id: 'default', name: 'Padrão do ' + name }]
type Provider = EditRun['provider']
async function models(provider: Provider) {
  if (provider === 'codex') {
    try {
      await run('codex', ['login', 'status'])
    } catch (e: any) {
      if (e.code === 'ENOENT') throw Error('Instale o Codex CLI neste computador.')
      await run('codex', ['login'], undefined, 300000)
    }
    const raw = JSON.parse(await run('codex', ['debug', 'models']))
    return modelList.parse(
      raw.models
        .filter((m: any) => m.visibility === 'list')
        .map((m: any) => ({ id: m.slug, name: m.display_name || m.slug })),
    )
  }
  if (provider === 'claude') {
    const logged = await run('claude', ['auth', 'status', '--json']).then(
      (v) => JSON.parse(v).loggedIn,
      () => false,
    )
    if (!logged) await run('claude', ['auth', 'login', '--claudeai'], undefined, 300000)
    const handshake =
      JSON.stringify({
        type: 'control_request',
        request_id: 'init',
        request: { subtype: 'initialize' },
      }) + '\n'
    const output = await run(
      'claude',
      [
        '-p',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--verbose',
        '--tools',
        '',
        '--strict-mcp-config',
        '--no-session-persistence',
      ],
      handshake,
    )
    const catalog = output
      .split('\n')
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return {}
        }
      })
      .find((e) => Array.isArray(e.response?.response?.models))?.response.response.models
    return catalog?.length
      ? modelList.parse(
          catalog.map((m: any) => ({ id: m.value || 'default', name: m.displayName || m.value })),
        )
      : defaultModel('Claude')
  }
  const help = await run('agy', ['--help']).catch((e: Error) => {
    if ('code' in e && e.code === 'ENOENT')
      throw Error('Instale o Antigravity CLI neste computador.')
    return e.message
  })
  if (/--model\b/.test(help)) {
    const discover = async () => {
      const data = await run('agy', ['models']).catch(() => '')
      return data.split('\n').flatMap((line) => {
        const m = /^\s*([\w.-]+)(?:\t+| {2,})(\S.*)$/.exec(line)
        return m && m[1].toLowerCase() !== 'slug' ? [{ id: m[1], name: m[2].trim() }] : []
      })
    }
    let catalog = await discover()
    if (!catalog.length && process.platform === 'darwin') {
      await run('open', ['-a', 'Antigravity'])
      for (let i = 0; i < 40 && !catalog.length; i++) {
        await pause(3000)
        catalog = await discover()
      }
    }
    if (!catalog.length) throw Error('Entre no Antigravity deste computador e conecte novamente.')
    return modelList.parse(catalog)
  }
  // Early versions have one active model and no model-list or selection flag.
  const check = await run(
    'agy',
    ['--sandbox', '--print-timeout', '30s', '-p', 'Responda apenas OPENSOCIAL_OK.'],
    undefined,
    45000,
  ).catch(() => '')
  if (!check.includes('OPENSOCIAL_OK'))
    throw Error(
      'Abra o Antigravity CLI (agy), entre na sua conta e clique em Conectar novamente. A atualização do CLI libera a escolha individual de modelos.',
    )
  return defaultModel('Antigravity')
}
type Binding = { workspace: string; provider: Provider; credential: string }
const fileOf = (b: Binding) =>
  join(dir, hash(origin() + '|' + b.workspace + '|' + b.provider) + '.json')
async function startWorker(b: Binding) {
  const path = fileOf(b),
    prior = sessions.get(path)
  prior?.kill('SIGTERM')
  let image = process.env.OPENSOCIAL_RENDER_IMAGE
  if (!image)
    image = await run('docker', [
      'image',
      'inspect',
      '--format',
      '{{.Id}}',
      'opensocial-voice:local',
    ]).then(
      () => 'opensocial-voice:local',
      () => 'opensocial-local:0.1',
    )
  const child = spawn(process.execPath, ['--import', 'tsx', 'apps/studio/main.ts'], {
    env: {
      ...process.env,
      OPENSOCIAL_URL: origin(),
      OPENSOCIAL_STUDIO_TOKEN: b.credential,
      OPENSOCIAL_STUDIO_PROVIDER: b.provider,
      OPENSOCIAL_RENDER_IMAGE: image,
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  sessions.set(path, child)
  child.once('exit', () => {
    if (sessions.get(path) === child) sessions.delete(path)
  })
}
const server = createServer(async (req, res) => {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (req.headers.host !== '127.0.0.1:' + port || req.headers.origin !== origin())
    return send(403, { message: 'Origem não autorizada.' })
  res.setHeader('Access-Control-Allow-Origin', origin())
  res.setHeader('Vary', 'Origin')
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    return send(200, {})
  }
  if (
    req.method !== 'POST' ||
    req.url !== '/connect' ||
    !req.headers['content-type']?.startsWith('application/json')
  )
    return send(404, {})
  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 8000) return send(413, {})
    }
    const { ticket } = JSON.parse(body),
      p = localPairing
        ? pairing(ticket)
        : await (async () => {
            const preview = await fetch(new URL('/api/studio/pair-preview', origin()), {
              method: 'POST',
              redirect: 'error',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ ticket }),
              signal: AbortSignal.timeout(15000),
            })
            if (!preview.ok)
              throw Error('O pedido de conexão expirou. Conecte novamente no estúdio.')
            return pairShape
              .pick({ workspace: true, provider: true, nonce: true })
              .parse(await preview.json())
          })()
    await run('docker', ['info', '--format', '{{.ServerVersion}}']).catch(() => {
      throw Error('Abra o Docker Desktop para conectar o estúdio.')
    })
    const catalog = await models(p.provider)
    const linked = await fetch(new URL('/api/studio/link', origin()), {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ticket,
        proof: localPairing ? linkProof(ticket) : undefined,
        models: catalog,
      }),
    })
    if (!linked.ok) throw Error((await linked.json()).message || 'A conexão expirou.')
    const binding: Binding = {
      workspace: p.workspace,
      provider: p.provider,
      credential: (await linked.json()).credential,
    }
    const file = fileOf(binding),
      tmp = file + '.' + p.nonce
    await writeFile(tmp, JSON.stringify({ ...binding, origin: origin() }), { mode: 0o600 })
    await rename(tmp, file)
    await startWorker(binding)
    send(200, { models: catalog })
  } catch (e: any) {
    send(400, {
      message:
        e.code === 'ENOENT'
          ? 'O aplicativo de IA precisa estar instalado neste computador.'
          : String(e.message).slice(-500),
    })
  }
})
server.on('error', (e) => {
  console.error(e.message)
  process.exitCode = 1
  stop.abort()
})
server.listen(port, '127.0.0.1', async () => {
  console.log(
    'Conexões locais prontas. Abra Configurações → Inteligências artificiais em ' + origin() + '.',
  )
  for (const f of await readdir(dir)) {
    if (!f.endsWith('.json')) continue
    const b = JSON.parse(await readFile(join(dir, f), 'utf8'))
    if (b.origin === origin()) await startWorker(b)
  }
})
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    stop.abort()
    server.close()
    for (const child of sessions.values()) child.kill('SIGTERM')
    void rm(cwd, { force: true, recursive: true })
  })
