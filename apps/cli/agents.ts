import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { constants } from 'node:fs'
import { mkdir, copyFile, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { skillNames, readSkill, skillsPath } from '../../packages/core/skills.ts'
import { Fault } from '../../packages/core/config.ts'

const run = promisify(execFile)
const help =
  'Use opensocial agents setup codex|claude|antigravity ou opensocial skills list|read <nome>.'
export async function agentCommand(args: string[]) {
  const [cmd, action, name, ...rest] = args.filter((arg) => arg !== '--json')
  if (rest.length) throw new Fault('invalid_command', help)
  if (cmd === 'skills' && action === 'list' && !name) return skillNames
  if (cmd === 'skills' && action === 'read') return { name, markdown: await readSkill(name) }
  if (cmd !== 'agents' || action !== 'setup' || !['claude', 'codex', 'antigravity'].includes(name))
    throw new Fault('invalid_command', help)
  const dir =
    name === 'codex'
      ? join(homedir(), '.agents', 'skills')
      : name === 'claude'
        ? join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills')
        : join(homedir(), '.gemini', 'config', 'skills')
  for (const skill of skillNames) {
    const target = join(dir, skill)
    await mkdir(target, { recursive: true })
    for (const file of ['SKILL.md', 'LICENSE']) {
      const source = join(skillsPath, skill, file),
        dest = join(target, file)
      try {
        await copyFile(source, dest, constants.COPYFILE_EXCL)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
        if (!(await readFile(source)).equals(await readFile(dest)))
          throw new Fault(
            'configuration_conflict',
            'Revise o arquivo local antes de instalar a atualização: ' + dest,
          )
      }
    }
  }
  // Desktop supplies an absolute launcher, including on GUI hosts with a limited PATH.
  const command =
    process.env.OPENSOCIAL_CLI_PATH || process.env.OPENSOCIAL_EXECUTABLE || 'opensocial'
  if (name === 'antigravity') {
    const path = join(homedir(), '.gemini', 'config', 'mcp_config.json')
    await mkdir(dirname(path), { recursive: true })
    const load = () =>
      readFile(path, 'utf8').catch((e) => {
        if (e.code === 'ENOENT') return ''
        throw e
      })
    const previous = await load()
    const config = JSON.parse(previous || '{}')
    config.mcpServers ??= {}
    const prior = config.mcpServers.opensocial
    if (prior && (prior.command !== command || JSON.stringify(prior.args) !== '["mcp"]'))
      throw new Fault(
        'configuration_conflict',
        'Já existe uma configuração MCP diferente chamada opensocial.',
      )
    if (!prior) {
      config.mcpServers.opensocial = { command, args: ['mcp'] }
      const tmp = path + '.' + randomUUID()
      try {
        await writeFile(tmp, JSON.stringify(config, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
        if ((await load()) !== previous)
          throw new Fault('configuration_conflict', 'O arquivo MCP foi alterado. Tente novamente.')
        await rename(tmp, path)
      } finally {
        await rm(tmp, { force: true })
      }
    }
  } else {
    let existing: string | undefined
    const getArgs = ['mcp', 'get', 'opensocial']
    if (name === 'codex') getArgs.push('--json')
    try {
      existing = (await run(name, getArgs, { cwd: dir })).stdout
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Fault(
          'client_missing',
          'Instale o cliente oficial ' + name + ' para registrar o MCP.',
        )
      const output = e as { stdout?: string; stderr?: string }
      if (!/No MCP server (?:named|found with name)/i.test(output.stdout + ' ' + output.stderr))
        throw new Fault(
          'client_error',
          'O cliente ' + name + ' não conseguiu ler a configuração MCP.',
        )
    }
    if (existing === undefined)
      await run(
        name,
        name === 'claude'
          ? [
              'mcp',
              'add',
              '--scope',
              'user',
              '--transport',
              'stdio',
              'opensocial',
              '--',
              command,
              'mcp',
            ]
          : ['mcp', 'add', 'opensocial', '--', command, 'mcp'],
        { cwd: dir },
      )
    else {
      const transport =
        name === 'codex'
          ? JSON.parse(existing).transport
          : {
              command: /^\s*command:\s*(.+)$/im.exec(existing)?.[1]?.trim(),
              args: [/^\s*args:\s*(.+)$/im.exec(existing)?.[1]?.trim()],
            }
      if (transport?.command !== command || JSON.stringify(transport.args) !== '["mcp"]')
        throw new Fault(
          'configuration_conflict',
          'Confira o servidor opensocial já registrado no cliente.',
        )
    }
  }
  return {
    client: name,
    skills: skillNames,
    directory: dir,
    mcp: 'opensocial',
    next: 'Reabra o cliente e consulte agents_connection.',
  }
}
