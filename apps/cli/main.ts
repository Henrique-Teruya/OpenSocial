import { studioScopes } from '../../packages/core/access.ts'
import { findManual, readManual, language, manualPath } from '../../packages/core/manual.ts'
import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ZodError } from 'zod'
import { Fault, scopes } from '../../packages/core/config.ts'
import { StudioClient, studioOrigin } from './client.ts'
import { readCredential } from './vault.ts'
import { login } from './login.ts'
import { postOne } from './post.ts'
import { applyBatch, prepareManifest } from './batch.ts'

const manifestHelp = `Uso\n  opensocial agents setup codex|claude|antigravity\n  opensocial skills list | read <nome>\n  opensocial mcp [--url URL] [--media-root PASTA]\n  opensocial schedule suggest --account ID --timezone FUSO [--after ISO]\n  opensocial schedule windows --account ID --windows 12:00,18:00\n  opensocial publications post pedido.json [--dry-run | --confirm --key CHAVE --at ISO]\n    JSON: {mediaId, target: {accountId, ...}, caption, hashtags, timezone, mode: best|schedule|now, at?}\n  opensocial analytics list [--account ID --project ID --from ISO --to ISO --limit N --offset N]\n  opensocial docs list | search <texto> | read <id> | path [id] [--lang pt-BR|en] [--json]\n  opensocial login --url http://localhost:3000 [--scopes read,media,publish] [--no-browser] [--json]\n  opensocial doctor --json\n  opensocial accounts list --json\n  opensocial publications list|summary [--from ISO --to ISO --account ID --project ID --status ESTADO --limit N --offset N] --json\n  opensocial publications get ID --json\n  opensocial delivery health --json\n  opensocial accounts posts --account ID --from ISO --to ISO [--cursor TOKEN] --json\n  opensocial batch plan campanha.json --dry-run --json\n  opensocial batch apply campanha.json --jsonl\n  opensocial batch status <lote> --json\n`
const output = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n')
const errorResult = (e: unknown) =>
  e instanceof Fault
    ? { code: e.code, message: e.message }
    : e instanceof ZodError
      ? {
          code: 'invalid_input',
          message: e.issues.map((issue) => issue.path.join('.') + ' ' + issue.message).join(' · '),
        }
      : { code: 'operation_failed', message: 'O OpenSocial CLI não conseguiu concluir a operação.' }

async function doctor(base: string) {
  const service = new StudioClient(base)
  const checks: { check: string; state: string; detail?: unknown }[] = []
  let info: any
  try {
    await service.json('/health', {}, 5000)
    info = await service.json('/api/v1/info', {}, 5000)
    checks.push({
      check: 'installation',
      state: info.features?.batches === 1 ? 'ready' : 'incompatible_api',
      detail: info,
    })
  } catch (e) {
    const error = errorResult(e)
    checks.push({
      check: 'installation',
      state: error.code === 'http_error' ? 'incompatible_api' : error.code,
      detail: error,
    })
  }
  const cfg = await readFile(
    join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'),
    'utf8',
  ).catch(() => '')
  const configured = /^\s*\[mcp_servers\.(?:opensocial|"opensocial")\]\s*(?:#.*)?$/m.test(cfg)
  checks.push({
    check: 'codex_mcp',
    state: configured ? 'configured_session_unverified' : 'config_not_found',
    detail: 'Confira a ferramenta agents_connection em uma sessão nova do Codex.',
  })
  const local = new Client({ name: 'OpenSocial CLI Doctor', version: '1' })
  try {
    const connector = fileURLToPath(new URL('../../scripts/opensocial-mcp.mjs', import.meta.url))
    await local.connect(
      new StdioClientTransport({ command: process.execPath, args: [connector], stderr: 'ignore' }),
      { timeout: 8000 },
    )
    const tools = await local.listTools(undefined, { timeout: 5000 })
    checks.push({
      check: 'mcp_stdio',
      state: tools.tools.some((t) => t.name === 'publications_get') ? 'ready' : 'incompatible_api',
    })
  } catch {
    checks.push({ check: 'mcp_stdio', state: 'connector_unavailable' })
  } finally {
    await local.close().catch(() => {})
  }
  if (!info) return { ok: false, origin: base, checks }
  let credential: string | undefined
  try {
    credential = await readCredential(base)
    const client = new StudioClient(base, credential)
    const session = await client.call('agents_connection')
    checks.push({ check: 'credential', state: 'ready', detail: session })
    checks.push({
      check: 'publication_scope',
      state: session.scopes.includes('publish') ? 'ready' : 'publish_scope_required',
    })
    for (const [check, op, args] of [
      ['accounts', 'accounts_list', { verify: true }],
      ['delivery', 'delivery_health', {}],
    ] as const) {
      try {
        const detail = await client.call(op, args)
        checks.push({ check, state: check === 'delivery' ? detail.state : 'ready', detail })
      } catch (e) {
        checks.push({ check, state: errorResult(e).code, detail: errorResult(e) })
      }
    }
  } catch (e) {
    const error = errorResult(e)
    checks.push({ check: 'credential', state: error.code, detail: error })
    for (const check of ['accounts', 'delivery'])
      checks.push({ check, state: 'authorization_required' })
    checks.push({ check: 'mcp_http', state: 'authentication_unverified' })
    return {
      ok: false,
      origin: base,
      checks,
      consent: {
        command: ['opensocial', 'login', '--url', base, '--no-browser', '--json'],
      },
    }
  }
  const mcp = new Client({ name: 'OpenSocial CLI Doctor', version: info.version })
  try {
    await mcp.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', base), {
        requestInit: { headers: { authorization: 'Bearer ' + credential } },
      }),
      { timeout: 5000 },
    )
    const catalog = await mcp.listTools(undefined, { timeout: 5000 })
    const required = [
      'agents_connection',
      'accounts_list',
      'batches_plan',
      'publications_summary',
      'delivery_health',
    ]
    checks.push({
      check: 'mcp_http',
      state: required.every((name) => catalog.tools.some((tool) => tool.name === name))
        ? 'ready'
        : 'incompatible_api',
    })
  } catch {
    checks.push({ check: 'mcp_http', state: 'mcp_unavailable' })
  } finally {
    await mcp.close().catch(() => {})
  }
  const ok = checks
    .filter((item) => ['installation', 'credential', 'mcp_http'].includes(item.check))
    .every((item) => item.state === 'ready')
  return {
    ok: ok && checks.find((c) => c.check === 'delivery')?.state === 'ready',
    origin: base,
    checks,
  }
}

async function main() {
  if (['skills', 'agents'].includes(process.argv[2])) {
    const { agentCommand } = await import('./agents.ts')
    output(await agentCommand(process.argv.slice(2)))
    return
  }
  const {
    positionals: [command, action, value, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      url: { type: 'string' },
      'time-basis': { type: 'string' },
      account: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      project: { type: 'string' },
      status: { type: 'string' },
      limit: { type: 'string' },
      offset: { type: 'string' },
      cursor: { type: 'string' },
      timezone: { type: 'string' },
      after: { type: 'string' },
      windows: { type: 'string' },
      at: { type: 'string' },
      key: { type: 'string' },
      confirm: { type: 'boolean' },

      lang: { type: 'string', default: 'pt-BR' },
      scopes: { type: 'string' },
      'media-root': { type: 'string' },
      'no-browser': { type: 'boolean' },
      json: { type: 'boolean' },
      jsonl: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (!command || values.help) {
    process.stdout.write(manifestHelp)
    return
  }
  if (extra.length || (values.json && values.jsonl))
    throw new Fault('invalid_command', 'Confira os parâmetros do OpenSocial CLI.')
  if (command === 'docs') {
    const lang = language.parse(values.lang)
    if (
      !['list', 'read', 'search', 'path'].includes(action) ||
      (['read', 'search'].includes(action) && !value) ||
      (action === 'list' && value)
    )
      throw new Fault('invalid_command', 'Use docs list, search <texto>, read <id> ou path [id].')
    if (action === 'path' && value) await readManual(lang, value)
    const result =
      action === 'path'
        ? manualPath(lang, value)
        : action === 'read'
          ? await readManual(lang, value)
          : await findManual(lang, value)
    if (values.json) output(result)
    else
      process.stdout.write(
        (typeof result === 'string'
          ? result
          : Array.isArray(result)
            ? result.map((d) => d.id + '  ' + d.title).join('\n')
            : result.markdown) + '\n',
      )
    return
  }
  const base = studioOrigin(values.url)
  if (command === 'mcp' && !action) {
    process.env.OPENSOCIAL_URL = base
    if (values['media-root']) process.env.OPENSOCIAL_MEDIA_ROOT = values['media-root']
    await import('../connector/main.ts')
    return
  }
  if (command === 'login' && !action) {
    const requested = [
      ...new Set((values.scopes ?? studioScopes.join(' ')).split(/[ ,]+/).filter(Boolean)),
    ]
    if (
      !requested.includes('read') ||
      requested.some((scope) => !scopes.some((allowed) => allowed === scope))
    )
      throw new Fault('invalid_scope', 'Inclua read e use somente escopos do OpenSocial.')
    output(
      await login(
        new StudioClient(base),
        requested,
        Boolean(values['no-browser']),
        Boolean(values.json),
      ),
    )
    return
  }
  if (command === 'doctor' && !action) {
    const result = await doctor(base)
    output(result)
    if (!result.ok) process.exitCode = 1
    return
  }
  if (
    values['dry-run'] &&
    !(command === 'batch' && action === 'plan') &&
    !(command === 'publications' && action === 'post' && !values.confirm)
  )
    throw new Fault('invalid_command', 'Use batch plan para validar sem gravar.')
  const client = new StudioClient(base, await readCredential(base))
  if (command === 'publications' && action === 'post' && value) {
    const result = await postOne(client, value, Boolean(values.confirm), values.key, values.at)
    output(result)
    if (result.state === 'action_required') process.exitCode = 3
    return
  }
  if (command === 'schedule' && !value && values.account) {
    if (action === 'suggest') {
      const timezone = values.timezone ?? (await client.call('workspace_get')).timezone
      output(
        await client.call('publications_suggest_time', {
          accountId: values.account,
          timezone,
          after: values.after,
        }),
      )
      return
    }
    if (action === 'windows' && values.windows !== undefined) {
      output(
        await client.call(
          'accounts_set_publishing_windows',
          {
            accountId: values.account,
            windows: values.windows
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          },
          values.key ?? crypto.randomUUID(),
        ),
      )
      return
    }
  }
  if (command === 'analytics' && action === 'list' && !value) {
    output(
      await client.call('analytics_list', {
        accountId: values.account,
        projectId: values.project,
        from: values.from,
        to: values.to,
        limit: values.limit === undefined ? undefined : Number(values.limit),
        offset: values.offset === undefined ? undefined : Number(values.offset),
      }),
    )
    return
  }
  if (command === 'publications' && action === 'get' && value) {
    output(await client.call('publications_get', { id: value }))
    return
  }
  if (command === 'delivery' && action === 'health' && !value) {
    output(await client.call('delivery_health'))
    return
  }
  if (command === 'accounts' && action === 'posts' && !value) {
    output(
      await client.call('accounts_remote_posts', {
        accountId: values.account,
        from: values.from,
        to: values.to,
        cursor: values.cursor,
      }),
    )
    return
  }
  if (command === 'publications' && !value && ['list', 'summary'].includes(action)) {
    const filters = {
      accountId: values.account,
      projectId: values.project,
      timeBasis: values['time-basis'],
      status: values.status,
      from: values.from,
      to: values.to,
    }
    const summary = await client.call('publications_summary', filters)
    if (action === 'summary') output(summary)
    else
      output({
        items: await client.call('publications_list', {
          ...filters,
          limit: values.limit === undefined ? undefined : Number(values.limit),
          offset: values.offset === undefined ? undefined : Number(values.offset),
        }),
        summary,
      })
    return
  }
  if (command === 'accounts' && action === 'list' && !value) {
    output(await client.call('accounts_list', { verify: true }))
    return
  }
  if (command === 'batch' && value) {
    if (action === 'status') {
      output(await client.call('batches_status', { batchId: value }))
      return
    }
    if (action === 'plan' || action === 'apply') {
      const info = await client.json('/api/v1/info')
      if (info.features?.batches !== 1)
        throw new Fault('incompatible_api', 'Atualize o OpenSocial para trabalhar com lotes.')
      const { manifest, files } = await prepareManifest(
        value,
        values['media-root'] ?? process.env.OPENSOCIAL_MEDIA_ROOT,
        info.maxUploadBytes,
      )
      if (action === 'plan') {
        const result = await client.call('batches_plan', { manifest })
        output(result)
        if (!result.canApply) process.exitCode = 2
      } else {
        const result = await applyBatch(client, manifest, files, values.jsonl ? output : () => {})
        if (values.jsonl && !result.valid)
          for (const entry of result.entries) output({ type: 'destination', ...entry })
        output(
          values.jsonl
            ? {
                type: 'summary',
                batchId: result.batchId,
                valid: result.valid,
                incomplete: result.incomplete,
                ...('scheduled' in result
                  ? {
                      scheduled: result.scheduled,
                      pendingApproval: result.pendingApproval,
                      approvalUrl: result.approvalUrl,
                    }
                  : {}),
              }
            : result,
        )
        if (!result.valid) process.exitCode = 2
        else if (result.incomplete) process.exitCode = 3
      }
      return
    }
  }
  throw new Fault('invalid_command', 'Comando inválido. Consulte opensocial --help.')
}

try {
  await main()
} catch (e) {
  output({ type: 'error', ...errorResult(e) })
  process.exitCode =
    e instanceof ZodError ||
    (e instanceof Fault &&
      [
        'invalid_input',
        'invalid_command',
        'invalid_manifest',
        'invalid_media',
        'file_not_found',
        'too_large',
      ].includes(e.code))
      ? 2
      : 1
}
