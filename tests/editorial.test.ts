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
  const consent = await app.inject({
    method: 'POST',
    url: '/api/oauth/consent',
    headers: actorHeaders(),
    payload: { params, accounts: [acct], approve: true },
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

test('chat guarda Markdown e versões, cancela a execução antiga e isola a credencial da ponte', async () => {
  const { writeFile, mkdir } = await import('node:fs/promises')
  const folder = resolve(dir, 'tools')
  await mkdir(folder)
  const doc = resolve(folder, 'meu-estilo.md')
  await writeFile(doc, '# Meu estilo\n\nUse letras azuis.')
  process.env.OPENSOCIAL_TOOLS_DIR = folder
  try {
    const bridge = (
      await ok('agents_create', { name: 'Ponte', accounts: [], scopes: ['render'], days: 2 })
    ).credential
    const headers = { authorization: 'Bearer ' + bridge }
    const run = await ok(
      'chats_send',
      {
        projectId: project,
        prompt: 'Edite o arquivo',
        provider: 'codex',
        mediaIds: [media],
        toolIds: ['meu-estilo'],
      },
      undefined,
      'chat-unique',
    )
    const repeated = await ok(
      'chats_send',
      {
        projectId: project,
        prompt: 'Edite o arquivo',
        provider: 'codex',
        mediaIds: [media],
        toolIds: ['meu-estilo'],
      },
      undefined,
      'chat-unique',
    )
    assert.equal(run.id, repeated.id)
    await writeFile(doc, '# Meu estilo\n\nAgora em vermelho.')
    assert.match((await ok('edit_tools_list'))[0].body, /vermelho/)
    assert.equal((await post('chats_list', {}, headers)).statusCode, 403)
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
    assert.match(first.history[0].tools[0].body, /azuis/)
    assert.equal(await poll(), null)
    assert.equal((await ok('studio_status'))[0].provider, 'codex')
    await ok('chats_cancel', { id: run.id })
    await ok('chats_retry', { id: run.id })
    const next = await poll()
    const request = (lease: string, mediaId: string) =>
      app.inject({
        method: 'GET',
        url: '/api/studio/' + run.id + '/input/' + mediaId,
        headers: { ...headers, 'x-studio-lease': lease },
      })
    assert.equal((await request(first.lease, media)).statusCode, 404)
    assert.equal((await request(next.lease, uid())).statusCode, 404)
    assert.equal((await request(next.lease, media)).statusCode, 200)
    const assigned = { ...headers, 'x-studio-lease': next.lease }
    const upload = await app.inject({
      method: 'PUT',
      url: '/api/studio/' + run.id + '/output?name=versao.mp4',
      headers: { ...assigned, 'content-type': 'application/octet-stream' },
      payload: mp4,
    })
    assert.equal(upload.statusCode, 200, upload.body)
    const out = upload.json().id
    assert.equal((await post('media_preview', { id: out })).statusCode, 404)
    const finish = await app.inject({
      method: 'POST',
      url: '/api/studio/' + run.id + '/finish',
      headers: assigned,
      payload: { status: 'completed', reply: 'Edição pronta.', outputs: [out] },
    })
    assert.equal(finish.statusCode, 200, finish.body)
    const chat = await ok('chats_get', { id: run.chatId })
    assert.equal(chat.runs[0].assets.length, 2)
    assert.equal((await post('media_delete', { id: out })).statusCode, 409)
    await ok('chats_send', { chatId: run.chatId, provider: 'codex', prompt: 'Diminua as letras.' })
    const revision = await poll()
    assert.equal(revision.history[0].assets.find((m: any) => m.direction === 'output').id, out)
    await db.query("UPDATE edit_runs SET lease_until=now()-interval '1 second' WHERE id=$1", [
      revision.id,
    ])
    assert.equal((await ok('chats_get', { id: run.chatId })).runs[1].status, 'interrupted')
    await ok('chats_retry', { id: revision.id })
  } finally {
    delete process.env.OPENSOCIAL_TOOLS_DIR
  }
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

test('um botão por rede usa as credenciais do workspace e o callback oficial', async () => {
  const original = globalThis.fetch,
    saved = process.env.PUBLIC_URL
  const base = 'https://localhost:3000'
  process.env.PUBLIC_URL = base
  const headers = { cookie, origin: base }
  try {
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
      const start = await ok('accounts_connect', { platform }, headers),
        consent = new URL(start.url)
      assert.equal(
        consent.searchParams.get('redirect_uri'),
        base + '/api/social/' + platform + '/callback',
      )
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
          body = { items: [{ id: 'yt-local', snippet: { title: 'Canal OAuth' } }] }
        else if (url.includes('api.instagram.com/oauth/access_token')) {
          assert.ok(init?.body instanceof FormData)
          body = {
            data: [
              {
                access_token: 'local-instagram',
                permissions: 'instagram_business_basic,instagram_business_content_publish',
              },
            ],
          }
        } else if (url.includes('graph.instagram.com/access_token'))
          body = { access_token: 'ig-long', expires_in: 3600 }
        else if (url.includes('graph.instagram.com/') && url.includes('/me?'))
          body = { user_id: 'ig-local', username: 'perfil_insta' }
        else if (url.includes('open.tiktokapis.com/v2/oauth/token'))
          body = {
            open_id: 'tt-local',
            scope: 'user.info.basic',
            access_token: 'local-tiktok',
            expires_in: 3600,
          }
        else if (url.includes('open.tiktokapis.com/v2/user/info/'))
          body = { data: { user: { open_id: 'tt-local', display_name: 'Perfil TikTok' } } }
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
      const account = (await ok('accounts_list', {}, headers)).find(
        (r: any) => r.platform === platform,
      )
      assert.equal(account.capabilities.connected, true)
      assert.equal(account.capabilities.publish, platform !== 'tiktok')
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
  }
})

test('pareamento de IA limita os modelos ao provedor autorizado e desconectar revoga a ponte', async () => {
  const { linkProof } = await import('../packages/core/studio-link.ts')
  let first = ''
  for (const provider of ['codex', 'claude']) {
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
  assert.equal((await ok('studio_connections')).length, 2)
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
    ['claude'],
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
