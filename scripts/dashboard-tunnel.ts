import childProcess from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export function dashboardTunnelOptions(env: NodeJS.ProcessEnv) {
  const configuredUrl = env.BETTER_AUTH_TUNNEL_URL?.trim()
  if (!configuredUrl) return
  if (!env.BETTER_AUTH_API_KEY?.trim())
    throw Error('Configure BETTER_AUTH_API_KEY para iniciar o túnel do dashboard.')
  const url = URL.parse(configuredUrl)
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw Error('BETTER_AUTH_TUNNEL_URL deve ser a origem HTTPS cadastrada no Better Auth.')
  const port = Number(env.PORT || '3000')
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('PORT deve ser uma porta válida para iniciar o túnel.')
  const localBinary = resolve('.data/bin', process.platform === 'win32' ? 'ngrok.exe' : 'ngrok')
  const command =
    env.BETTER_AUTH_NGROK_BIN?.trim() || (existsSync(localBinary) ? localBinary : 'ngrok')
  const config =
    env.BETTER_AUTH_NGROK_CONFIG?.trim() ||
    (existsSync('.data/ngrok.yml') ? '.data/ngrok.yml' : undefined)
  const upstream = `http://127.0.0.1:${port}`
  return {
    command,
    upstream,
    url: url.origin,
    args: [
      'http',
      upstream,
      '--url',
      url.origin,
      ...(config ? ['--config', resolve(config)] : []),
      '--traffic-policy-file',
      resolve('scripts/ngrok-better-auth.yml'),
      '--inspect=false',
      '--log',
      'stdout',
      '--log-format',
      'json',
    ],
  }
}

export async function startDashboardTunnel(env: NodeJS.ProcessEnv, signal: AbortSignal) {
  try {
    const options = dashboardTunnelOptions(env)
    if (!options || signal.aborted) return
    const deadline = Date.now() + 120_000
    const backend = env.INTERNAL_API_URL || `http://127.0.0.1:${env.API_PORT || '4100'}`
    // Wait for the API first, avoiding proxy errors while the embedded database starts.
    for (const base of [backend, options.upstream]) {
      for (;;) {
        signal.throwIfAborted()
        try {
          const response = await fetch(base.replace(/\/$/, '') + '/health', {
            signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
          })
          if (response.ok && (await response.json()).status === 'ok') break
        } catch {
          signal.throwIfAborted()
        }
        if (Date.now() >= deadline)
          throw Error('O OpenSocial não ficou disponível a tempo de iniciar o túnel.')
        await delay(500, undefined, { signal })
      }
    }
    signal.throwIfAborted()
    console.log(`[Better Auth] Iniciando túnel ${options.url} → ${options.upstream}`)
    const tunnel = childProcess.spawn(options.command, options.args, { env, stdio: 'inherit' })
    const stop = () => {
      tunnel.kill('SIGTERM')
    }
    signal.addEventListener('abort', stop, { once: true })
    tunnel.once('error', () => {
      signal.removeEventListener('abort', stop)
      console.error(
        '[Better Auth] Não foi possível executar ngrok. Instale o agente ou configure BETTER_AUTH_NGROK_BIN. O OpenSocial continua disponível localmente.',
      )
    })
    tunnel.once('exit', (code) => {
      signal.removeEventListener('abort', stop)
      if (!signal.aborted)
        console.error(
          `[Better Auth] O túnel encerrou (código ${code ?? 'sinal'}). Confira a configuração e reinicie npm run dev. O OpenSocial continua disponível localmente.`,
        )
    })
    return tunnel
  } catch (error) {
    if (!signal.aborted)
      console.error(
        '[Better Auth] ' + (error instanceof Error ? error.message : 'Falha ao iniciar o túnel.'),
      )
  }
}
