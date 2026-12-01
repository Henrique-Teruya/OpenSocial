import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { database, type Database } from '../packages/database/index.ts'
import { initSecret, uid, hash } from '../packages/core/config.ts'
import { initStorage } from '../packages/storage/index.ts'
import { api } from '../apps/api/server.ts'
import { tick } from '../apps/worker/engine.ts'
import { collectAudience } from '../apps/worker/audience.ts'
import { queueMissingMetrics } from '../apps/worker/metrics.ts'
import { studioScopes } from '../packages/core/access.ts'
import { operations } from '../packages/core/operations.ts'
import { mcpServer } from '../packages/core/mcp.ts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
let db: Database,
  app: ReturnType<typeof api>,
  dir: string,
  cookie: string,
  w: string,
  project: string,
  media: string,
  acct: string
let credential: string, grantId: string, mp4: Buffer
const actorHeaders = () => ({ cookie, origin: 'http://localhost:3000' })
const post = async (
  op: string,
  args: any = {},
  headers: Record<string, string> = actorHeaders(),
  key = uid() as string,
) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/operations/' + op,
    headers: { ...headers, 'idempotency-key': key },
    payload: args,
  })
const ok = async (op: string, args: any = {}, headers?: Record<string, string>, key?: string) => {
  const r = await post(op, args, headers, key)
  assert.equal(r.statusCode, 200, r.body)
  return r.json()
}
before(async () => {
  dir = await mkdtemp(resolve(tmpdir(), 'opensocial-test-'))
  process.env.DATA_DIR = dir
  process.env.ENABLE_SIMULATED = 'true'
  process.env.PUBLIC_URL = 'http://localhost:3000'
  delete process.env.S3_ENDPOINT
  await initSecret()
  await initStorage()
  db = await database()
  app = api(db)
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: process.env.PUBLIC_URL },
    payload: {
      name: 'Editora',
      email: 'editora@example.test',
      password: 'uma-senha-de-teste-comprida',
    },
  })
  assert.equal(login.statusCode, 200, login.body)
  cookie = login.cookies.map((c) => c.name + '=' + c.value).join('; ')
  assert.ok(cookie)
  w = (await ok('workspace_get')).id
  project = (await ok('projects_list'))[0].id
  acct = (await ok('accounts_simulate', { name: 'Canal de ensaio' })).id
  const g = await ok('agents_create', {
    name: 'Codex de teste',
    accounts: [acct],
    scopes: ['read', 'media', 'publish', 'analytics'],
    days: 2,
  })
  credential = g.credential
  grantId = g.id
  const file = resolve(dir, 'video.mp4')
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=180x320:d=3',
    '-an',
    '-c:v',
    'libx264',
    '-t',
    '3',
    file,
  ])
  mp4 = await readFile(file)
  const start = await ok('media_begin', { name: 'lançamento.mp4', projectId: project })
  const url = new URL(start.uploadUrl)
  const upload = await app.inject({
    method: 'PUT',
    url: url.pathname + url.search,
    headers: { 'content-type': 'application/octet-stream' },
    payload: mp4,
  })
  assert.equal(upload.statusCode, 200, upload.body)
  media = start.id
})
after(async () => {
  if (app) await app.close()
  if (db) await db.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})
test('catálogo REST e MCP, leitura com cliente SDK e idempotência por ator', async () => {
  const headers = { authorization: 'Bearer ' + credential }
  const server = mcpServer((op, args, key) => ok(op, args, headers, key))
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'teste-codex', version: '1' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const tools = await client.listTools()
    assert.ok(tools.tools.every((t) => t.outputSchema?.properties?.result))
    assert.deepEqual(tools.tools.map((t) => t.name).sort(), Object.keys(operations).sort())
    const spec = (await app.inject('/api/v1/openapi.json')).json()
    assert.equal(Object.keys(spec.paths).length, tools.tools.length)
    const get = await client.callTool({ name: 'workspace_get', arguments: {} })
    assert.equal((get.structuredContent as any).result.id, w)
    const input = { name: 'Campanha' },
      first = await ok('projects_create', input, undefined, 'projeto-1')
    assert.deepEqual(await ok('projects_create', input, undefined, 'projeto-1'), first)
    assert.equal(
      (await post('projects_create', { name: 'Outro' }, undefined, 'projeto-1')).statusCode,
      409,
    )
    assert.equal((await post('projects_create', input, headers)).statusCode, 403)
  } finally {
    await client.close()
    await server.close()
  }
})
test('arquivo real, reprodução parcial, validação e confirmação independente por conta', async () => {
  const preview = await ok('media_preview', { id: media })
  assert.equal(preview.metadata.width, 180)
  const url = new URL(preview.url)
  const range = await app.inject({
    url: url.pathname + url.search,
    headers: { range: 'bytes=0-19' },
  })
  assert.equal(range.statusCode, 206)
  assert.equal(range.rawPayload.length, 20)
  assert.equal((await app.inject(url.pathname + '?sig=x&exp=0')).statusCode, 403)
  const second = (await ok('accounts_simulate', { name: 'Segunda conta' })).id
  const input = {
    mediaId: media,
    caption: 'Texto principal',
    hashtags: ['vídeo'],
    targets: [{ accountId: acct }, { accountId: second, caption: 'Outra legenda' }],
  }
  const p = await ok('publications_preview', input)
  assert.equal(p.targets[1].payload.caption, 'Outra legenda\n\n#vídeo')
  const draft = await ok('publications_draft', input)
  const [a, b] = draft.publications
  const headers = { authorization: 'Bearer ' + credential }
  assert.equal((await post('publications_get', { id: b.id }, headers)).statusCode, 403)
  const emptyCounts = { views: null, likes: null, comments: null }
  assert.equal(
    (await post('analytics_publication_counts', { publicationId: b.id }, headers)).statusCode,
    403,
  )
  assert.deepEqual(await ok('analytics_publication_counts', { publicationId: a.id }, headers), {
    ...emptyCounts,
    state: 'not_published',
  })
  const action = { id: a.id, version: 1, timezone: 'America/Sao_Paulo' }
  await ok('publications_schedule', action, headers, 'intenção-1')
  await ok('publications_schedule', action, headers, 'intenção-1')
  await ok('publications_schedule', {
    ...action,
    id: b.id,
    at: new Date(Date.now() + 3600000).toISOString(),
  })
  await ok('publications_cancel', { id: b.id, version: 2 })
  assert.equal(await tick(db), true)
  assert.equal((await ok('publications_get', { id: a.id })).status, 'processing')
  await db.query('UPDATE jobs SET due_at=now() WHERE publication_id=$1', [a.id])
  await tick(db)
  const final = await ok('publications_get', { id: a.id }, headers)
  assert.equal(final.status, 'confirmed')
  assert.equal(final.remote_id, 'sim-' + a.id)
  assert.deepEqual(await ok('analytics_publication_counts', { publicationId: a.id }, headers), {
    ...emptyCounts,
    state: 'unavailable',
  })
  assert.equal((await ok('publications_get', { id: b.id })).status, 'cancelled')
  assert.equal((await ok('analytics_list', { publicationId: a.id }))[0].availability, 'pending')
  await db.query("UPDATE jobs SET due_at=now() WHERE publication_id=$1 AND kind='1h'", [a.id])
  await tick(db)
  assert.equal((await ok('analytics_list', { publicationId: a.id }))[0].availability, 'unavailable')
  assert.ok((await ok('analytics_csv', { publicationId: a.id })).csv.includes('unavailable'))
})
test('revogação antes do horário interrompe o trabalho e separa workspaces', async () => {
  const a = (await ok('publications_draft', { mediaId: media, targets: [{ accountId: acct }] }))
    .publications[0]
  await ok(
    'publications_schedule',
    { id: a.id, version: 1, timezone: 'UTC' },
    { authorization: 'Bearer ' + credential },
  )
  await ok('agents_revoke', { id: grantId })
  await tick(db)
  assert.equal((await ok('publications_get', { id: a.id })).status, 'action_required')
  assert.equal(
    (await post('workspace_get', {}, { authorization: 'Bearer ' + credential })).statusCode,
    401,
  )
  const other = (await ok('workspace_create', { name: 'Outro workspace', timezone: 'UTC' })).id
  const r = await post(
    'media_preview',
    { id: media },
    { ...actorHeaders(), 'x-workspace-id': other },
  )
  assert.equal(r.statusCode, 404)
})
test('conexões usam as contas atuais e futuras e os limites do titular valem para trabalhos já agendados', async () => {
  const g = await ok('agents_create', { name: 'Integração sem configuração' })
  const api = { authorization: 'Bearer ' + g.credential }
  const restricted = await ok('agents_create', {
    name: 'Auditoria',
    scopes: ['read'],
    accounts: [acct],
    days: 1,
  })
  const ro = { authorization: 'Bearer ' + restricted.credential }
  const connection = () => ok('agents_connection', {}, api)
  const initial = await connection()
  assert.deepEqual(initial.scopes, studioScopes)
  assert.equal(initial.accounts, null)
  assert.equal(initial.expiresAt, null)
  const future = (await ok('accounts_simulate', { name: 'Conta posterior à conexão' })).id
  assert.ok((await ok('accounts_list', {}, api)).some((r: any) => r.id === future))
  const draft = await ok(
    'publications_draft',
    { mediaId: media, targets: [{ accountId: future }] },
    api,
  )
  const id = draft.publications[0].id
  await ok('publications_schedule', { id, version: 1, timezone: 'UTC' }, api)
  try {
    await ok('workspace_integration_limits', { scopes: ['read', 'publish'], accounts: [acct] })
    assert.deepEqual((await connection()).accounts, [acct])
    assert.deepEqual(
      (await ok('accounts_list', {}, api)).map((r: any) => r.id),
      [acct],
    )
    assert.equal((await post('publications_get', { id }, api)).statusCode, 403)
    assert.equal(
      (await post('workspace_integration_limits', { scopes: null, accounts: null }, api))
        .statusCode,
      403,
    )
    assert.equal(await tick(db), true)
    const held = await ok('publications_get', { id })
    assert.equal(held.status, 'action_required')
    assert.equal(held.remote_id, null)
    await ok('workspace_integration_limits', { scopes: [], accounts: [] })
    assert.equal((await post('accounts_list', {}, api)).statusCode, 403)
    assert.deepEqual((await connection()).scopes, [])
  } finally {
    await ok('workspace_integration_limits', { scopes: null, accounts: null })
  }
  assert.deepEqual((await connection()).scopes, studioScopes)
  const audit = await ok('agents_connection', {}, ro)
  assert.deepEqual(audit.accounts, [acct])
  assert.deepEqual(audit.scopes, ['read'])
  assert.ok(audit.expiresAt)
  await ok('agents_revoke', { id: g.id })
  assert.equal((await post('agents_connection', {}, api)).statusCode, 401)
})

test('consentimento OAuth com PKCE emite delegação de uso único e restrita', async () => {
  const redirect = 'http://127.0.0.1:9555/callback'
  const client = (
    await app.inject({
      method: 'POST',
      url: '/api/oauth/register',
      payload: { client_name: 'Teste OAuth', redirect_uris: [redirect] },
    })
  ).json()
  const verifier = 'a'.repeat(48),
    params = {
      client_id: client.client_id,
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'read',
      state: 'meu-estado',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }
  const { scope: _scope, ...defaultParams } = params
  const preview = await app.inject({
    method: 'POST',
    url: '/api/oauth/consent/preview',
    headers: actorHeaders(),
    payload: defaultParams,
  })
  assert.deepEqual(preview.json().scopes, studioScopes)
  assert.equal(preview.json().validForHours, null)
  const overreach = await app.inject({
    method: 'POST',
    url: '/api/oauth/consent',
    headers: actorHeaders(),
    payload: { params, approve: true, scopes: ['read', 'publish'] },
  })
  assert.equal(overreach.json().code, 'invalid_scope')
  const consent = await app.inject({
    method: 'POST',
    url: '/api/oauth/consent',
    headers: actorHeaders(),
    payload: { params, accounts: [acct], days: 1, approve: true },
  })
  assert.equal(consent.statusCode, 200, consent.body)
  const callback = new URL(consent.json().url)
  assert.equal(callback.searchParams.get('state'), 'meu-estado')
  const body = {
    code: callback.searchParams.get('code')!,
    grant_type: 'authorization_code',
    client_id: client.client_id,
    redirect_uri: redirect,
    code_verifier: verifier,
  }
  const exchange = (b: typeof body) =>
    app.inject({
      method: 'POST',
      url: '/api/oauth/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams(b).toString(),
    })
  assert.ok((await exchange({ ...body, code_verifier: 'b'.repeat(48) })).statusCode >= 400)
  const access = await exchange(body)
  assert.equal(access.statusCode, 200, access.body)
  assert.ok(access.json().expires_in > 0 && access.json().expires_in <= 86400)
  assert.ok((await exchange(body)).statusCode >= 400)
  assert.equal(
    (await ok('workspace_get', {}, { authorization: 'Bearer ' + access.json().access_token }))
      .accounts[0],
    acct,
  )
})

test('pedido de ampliação exige titular e pode ser acompanhado pelo agente', async () => {
  const g = await ok('agents_create', {
    name: 'Administrador delegado',
    scopes: ['admin', 'read'],
    accounts: [acct],
    days: 2,
  })
  const agent = { authorization: 'Bearer ' + g.credential }
  const ask = await ok(
    'agents_create',
    { name: 'Nova delegação', scopes: ['publish'], accounts: [acct], days: 1 },
    agent,
  )
  assert.equal(ask.status, 'action_required')
  assert.ok(!ask.credential)
  assert.equal(
    (await post('handoffs_resolve', { id: ask.id, approve: true }, agent)).statusCode,
    403,
  )
  assert.equal((await ok('handoffs_resolve', { id: ask.id, approve: true })).status, 'approved')
  assert.equal((await ok('handoffs_get', { id: ask.id }, agent)).status, 'approved')
})
test('entrada na equipe exige posse do convite e sessão da conta indicada', async () => {
  const signup = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: 'http://localhost:3000' },
    payload: {
      name: 'Equipe',
      email: 'equipe@example.test',
      password: 'uma-senha-de-teste-segura',
    },
  })
  assert.equal(signup.statusCode, 200)
  const other = {
    cookie: signup.cookies.map((c) => c.name + '=' + c.value).join('; '),
    origin: 'http://localhost:3000',
  }
  const invite = await ok('members_set', { email: 'equipe@example.test', role: 'viewer' })
  const token = new URL(invite.inviteUrl).searchParams.get('invite')
  assert.equal((await post('members_accept', { invitation: token })).statusCode, 404)
  await ok('members_accept', { invitation: token }, other)
  assert.equal((await ok('workspace_get', {}, { ...other, 'x-workspace-id': w })).role, 'viewer')
  assert.equal(
    (await post('projects_create', { name: 'Sem acesso' }, { ...other, 'x-workspace-id': w }))
      .statusCode,
    403,
  )
})

test('chat consulta dados com a identidade do usuário e devolve proposta sem publicar', async () => {
  const { linkProof } = await import('../packages/core/studio-link.ts')
  const { ticket } = await ok('studio_pair_start', { provider: 'codex' })
  const connected = await app.inject({
    method: 'POST',
    url: '/api/studio/link',
    payload: {
      ticket,
      proof: linkProof(ticket),
      models: [{ id: 'fixture', name: 'Modelo de teste' }],
    },
  })
  assert.equal(connected.statusCode, 200, connected.body)
  const headers = { authorization: 'Bearer ' + connected.json().credential }
  const args = {
    provider: 'codex',
    model: 'fixture',
    projectId: project,
    prompt: 'Agende este vídeo',
  }
  const run = await ok('chats_send', args, undefined, 'chat-unique')
  assert.equal((await ok('chats_send', args, undefined, 'chat-unique')).id, run.id)
  const poll = async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/studio/poll',
      headers,
      payload: { providers: ['codex'] },
    })
    assert.equal(r.statusCode, 200, r.body)
    return r.json().run
  }
  const first = await poll()
  assert.equal(first.id, run.id)
  assert.equal(await poll(), null)
  assert.equal((await post('projects_list', {}, headers)).statusCode, 403)
  const query = (lease: string, name: string, args: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/api/studio/' + run.id + '/query',
      headers: { ...headers, 'x-studio-lease': lease },
      payload: { name, args },
    })
  assert.equal((await query(first.lease, 'publications_schedule', {})).statusCode, 403)
  await ok('chats_cancel', { id: run.id })
  await ok('chats_retry', { id: run.id })
  const next = await poll()
  assert.equal((await query(first.lease, 'accounts_list', {})).statusCode, 404)
  const accounts = await query(next.lease, 'accounts_list', {})
  assert.equal(accounts.statusCode, 200, accounts.body)
  const before = await db.query('SELECT count(*) AS count FROM publications')
  const finish = await app.inject({
    method: 'POST',
    url: '/api/studio/' + run.id + '/finish',
    headers: { ...headers, 'x-studio-lease': next.lease },
    payload: {
      status: 'answered',
      reply: 'Confira a proposta.',
      proposals: [
        {
          mediaId: media,
          caption: 'Um vídeo pronto',
          hashtags: ['teste'],
          targets: [{ accountId: acct }],
          mode: 'best',
        },
      ],
    },
  })
  assert.equal(finish.statusCode, 200, finish.body)
  assert.equal((await ok('chats_get', { id: run.chatId })).runs[0].proposals[0].mediaId, media)
  assert.deepEqual(await db.query('SELECT count(*) AS count FROM publications'), before)
  assert.equal(
    (await app.inject({ method: 'PUT', url: '/api/studio/' + run.id + '/output', headers }))
      .statusCode,
    404,
  )
  const reviewed = {
    index: 0,
    accountId: acct,
    caption: 'Texto confirmado',
    hashtags: [],
    options: {},
    mode: 'now',
    timezone: 'America/Sao_Paulo',
  }
  assert.equal(
    (
      await post('chats_confirm', {
        id: run.id,
        posts: [{ ...reviewed, mode: 'schedule', at: '2000-01-01T12:00:00Z' }],
      })
    ).statusCode,
    400,
  )
  assert.deepEqual(await db.query('SELECT count(*) AS count FROM publications'), before)
  const approved = await ok('chats_confirm', { id: run.id, posts: [reviewed] })
  assert.equal(approved.publications.length, 1)
  const scheduled = await ok('publications_get', { id: approved.publications[0] })
  assert.equal(scheduled.status, 'scheduled')
  assert.deepEqual(
    (await ok('chats_confirm', { id: run.id, posts: [reviewed] })).publications,
    approved.publications,
  )
  assert.deepEqual(
    (await ok('chats_get', { id: run.chatId })).runs[0].confirmed_posts,
    approved.publications,
  )
  await ok('publications_cancel', { id: scheduled.id, version: scheduled.version })
  await ok('studio_disconnect', { provider: 'codex' })
})
test('ingestão identifica imagem, áudio e vídeo e preserva a publicação exclusiva de vídeo', async () => {
  for (const [ext, kind, format] of [
    ['png', 'image', 'image/png'],
    ['jpg', 'image', 'image/jpeg'],
    ['webp', 'image', 'image/webp'],
    ['wav', 'audio', 'audio/wav'],
    ['mp3', 'audio', 'audio/mpeg'],
    ['m4a', 'audio', 'audio/mp4'],
    ['mov', 'video', 'video/quicktime'],
  ]) {
    const path = resolve(dir, 'fonte.' + ext)
    if (ext === 'webp')
      await (
        await import('node:fs/promises')
      ).writeFile(
        path,
        Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'),
      )
    else
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        kind === 'audio' ? 'sine=duration=0.5' : 'color=red:size=100x100:duration=0.5',
        ...(kind === 'image' ? ['-frames:v', '1'] : []),
        path,
      ])
    const start = await ok('media_begin', { name: 'fonte.' + ext, projectId: project }),
      url = new URL(start.uploadUrl)
    const put = await app.inject({
      method: 'PUT',
      url: url.pathname + url.search,
      headers: { 'content-type': 'application/octet-stream' },
      payload: await readFile(path),
    })
    assert.equal(put.statusCode, 200, put.body)
    assert.equal(put.json().metadata.kind, kind)
    assert.equal(put.json().metadata.mime, format)
    const preview = await ok('media_preview', { id: start.id }),
      link = new URL(preview.url)
    const get = await app.inject(link.pathname + link.search)
    assert.equal(get.headers['content-type'], format)
    if (kind !== 'video')
      assert.equal(
        (await post('publications_draft', { mediaId: start.id, targets: [{ accountId: acct }] }))
          .statusCode,
        400,
      )
  }
})
test('ingestão informa vídeo vertical gravado com rotação nas dimensões exibidas', async () => {
  const stored = resolve(dir, 'deitado.mp4'),
    rotated = resolve(dir, 'vertical.mov')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=320x180:duration=0.5',
    stored,
  ])
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-display_rotation',
    '90',
    '-i',
    stored,
    '-c',
    'copy',
    rotated,
  ])
  const start = await ok('media_begin', { name: 'vertical.mov', projectId: project }),
    url = new URL(start.uploadUrl)
  const put = await app.inject({
    method: 'PUT',
    url: url.pathname + url.search,
    headers: { 'content-type': 'application/octet-stream' },
    payload: await readFile(rotated),
  })
  assert.equal(put.statusCode, 200, put.body)
  const { width, height, ratio } = put.json().metadata
  assert.deepEqual({ width, height, ratio }, { width: 180, height: 320, ratio: 180 / 320 })
})

test('contas usam as credenciais do workspace e os retornos OAuth configurados', async () => {
  const original = globalThis.fetch,
    saved = process.env.PUBLIC_URL,
    previousRelay = process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN
  const base = 'http://localhost:3000',
    relay = 'https://opensocial.example.test'
  process.env.PUBLIC_URL = base
  process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN = relay
  const headers = { cookie, origin: base }
  try {
    const tool = await ok(
      'agents_create',
      { name: 'Ferramenta conectada antes das redes' },
      headers,
    )
    const toolHeaders = { authorization: 'Bearer ' + tool.credential }
    const providers = ['youtube', 'instagram', 'tiktok'] as const
    for (const platform of providers) {
      await ok(
        'accounts_configure',
        { platform, clientId: 'id-' + platform, clientSecret: 'segredo-' + platform },
        headers,
      )
      const info = await ok('workspace_get', {}, headers)
      assert.equal(info.platforms.find((x: any) => x.platform === platform).configured, true)
      assert.equal(JSON.stringify(info).includes('segredo-'), false)
      const start = await ok('accounts_connect', { platform }, toolHeaders),
        consent = new URL(start.url)
      const callback =
        platform === 'youtube'
          ? base + '/api/social/youtube/callback'
          : relay + '/oauth/retorno/' + platform
      assert.equal(consent.searchParams.get('redirect_uri'), callback)
      assert.equal(
        consent.searchParams.get(platform === 'tiktok' ? 'client_key' : 'client_id'),
        'id-' + platform,
      )
      assert.equal(
        consent.hostname,
        {
          youtube: 'accounts.google.com',
          instagram: 'www.instagram.com',
          tiktok: 'www.tiktok.com',
        }[platform],
      )
      assert.equal(info.platforms.find((x: any) => x.platform === platform).ready, true)
      if (platform === 'youtube')
        assert.ok(consent.searchParams.get('prompt')?.split(' ').includes('select_account'))
      assert.ok(!start.url.includes('segredo-'))
      globalThis.fetch = async (input, init) => {
        const url = String(input)
        let body
        if (url.includes('oauth2.googleapis.com/token'))
          body = {
            scope: 'https://www.googleapis.com/auth/youtube.upload',
            access_token: 'local-google',
            refresh_token: 'local-refresh',
            expires_in: 3600,
          }
        else if (url.includes('/youtube/v3/channels'))
          body = {
            items: [
              {
                id: 'yt-local',
                snippet: {
                  title: '照屋',
                  customUrl: '@teruyadev',
                  thumbnails: { medium: { url: 'https://images.example.test/youtube.png' } },
                },
              },
            ],
          }
        else if (url.includes('api.instagram.com/oauth/access_token')) {
          assert.ok(init?.body instanceof FormData)
          assert.equal(init.body.get('redirect_uri'), callback)
          body = {
            data: [
              {
                access_token: 'local-instagram',
                permissions: 'instagram_business_basic,instagram_business_content_publish',
              },
            ],
          }
        } else if (url.includes('graph.instagram.com/access_token'))
          body = { access_token: 'ig-long', expires_in: 5_184_000 }
        else if (url.includes('graph.instagram.com/') && url.includes('/me?'))
          body = {
            user_id: 'ig-local',
            username: 'perfil_insta',
            profile_picture_url: 'https://images.example.test/instagram.png',
          }
        else if (url.includes('open.tiktokapis.com/v2/oauth/token')) {
          assert.ok(init?.body instanceof URLSearchParams)
          assert.equal(
            new Headers(init.headers).get('content-type'),
            'application/x-www-form-urlencoded',
          )
          const refresh = init.body.get('grant_type') === 'refresh_token'
          if (refresh) assert.equal(init.body.get('refresh_token'), 'local-tiktok-refresh')
          else assert.equal(init.body.get('redirect_uri'), callback)
          body = {
            open_id: 'tt-local',
            scope: 'user.info.basic',
            access_token: 'local-tiktok',
            refresh_token: 'local-tiktok-refresh',
            expires_in: refresh ? 3600 : 0,
          }
        } else if (url.includes('open.tiktokapis.com/v2/user/info/'))
          body = {
            data: {
              user: {
                open_id: 'tt-local',
                display_name: 'Perfil TikTok',
                avatar_url_100: 'https://images.example.test/tiktok.png',
              },
            },
          }
        else throw Error('Chamada inesperada')
        return Response.json(body)
      }
      const path =
        '/api/social/' +
        platform +
        '/callback?code=ensaio&state=' +
        consent.searchParams.get('state')
      const response = await app.inject({ url: path, headers })
      assert.equal(response.statusCode, 302, response.body)
      assert.equal(
        (await ok('accounts_connection_status', { id: start.id }, headers)).status,
        'completed',
      )
      const account = (await ok('accounts_list', {}, toolHeaders)).find(
        (r: any) => r.platform === platform,
      )
      assert.equal(account.capabilities.connected, true)
      assert.equal(account.capabilities.publish, platform !== 'tiktok')
      if (platform === 'youtube') {
        assert.equal(account.name, '照屋')
        assert.equal(account.handle, '@teruyadev')
        await db.query('UPDATE social_accounts SET handle=null WHERE id=$1', [account.id])
      }
      const verified = (await ok('accounts_list', { verify: true }, headers)).find(
        (r: any) => r.id === account.id,
      )
      assert.equal(verified.diagnosis.schedule, platform !== 'tiktok')
      if (platform === 'youtube') assert.equal(verified.handle, '@teruyadev')
      if (platform === 'tiktok')
        assert.equal(verified.diagnosis.blocked.code, 'tiktok_posting_disabled')
      const avatar = '/api/social/accounts/' + account.id + '/avatar'
      assert.equal((await app.inject(avatar)).statusCode, 401)
      const photo = await app.inject({ url: avatar, headers })
      assert.equal(photo.statusCode, 200, photo.body)
      assert.deepEqual(photo.json(), { url: 'https://images.example.test/' + platform + '.png' })
      assert.equal(photo.headers['cache-control'], 'no-store')
      assert.match(String(response.headers.location), /connection=connected$/)
      const denied = await ok('accounts_connect', { platform }, headers)
      const cancel = new URL('/api/social/' + platform + '/callback', base)
      cancel.searchParams.set('state', new URL(denied.url).searchParams.get('state')!)
      cancel.searchParams.set('error', 'access_denied')
      const cancelled = await app.inject({ url: cancel.pathname + cancel.search, headers })
      assert.match(String(cancelled.headers.location), /connection=cancelled$/)
      assert.equal(
        (await ok('accounts_connection_status', { id: denied.id }, headers)).status,
        'cancelled',
      )
      const replay = await app.inject({
        url: cancel.pathname + cancel.search,
        headers: { ...headers, accept: 'text/html' },
      })
      assert.match(String(replay.headers.location), /connection=not_found$/)
      assert.equal((await app.inject({ url: path, headers })).statusCode, 404)
    }
  } finally {
    globalThis.fetch = original
    process.env.PUBLIC_URL = saved
    if (previousRelay === undefined) delete process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN
    else process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN = previousRelay
  }
})

test('Login Unificado importa os perfis compartilhados e restringe a reconexão ao perfil original', async () => {
  const relay = 'https://opensocial.example.test'
  const previousRelay = process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN
  const originalFetch = globalThis.fetch
  let readReel = true
  process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN = relay
  const callback = relay + '/oauth/retorno/instagram'
  const pages = [
    {
      data: [{ id: '100', username: 'unified_primeiro' }],
      paging: { next: 'https://example.test/ignored', cursors: { after: 'p2' } },
    },
    { data: [{ id: '200', username: 'unified_segundo' }] },
  ]
  try {
    await ok('accounts_configure', {
      platform: 'instagram',
      clientId: '123',
      clientSecret: 'meta-test-only',
      configId: '456',
    })
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      assert.equal(url.hostname, 'graph.facebook.com')
      const auth = new Headers(init?.headers).get('authorization')
      if (url.pathname.endsWith('/oauth/access_token')) {
        assert.equal(url.searchParams.get('redirect_uri'), callback)
        assert.equal(url.searchParams.get('client_secret'), 'meta-test-only')
        return Response.json({ access_token: 'unified-access-token' })
      }
      if (url.pathname.endsWith('/debug_token')) {
        assert.equal(auth, 'Bearer 123|meta-test-only')
        return Response.json({
          data: {
            app_id: '123',
            is_valid: true,
            expires_at: 0,
            scopes: ['instagram_basic', 'instagram_content_publish'],
          },
        })
      }
      assert.equal(auth, 'Bearer unified-access-token')
      if (url.pathname.endsWith('/me')) return Response.json({ client_business_id: '789' })
      if (url.pathname.endsWith('/assigned_instagram_accounts'))
        return Response.json(pages[url.searchParams.has('after') ? 1 : 0])
      if (url.pathname.endsWith('/100') && url.searchParams.get('fields') === 'id,followers_count')
        return Response.json({ id: '100', followers_count: 250 })
      if (url.pathname.endsWith('/100'))
        return Response.json({
          id: '100',
          profile_picture_url: 'https://images.example.test/ig-unified.png',
        })
      if (url.pathname.endsWith('/reel-100')) {
        assert.equal(url.searchParams.get('fields'), 'id,like_count,comments_count')
        if (!readReel) return Response.json({ error: { code: 2 } }, { status: 503 })
        return Response.json({ id: 'reel-100', like_count: 27, comments_count: 0 })
      }
      throw Error('Chamada da Meta inesperada')
    }
    async function connect(accountId?: string) {
      const start = await ok('accounts_connect', { platform: 'instagram', accountId })
      const consent = new URL(start.url)
      assert.equal(consent.hostname, 'www.facebook.com')
      assert.equal(consent.searchParams.get('config_id'), '456')
      assert.equal(consent.searchParams.get('redirect_uri'), callback)
      assert.equal(consent.searchParams.has('scope'), false)
      return app.inject({
        url:
          '/api/social/instagram/callback?code=teste-meta&state=' +
          consent.searchParams.get('state'),
        headers: { ...actorHeaders(), accept: 'text/html' },
      })
    }
    assert.match(String((await connect()).headers.location), /connection=connected$/)
    const accounts = (await ok('accounts_list')).filter((a: any) => a.name.startsWith('unified_'))
    assert.deepEqual(
      accounts.map((a: any) => a.name),
      ['unified_primeiro', 'unified_segundo'],
    )
    assert.ok(accounts.every((a: any) => a.capabilities.publish && !a.capabilities.analytics))
    const photo = await app.inject({
      url: '/api/social/accounts/' + accounts[0].id + '/avatar',
      headers: actorHeaders(),
    })
    assert.deepEqual(photo.json(), { url: 'https://images.example.test/ig-unified.png' })

    const draft = await ok('publications_draft', {
      mediaId: media,
      targets: [{ accountId: accounts[0].id }],
    })
    const publicationId = draft.publications[0].id
    await db.query(
      "UPDATE publications SET status='confirmed',remote_id='reel-100',confirmed_at=now() WHERE id=$1",
      [publicationId],
    )
    assert.deepEqual(await ok('analytics_publication_counts', { publicationId }), {
      views: null,
      likes: 27,
      comments: 0,
      state: 'available',
    })

    await ok('accounts_disconnect', { id: accounts[1].id })
    await collectAudience(db)
    await collectAudience(db)
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
    const result = await ok('analytics_overview', {
      platform: 'instagram',
      accountId: accounts[0].id,
      from: today,
      to: today,
      timezone: 'America/Sao_Paulo',
    })
    assert.deepEqual(result.accounts[0].points, [
      { day: today, views: null, likes: null, comments: null, followers: 250 },
    ])
    await queueMissingMetrics(db)
    await queueMissingMetrics(db)
    assert.equal(
      (
        await db.query("SELECT id FROM jobs WHERE publication_id=$1 AND kind='baseline'", [
          publicationId,
        ])
      ).length,
      1,
    )
    await tick(db)
    readReel = false
    const saved = await ok('analytics_publication_counts', { publicationId })
    assert.equal(saved.likes, 27)
    assert.equal(saved.comments, 0)
    assert.ok(saved.savedAt)
    const overview = await ok('analytics_overview', {
      platform: 'instagram',
      accountId: accounts[0].id,
      from: today,
      to: today,
      timezone: 'America/Sao_Paulo',
    })
    assert.equal(overview.overview[0].likes, 27)
    await db.query(
      "INSERT INTO metrics VALUES('instagram','views',1,'count') ON CONFLICT DO NOTHING",
    )
    for (const [slot, value, observedAt] of [
      ['1h', 20, '2026-02-01T18:00:00Z'],
      ['24h', 45, '2026-02-02T02:59:59Z'],
      ['7d', 70, '2026-02-02T03:00:00Z'],
      ['30d', 100, '2026-02-03T03:00:00Z'],
    ])
      await db.query(
        "INSERT INTO snapshots(id,publication_id,slot,platform,metric,value,availability,period,observed_at) VALUES($1,$2,$3,'instagram','views',$4,'available','lifetime',$5)",
        [uid(), publicationId, slot, value, observedAt],
      )
    const historical = await ok('analytics_overview', {
      accountId: accounts[0].id,
      from: '2026-02-01',
      to: '2026-02-02',
      timezone: 'America/Sao_Paulo',
    })
    assert.deepEqual(historical.overview, [
      { day: '2026-02-01', views: 45, likes: null, comments: null },
      { day: '2026-02-02', views: 70, likes: null, comments: null },
    ])
    assert.deepEqual(historical.ranking, [{ platform: 'instagram', views: 70 }])
    assert.equal(historical.accounts[0].points[1].followers, null)
    assert.match(String((await connect(accounts[0].id)).headers.location), /connection=connected$/)
    assert.equal(
      (await ok('accounts_list')).find((a: any) => a.id === accounts[1].id).status,
      'disconnected',
    )
  } finally {
    globalThis.fetch = originalFetch
    if (previousRelay === undefined) delete process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN
    else process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN = previousRelay
  }
})

test('pareamento de IA limita os modelos ao provedor autorizado e desconectar revoga a ponte', async () => {
  const { linkProof } = await import('../packages/core/studio-link.ts')
  let first = ''
  for (const provider of ['codex']) {
    const { ticket } = await ok('studio_pair_start', { provider })
    const payload = {
      ticket,
      proof: linkProof(ticket),
      models: [{ id: provider + '-test', name: 'Modelo ' + provider }],
    }
    const pair = () => app.inject({ method: 'POST', url: '/api/studio/link', payload })
    const r = await pair()
    assert.equal(r.statusCode, 200, r.body)
    assert.equal((await pair()).statusCode, 404)
    if (provider === 'codex') first = r.json().credential
  }
  assert.equal((await ok('studio_connections')).length, 1)
  assert.equal(
    (await post('chats_send', { provider: 'codex', model: 'claude-test', prompt: 'revisar' }))
      .statusCode,
    409,
  )
  const sent = await ok('chats_send', { provider: 'codex', model: 'codex-test', prompt: 'revisar' })
  assert.equal((await ok('chats_get', { id: sent.chatId })).runs[0].model, 'codex-test')
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/studio/poll',
        headers: { authorization: 'Bearer ' + first },
        payload: { providers: ['claude'] },
      })
    ).statusCode,
    403,
  )
  await ok('studio_disconnect', { provider: 'codex' })
  assert.deepEqual(
    (await ok('studio_connections')).map((x: any) => x.provider),
    [],
  )
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/studio/poll',
        headers: { authorization: 'Bearer ' + first },
        payload: { providers: ['codex'] },
      })
    ).statusCode,
    401,
  )
})
