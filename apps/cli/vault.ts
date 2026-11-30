import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Fault } from '../../packages/core/config.ts'

const secretPattern = /^os_[A-Za-z0-9_-]+$/
const label = 'OpenSocial CLI'
const key = (origin: string) => createHash('sha256').update(origin).digest('hex')
const vaulted = () =>
  new Fault('vault_unavailable', 'O cofre de credenciais do sistema está indisponível.')

function command(
  program: string,
  args: string[],
  input = '',
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    const output: Buffer[] = []
    const abort = setTimeout(() => child.kill(), 20_000)
    child.stdout.on('data', (bytes: Buffer) => output.push(bytes))
    child.stdin.on('error', () => {})
    child.once('error', () => {
      clearTimeout(abort)
      reject(vaulted())
    })
    child.once('close', (code) => {
      clearTimeout(abort)
      resolve({ code, output: Buffer.concat(output).toString('utf8').trim() })
    })
    child.stdin.end(input)
  })
}

function windowsVault(origin: string) {
  if (!process.env.LOCALAPPDATA) throw vaulted()
  const dir = join(process.env.LOCALAPPDATA, 'OpenSocial')
  return { dir, path: join(dir, key(origin) + '.dpapi') }
}
function powershell(script: string, input: string) {
  return command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], input)
}

type DesktopAction = 'cli' | 'mcp' | 'window'
let desktop:
  | {
      origin: string
      request: (action: DesktopAction) => Promise<string>
      implicit: boolean
      rememberLogin: () => Promise<void>
    }
  | undefined

// Configured in memory by the packaged launcher, never inherited by child processes.
export function useDesktopProfile(
  origin: string,
  request: (action: DesktopAction) => Promise<string>,
  implicit: boolean,
  rememberLogin: () => Promise<void>,
) {
  desktop = { origin, request, implicit, rememberLogin }
}
export async function desktopWindowFragment(origin: string) {
  return desktop?.origin === origin ? desktop.request('window') : ''
}
export async function readCredential(
  origin: string,
  allowEnvironment = true,
  tool: 'cli' | 'mcp' = 'cli',
) {
  if (allowEnvironment && process.env.OPENSOCIAL_TOKEN) {
    if (!secretPattern.test(process.env.OPENSOCIAL_TOKEN))
      throw new Fault('invalid_credential', 'A delegação configurada no ambiente é inválida.', 401)
    return process.env.OPENSOCIAL_TOKEN
  }
  if (allowEnvironment && desktop?.implicit && desktop.origin === origin) {
    try {
      return await desktop.request(tool)
    } catch (error) {
      throw new Fault(
        'desktop_access',
        error instanceof Error ? error.message : 'Reabra o estúdio local.',
        401,
      )
    }
  }
  const account = key(origin)
  let result: Awaited<ReturnType<typeof command>>
  if (process.platform === 'darwin') {
    result = await command('/usr/bin/security', [
      'find-generic-password',
      '-s',
      label,
      '-a',
      account,
      '-w',
    ])
    if (result.code === 44) return undefined
  } else if (process.platform === 'linux') {
    result = await command('secret-tool', ['lookup', 'service', 'opensocial', 'origin', account])
    if (result.code === 1 && !result.output) return undefined
  } else if (process.platform === 'win32') {
    const data = await readFile(windowsVault(origin).path, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return null
      throw vaulted()
    })
    if (!data) return undefined
    result = await powershell(
      "$s = ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim()); [System.Net.NetworkCredential]::new('', $s).Password",
      data,
    )
  } else throw vaulted()
  if (result.code !== 0 || !secretPattern.test(result.output)) throw vaulted()
  return result.output
}

export async function saveCredential(origin: string, credential: string) {
  if (!secretPattern.test(credential))
    throw new Fault('invalid_credential', 'O servidor retornou uma delegação inválida.')
  const account = key(origin)
  if (process.platform === 'darwin') {
    // security's interactive input keeps the secret out of the process argument list.
    const result = await command(
      '/usr/bin/security',
      ['-i'],
      `add-generic-password -U -s "${label}" -a ${account} -w ${credential}\n`,
    )
    if (result.code !== 0) throw vaulted()
  } else if (process.platform === 'linux') {
    const result = await command(
      'secret-tool',
      ['store', '--label=' + label, 'service', 'opensocial', 'origin', account],
      credential,
    )
    if (result.code !== 0) throw vaulted()
  } else if (process.platform === 'win32') {
    const vault = windowsVault(origin)
    const result = await powershell(
      'ConvertFrom-SecureString (ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim()) -AsPlainText -Force)',
      credential,
    )
    if (result.code !== 0 || !/^[0-9a-f]+$/i.test(result.output)) throw vaulted()
    await mkdir(vault.dir, { recursive: true })
    await writeFile(vault.path, result.output, { mode: 0o600 })
  } else throw vaulted()
  if ((await readCredential(origin, false)) !== credential) throw vaulted()
  if (desktop?.origin === origin) await desktop.rememberLogin()
}
