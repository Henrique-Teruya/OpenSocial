import { execFile, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { commands, providerEnvironment } from './cli-provider.ts'
import type { ServiceProvider } from './providers.ts'

const exec = promisify(execFile)
const methodId = 'oauth-personal'

async function googleLogin(cwd: string, signal: AbortSignal) {
  const child = spawn(commands.antigravity, ['acp'], {
    cwd,
    env: providerEnvironment(),
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    signal,
  })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const messages = lines[Symbol.asyncIterator]()
  child.on('error', () => lines.close())
  child.stdin.on('error', () => lines.close())

  async function request(id: number, method: string, params: object) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    for (;;) {
      const message = await messages.next()
      if (message.done) throw Error('O Antigravity encerrou o login.')
      const reply = JSON.parse(message.value)
      if (reply?.id !== id || reply.method !== undefined) continue
      if (reply.error || !reply.result) throw Error('O Antigravity recusou o login.')
      return reply.result
    }
  }

  try {
    const hello = await request(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
    if (
      hello.protocolVersion !== 1 ||
      !hello.authMethods?.some(
        (method: { id: string; type?: string }) =>
          method.id === methodId && (!method.type || method.type === 'agent'),
      )
    )
      throw Error('Atualize o Antigravity CLI para uma versão com login Google via ACP.')
    await request(2, 'authenticate', { methodId })
  } finally {
    lines.close()
    child.stdin.end()
    child.kill()
  }
}

export async function officialLogin(provider: ServiceProvider) {
  const cwd = await mkdtemp(join(tmpdir(), 'opensocial-login-'))
  const signal = AbortSignal.timeout(285000)
  try {
    if (provider === 'antigravity') await googleLogin(cwd, signal)
    else
      await exec(commands.claude, ['auth', 'login', '--claudeai'], {
        cwd,
        env: providerEnvironment(),
        signal,
        windowsHide: true,
        maxBuffer: 64 * 1024,
      })
  } catch {
    const client = provider === 'antigravity' ? 'Antigravity CLI (agy)' : 'Claude Code (claude)'
    const reason = signal.aborted ? 'O tempo de login acabou.' : 'O login não foi concluído.'
    throw Error(
      `${reason} Confira se o ${client} está instalado e atualizado. Você também pode entrar no cliente oficial e usar a conexão local.`,
    )
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
