import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { ServiceProvider } from './providers.ts'

export const cliModel = 'local-cli'
// Clients generate text only. Studio queries go through the workspace-bound lease in runChat.
const antigravitySettings = JSON.stringify({
  permissions: {
    deny: [
      'command(*)',
      'unsandboxed(*)',
      'read_file(*)',
      'write_file(*)',
      'read_url(*)',
      'execute_url(*)',
      'download_url(*)',
      'mcp(*)',
    ],
  },
})
type Client = 'codex' | ServiceProvider
export const commands = { codex: 'codex', claude: 'claude', antigravity: 'agy' }
const flags = {
  codex: [
    'exec',
    '--ignore-user-config',
    '--ignore-rules',
    '--ephemeral',
    '--skip-git-repo-check',
    '--json',
    '-c',
    'approval_policy="never"',
    '-c',
    'default_permissions="editorial"',
    '-c',
    'permissions.editorial.filesystem={":workspace_roots"="read"}',
    '-c',
    'permissions.editorial.network.enabled=false',
    '-c',
    'web_search="disabled"',
    '-c',
    'project_doc_max_bytes=0',
    '-c',
    'features={shell_tool=false,unified_exec=false,apps=false,plugins=false,computer_use=false,js_repl=false}',
    '-',
  ],
  claude: [
    '--print',
    '--tools',
    '',
    '--permission-mode',
    'dontAsk',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    '',
    '--settings',
    '{"disableAllHooks":true}',
  ],
  antigravity: [
    '--sandbox',
    '--disable-slash-commands',
    '--settings',
    antigravitySettings,
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--print-timeout',
    '180s',
  ],
}
export function providerEnvironment() {
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'production' }
  for (const key of [
    'HOME',
    'USERPROFILE',
    'USER',
    'LOGNAME',
    'LOCALAPPDATA',
    'APPDATA',
    'SystemRoot',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XAUTHORITY',
    'XDG_CURRENT_DESKTOP',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'HTTPS_PROXY',
    'NO_PROXY',
  ]) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  env.PATH = [
    process.env.PATH,
    join(homedir(), '.local', 'bin'),
    ...(process.platform === 'win32' ? [join(homedir(), '.local', 'agy', 'bin')] : []),
  ]
    .filter(Boolean)
    .join(delimiter)
  return env
}

export async function cliAnswer(
  provider: Client,
  instructions: string,
  input: { role: string; content: string }[],
  signal: AbortSignal,
) {
  const command = commands[provider]
  const prompt =
    instructions + '\n\nConversa em ordem cronológica (JSON):\n' + JSON.stringify(input)
  const cwd = await mkdtemp(join(tmpdir(), 'opensocial-ai-'))
  const env = providerEnvironment()
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        command,
        flags[provider],
        { cwd, env, signal, timeout: 185000, maxBuffer: 2_000_000, windowsHide: true },
        (err, out) => {
          if (!err) return resolve(out)
          reject(
            Error(
              `O cliente ${command} não completou a consulta. Confira a instalação, o login e a versão no computador da ponte.`,
            ),
          )
        },
      )
      child.stdin?.on('error', () => {}) // A client can close stdin early on login or flag errors.
      child.stdin?.end(
        provider === 'antigravity'
          ? JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
          : prompt,
      )
    })
    if (provider === 'claude' && stdout.trim()) return stdout.trim()
    if (provider === 'codex') {
      const events = stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      const text = events.findLast(
        (e) => e.type === 'item.completed' && e.item?.type === 'agent_message',
      )?.item.text
      if (events.at(-1)?.type === 'turn.completed' && text?.trim()) return String(text).trim()
    }
    if (provider === 'antigravity') {
      for (const line of stdout.trim().split('\n').reverse()) {
        if (!line.startsWith('{')) continue
        const event = JSON.parse(line)
        if (
          event.event === 'result' &&
          event.result?.status === 'SUCCESS' &&
          event.result.response?.trim()
        )
          return String(event.result.response).trim()
      }
    }
    throw Error(
      `O cliente ${command} não retornou texto. Confira o login e as permissões da sessão.`,
    )
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
