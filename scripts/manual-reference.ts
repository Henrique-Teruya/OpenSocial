import { readFile, readdir, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { operations } from '../packages/core/operations.ts'
import { results } from '../packages/core/results.ts'
import { supervised } from '../packages/core/ops/approvals.ts'
import { manualPath, language } from '../packages/core/manual.ts'

const en: Record<string, string> = {
  handoffs_list: 'List requests awaiting an owner decision.',
  handoffs_get: 'Read a delegated request and its outcome.',
  handoffs_resolve: 'Approve or decline an individual delegated request.',
  workspace_integration_limits: 'Set optional workspace-wide limits for connected tools.',
  workspace_get: 'Inspect the active workspace, role, time zone and network configuration.',
  workspace_list: 'List available workspaces.',
  workspace_create: 'Create a workspace with its display time zone.',
  workspace_update: 'Update the workspace name and time zone.',
  profile_get: 'Read the signed-in profile.',
  profile_update: 'Change the profile display name.',
  members_list: 'List workspace members and roles.',
  members_set: 'Invite a member or change their role.',
  members_accept: 'Accept an invitation with its intended email account.',
  members_remove: 'Remove a member from the workspace.',
  projects_list: 'List projects for selecting a media destination.',
  projects_create: 'Create a project in the active workspace.',
  projects_update: 'Rename a project.',
  agents_list: 'Inspect delegated grants, allowed accounts and expiry.',
  agents_create: 'Create an integration key with the studio defaults or optional restrictions.',
  agents_revoke: 'Revoke a delegated credential.',
  agents_connection: 'Inspect the current connection, installation version, scopes and expiry.',
  accounts_list: 'List connected accounts, public handles and publishing capabilities.',
  accounts_simulate: 'Create a simulation destination in a test-enabled installation.',
  accounts_connect: 'Start provider authorization and return the sign-in URL.',
  accounts_connection_finish:
    'Complete the selected provider authorization and connect its account.',
  accounts_connection_status: 'Check completion of an authorization flow.',
  accounts_disconnect:
    'Disconnect a social account and clear its stored authorization and metrics.',
  accounts_configure: 'Configure a workspace OAuth application for a social network.',
  media_begin: 'Reserve a media ID and obtain a temporary binary upload URL.',
  media_list: 'List ready media by project.',
  media_preview: 'Retrieve metadata and a temporary playback URL.',
  media_update: 'Rename a media asset or move it to a project.',
  media_delete: 'Remove an eligible media asset from the library.',
  studio_status: 'Inspect studio bridge availability.',
  studio_connections: 'List paired AI providers, available models and online status.',
  studio_pair_start: 'Begin pairing a local AI provider with the studio.',
  studio_disconnect: 'Disconnect a paired AI provider.',
  chats_list: 'List recent conversations.',
  chats_get: 'Read the conversation and its publication proposals.',
  chats_confirm: 'Confirm the reviewed publication proposals in this chat message.',
  chats_send: 'Send a message to the connected assistant.',
  chats_cancel: 'Cancel a queued or running message.',
  chats_retry: 'Resume an eligible message.',
  accounts_set_publishing_windows: 'Save preferred daily publishing times for the account.',
  publications_suggest_time:
    'Find the next free suggested time and report its source and sample size.',
  publications_preview: 'Validate captions, media and settings for each destination.',
  publications_draft: 'Create draft publications for the selected accounts.',
  publications_edit: 'Edit a versioned draft.',
  publications_summary: 'Count all accessible publications in the period, grouped by outcome.',
  accounts_remote_posts: 'Read one official page of posts for an authorized account and period.',
  delivery_health: 'Inspect worker activity, overdue deliveries and alerts.',
  publications_review:
    'Record an owner decision to link a verified remote post or resume delivery.',
  publications_list: 'List and filter publication records.',
  publications_get: 'Read one publication and its attempt history.',
  publications_schedule:
    'Schedule or reschedule a destination, or publish now when explicitly intended.',
  publications_cancel: 'Cancel an eligible queued destination.',
  publications_reconcile: 'Check a previous attempt against its recoverable remote reference.',
  batches_plan: 'Validate a campaign or inspect its existing ledger.',
  batches_register: 'Register a valid immutable manifest and reserve stable identities.',
  batches_upload: 'Obtain an upload reservation or reuse a ready video.',
  batches_apply: 'Schedule one destination or refer it to the owner.',
  batches_status: 'Read the persistent outcome per video and account.',
  batches_pending: 'List batches awaiting owner review.',
  batches_approve: 'Approve or decline the reviewed destinations as owner.',
  analytics_list: 'Read measurements and their availability for the selected publications.',
  analytics_overview:
    'Read daily publication trends, audience by account and views by social network.',
  analytics_publication_counts:
    'Read current views, likes and comment totals for a published post.',
  analytics_csv: 'Export the selected measurements as CSV.',
  audit_list: 'Read recent audited workspace activity.',
  docs_search: 'Search articles and operation references in this installation.',
  docs_read: 'Read one versioned article as Markdown.',
}
const key = '99ae140f-7526-4e8a-89c2-c6d0d103010d'
const manifest = {
  version: 1,
  batchId: key,
  projectId: 'PROJECT_ID',
  timezone: 'America/Sao_Paulo',
  items: [
    {
      itemId: 'video-01',
      source: { mediaId: 'MEDIA_ID' },
      targets: [{ account: { accountId: 'ACCOUNT_ID' }, at: '2030-07-01T18:00:00-03:00' }],
    },
  ],
}
const examples: Record<string, unknown> = {
  id: 'RECORD_ID',
  name: 'Atlas',
  timezone: 'America/Sao_Paulo',
  userId: 'USER_ID',
  role: 'viewer',
  email: 'editor@example.test',
  invitation: 'REPLACE_WITH_THE_INVITATION_FROM_THE_OWNER',
  scopes: ['read'],
  accounts: ['ACCOUNT_ID'],
  days: 1,
  platform: 'youtube',
  clientId: 'CLIENT_ID',
  clientSecret: 'CLIENT_SECRET',
  projectId: 'PROJECT_ID',
  provider: 'codex',
  prompt: 'Which posts reached the most people this week?',
  mediaId: 'MEDIA_ID',
  targets: [{ accountId: 'ACCOUNT_ID' }],
  caption: 'Atlas',
  version: 1,
  batchId: key,
  itemId: 'video-01',
  accountId: 'ACCOUNT_ID',
  windows: ['12:00', '18:00'],
  publicationId: 'PUBLICATION_ID',
  posts: [
    {
      index: 0,
      accountId: 'ACCOUNT_ID',
      caption: 'Atlas',
      hashtags: [],
      options: { title: 'Atlas', visibility: 'private', madeForKids: false },
      mode: 'schedule',
      at: '2030-07-01T18:00:00-03:00',
      timezone: 'America/Sao_Paulo',
    },
  ],
  approve: false,
  manifest,
}
const check = process.argv.includes('--check')
const block = (v: unknown) => '~~~json\n' + JSON.stringify(v, null, 2) + '\n~~~'
for (const lang of language.options) {
  const english = lang === 'en'
  const expected = new Set<string>()
  for (const [name, op] of Object.entries(operations)) {
    if (!en[name]) throw Error('Missing English reference: ' + name)
    const input = z.toJSONSchema(op.schema, { io: 'input', unrepresentable: 'any' })
    const output = z.toJSONSchema(results[name], { unrepresentable: 'any' })
    const args = Object.fromEntries((input.required ?? []).map((k) => [k, examples[k]]))
    if (name === 'workspace_integration_limits')
      Object.assign(args, { scopes: ['read'], accounts: null })
    if (name === 'accounts_remote_posts')
      Object.assign(args, { from: '2030-07-01T00:00:00Z', to: '2030-07-02T00:00:00Z' })
    if (name === 'analytics_overview') Object.assign(args, { from: '2030-07-01', to: '2030-07-30' })
    if (name === 'publications_review')
      Object.assign(args, { confirm: true, decision: 'retry_absent' })
    if (name === 'publications_schedule') args.at = '2030-07-01T18:00:00-03:00'
    if (name === 'batches_approve') args.targets = [{ itemId: 'video-01', accountId: 'ACCOUNT_ID' }]
    if (name === 'docs_read') args.id = 'agents'
    if (name === 'docs_search') args.query = english ? 'schedule' : 'agendar'
    if (name.startsWith('docs_')) args.lang = lang
    if (name === 'accounts_list') args.verify = true
    op.schema.parse(args)
    const id = 'op-' + name
    expected.add(id + '.md')
    const text =
      [
        '# ' + name,
        english ? en[name] : op.description,
        'REST · ' +
          String.fromCharCode(96) +
          'POST /api/v1/operations/' +
          name +
          String.fromCharCode(96) +
          ' · MCP · ' +
          String.fromCharCode(96) +
          name +
          String.fromCharCode(96),
        (english ? 'Required scope' : 'Permissão necessária') +
          ' · ' +
          String.fromCharCode(96) +
          op.scope +
          String.fromCharCode(96) +
          '. ' +
          (op.write
            ? english
              ? 'Send Idempotency-Key in REST or requestKey in MCP. Replace example IDs and times before running.'
              : 'Envie Idempotency-Key no REST ou requestKey no MCP. Substitua IDs e datas do exemplo antes de executar.'
            : english
              ? 'This operation reads data.'
              : 'Esta operação consulta dados.'),
        supervised.has(name)
          ? english
            ? 'A delegated call creates a handoff for owner review. Follow its ID to check the outcome.'
            : 'Uma chamada delegada cria um pedido de revisão do titular. Acompanhe o resultado pelo ID do pedido.'
          : '',
        english ? '## Example request body' : '## Exemplo de entrada',
        block(args),
        english
          ? 'REST returns the output below directly. In MCP read structuredContent.result. Check the current installation at /api/v1/openapi.json.'
          : 'O REST retorna a saída abaixo diretamente. No MCP leia structuredContent.result. Consulte o contrato atual em /api/v1/openapi.json.',
        english
          ? 'For 401 check credential validity. For 403 inspect the role, scopes and selected accounts. For 409 reread the record before retrying.'
          : 'Em 401 confira a validade da credencial. Em 403 confira papel, escopos e contas. Em 409 releia o registro antes de tentar novamente.',
        '## JSON Schema · ' + (english ? 'Input' : 'Entrada'),
        block(input),
        '## JSON Schema · ' + (english ? 'Output' : 'Saída'),
        block(output),
      ]
        .filter(Boolean)
        .join('\n\n') + '\n'
    if (check) {
      if ((await readFile(manualPath(lang, id), 'utf8')) !== text)
        throw Error('Stale reference: ' + name)
    } else await writeFile(manualPath(lang, id), text)
  }
  for (const file of await readdir(manualPath(lang)))
    if (file.startsWith('op-') && !expected.has(file)) throw Error('Obsolete reference: ' + file)
}
