import assert from 'node:assert/strict'
import { chromium, expect, type Locator } from '@playwright/test'
import { copyFile, mkdtemp, rm, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { localInstant } from '../apps/web/app/client'

const dir = await mkdtemp(resolve(tmpdir(), 'opensocial-browser-')),
  base = process.env.OPENSOCIAL_SMOKE_URL || 'http://127.0.0.1:43991'
const root = process.cwd(),
  env = {
    ...process.env,
    DATA_DIR: dir,
    APP_SECRET: randomBytes(32).toString('hex'),
    ENABLE_SIMULATED: 'true',
    PUBLIC_URL: base,
    API_PORT: '4100',
    PORT: '43991',
    INTERNAL_API_URL: 'http://127.0.0.1:4100',
    DATABASE_URL: '',
    S3_ENDPOINT: '',
    REDIS_URL: '',
    YOUTUBE_CLIENT_ID: 'cliente-da-instalacao',
    YOUTUBE_CLIENT_SECRET: 'segredo-ficticio',
    INSTAGRAM_CLIENT_ID: '',
    TIKTOK_CLIENT_ID: '',
    INLINE_WORKER: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
  }
const pairKey = process.env.OPENSOCIAL_SMOKE_URL
  ? process.env.OPENSOCIAL_SMOKE_PAIR_KEY
  : env.APP_SECRET
const installedCli = process.env.OPENSOCIAL_TEST_CLI
const api = process.env.OPENSOCIAL_SMOKE_URL
  ? undefined
  : spawn(process.execPath, ['--import', 'tsx', 'apps/api/main.ts'], {
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
    })
const web = process.env.OPENSOCIAL_SMOKE_URL
  ? undefined
  : spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', 'apps/web', '-p', '43991', '-H', '127.0.0.1'],
      { env, stdio: ['ignore', 'inherit', 'inherit'] },
    )
let browser
const agent = new Client({ name: 'codex-local-smoke', version: '1' }),
  remote = new Client({ name: 'http-smoke', version: '1' })
try {
  let ready = false
  for (let i = 0; i < 90; i++) {
    for (const server of [api, web]) {
      if (server && (server.exitCode !== null || server.signalCode))
        throw Error('Um dos serviços de teste encerrou antes de ficar disponível.')
    }
    try {
      ready =
        (!api || (await fetch('http://127.0.0.1:4100/health')).ok) &&
        (await fetch(base + '/health')).ok
    } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 1000))
  }
  assert.ok(ready, 'API pronta')
  browser = await chromium.launch(
    process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {},
  )
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, locale: 'pt-BR' })
  const jsErrors: string[] = []
  page.on('pageerror', (e) => jsErrors.push(e.message))
  page.setDefaultTimeout(60000)
  const fitsViewport = () =>
    page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, undefined, {
      timeout: 5000,
    })
  await page.goto(base + '/docs/pt-BR/campaign.html')
  await page.getByRole('link', { name: 'English', exact: true }).click()
  await page.getByRole('heading', { name: 'Schedule and resume a 15-video campaign' }).waitFor()
  await page.getByRole('button', { name: 'Step 2' }).click()
  assert.equal(await page.locator('[data-slide]:visible').count(), 1)
  assert.equal(await page.locator('[data-step="1"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('video track').count(), 2)
  const duration = await page.locator('video').evaluate(async (video: HTMLVideoElement) => {
    video.muted = true
    await video.play()
    video.pause()
    return video.duration
  })
  assert.ok(duration >= 14.9 && duration < 16)
  await page.getByLabel('Search the manual').fill('batches_plan')
  await page.locator('#matches a[href="op-batches_plan.html"]').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport()
  await page.setViewportSize({ width: 1280, height: 850 })
  assert.match(await (await page.request.get(base + '/llms.txt')).text(), /en\/agents.md/)
  await page.goto(base + '/conhecer', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.getByRole('heading', { name: /Seus vídeos no calendário/ }).waitFor()
  await page.getByRole('link', { name: 'Baixar o aplicativo' }).click()
  assert.equal(new URL(page.url()).hash, '#instalacao')
  const downloadLinks = page.locator('#instalacao .file-link')
  const downloads = await downloadLinks.evaluateAll((links) =>
    links.map((link) => (link as HTMLAnchorElement).href),
  )
  const releaseBase =
    'https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/download/v0.1.1-test.1/'
  assert.deepEqual(
    downloads.sort(),
    [
      'OpenSocial-0.1.1-linux-amd64.deb',
      'OpenSocial-0.1.1-macOS-arm64-unsigned.pkg',
      'OpenSocial-0.1.1-macOS-x86_64-unsigned.pkg',
      'OpenSocial-0.1.1-windows-x64-unsigned.exe',
    ]
      .map((name) => releaseBase + name)
      .sort(),
  )
  await page.getByRole('tab', { name: 'Calendário' }).click()
  await page.getByRole('tabpanel', { name: 'Calendário' }).waitFor()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('tabpanel', { name: 'Analytics' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport()
  for (const route of ['privacidade', 'termos', 'exclusao-de-dados', 'contato']) {
    const response = await page.request.get(base + '/' + route)
    assert.equal(response.status(), 200)
    assert.ok((await response.text()).includes('seele7thys@gmail.com'))
  }
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.getByRole('link', { name: 'Entrar no estúdio' }).click()
  const logoUrl = await page.locator('.auth-art .brand-icon').getAttribute('src')
  assert.ok(logoUrl)
  assert.equal(await page.locator('link[rel="icon"]').getAttribute('href'), logoUrl)
  await page.getByRole('button', { name: 'Criar uma conta' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Estúdio de testes')
  await page.getByLabel('E-mail', { exact: true }).fill('studio@example.test')
  await page.getByLabel('Senha', { exact: true }).fill('senha-local-de-testes-123')
  await page.getByRole('checkbox', { name: /Aceito os termos/ }).check()
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click()
  await page.getByRole('heading', { name: /O que vamos/ }).waitFor()
  assert.equal(
    await page.getByRole('link', { name: 'Documentação', exact: true }).getAttribute('href'),
    '/docs/pt-BR/index.html',
  )
  assert.equal(
    await page.getByRole('link', { name: 'Guia desta tela' }).getAttribute('href'),
    '/docs/pt-BR/chat.html',
  )
  if (pairKey) {
    await page.route('http://127.0.0.1:41731/connect', async (route) => {
      const { ticket } = route.request().postDataJSON()
      const models = [{ id: 'fixture', name: 'Modelo de teste' }],
        proof = createHmac('sha256', pairKey)
          .update('studio-pair:' + ticket)
          .digest('hex')
      const res = await page.request.post(base + '/api/studio/link', {
        data: { ticket, proof, models },
      })
      assert.equal(res.status(), 200)
      await route.fulfill({ json: { models } })
    })
    await page.getByLabel('Mensagem para o agente').fill('Meu pedido em andamento')
    await page.getByRole('button', { name: 'Conectar IA', exact: true }).click()
    await page
      .locator('.ai-card')
      .filter({ hasText: 'ChatGPT' })
      .getByRole('button', { name: 'Continuar com ChatGPT', exact: true })
      .click()
    await page.getByText('1 modelo(s)', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Voltar ao chat', exact: true }).click()
    assert.equal(
      await page.getByLabel('Mensagem para o agente').inputValue(),
      'Meu pedido em andamento',
    )
    await page.getByLabel('Modelo de IA').selectOption({ label: 'Modelo de teste' })
    await page.getByLabel('Mensagem para o agente').fill('Quais vídeos estão agendados?')
    await page.getByRole('button', { name: 'Enviar mensagem' }).click()
    await page.getByText('Na fila', { exact: true }).waitFor()
    await page.reload()
    await page.getByText('Na fila', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Cancelar pedido' }).click()
    await page.getByText('Pedido cancelado', { exact: true }).waitFor()
  }
  await page.getByRole('button', { name: 'Contas', exact: true }).click()
  if (pairKey) {
    const card = (name: string) => page.locator('section.integration').filter({ hasText: name })
    for (const label of ['TikTok', 'Instagram']) {
      assert.ok(
        await card(label)
          .getByRole('button', { name: 'Conectar com ' + label })
          .isDisabled(),
      )
    }
    assert.equal(await page.getByLabel('Segredo do cliente').count(), 0)
    await page.getByRole('button', { name: 'Configurar aplicativo próprio', exact: true }).click()
    const admin = page.locator('#redes-sociais')
    const logoLink = admin.getByRole('link', { name: /Baixar logo em PNG/ })
    assert.equal(await page.locator('.sidebar .brand-icon').getAttribute('src'), logoUrl)
    assert.equal(await logoLink.getAttribute('href'), logoUrl)
    const downloading = page.waitForEvent('download')
    await logoLink.click()
    const logoFile = await (await downloading).path()
    assert.ok(logoFile)
    const png = await readFile(logoFile)
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [120, 120])
    assert.ok(png.length < 1_000_000)
    await admin
      .locator('.record')
      .filter({ hasText: 'TikTok' })
      .getByRole('button', { name: 'Ativar' })
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(/precisa de um endereço público HTTPS/).waitFor()
    assert.equal(await dialog.getByLabel('Endereço de retorno').count(), 0)
    await dialog.getByLabel('Client key').fill('teste-local')
    await dialog.getByLabel('Segredo do cliente').fill('segredo-ficticio')
    await dialog.getByRole('button', { name: 'Salvar configuração' }).click()
    await admin.getByText('Precisa de HTTPS').waitFor()
    await page.getByRole('button', { name: 'Contas', exact: true }).click()
    await card('YouTube').getByRole('button', { name: 'Conectar com Google' }).click()
    const pair = page.getByRole('dialog', { name: 'Autorizar conta' })
    const userCode = await pair.locator('strong').innerText()
    assert.match(userCode, /^[A-F0-9]{8}$/)
    const [authorization] = await Promise.all([
      page.waitForEvent('popup'),
      pair.getByRole('link', { name: 'Autorizar na rede' }).click(),
    ])
    // Intercept the redirect itself. Playwright route handlers only receive the first URL in a chain.
    const provider = await page.context().newCDPSession(authorization)
    provider.on('Fetch.requestPaused', (event) =>
      provider.send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
        body: Buffer.from('<title>Consentimento de teste</title>').toString('base64'),
      }),
    )
    await provider.send('Fetch.enable', {
      patterns: [{ urlPattern: 'https://accounts.google.com/o/oauth2/v2/auth*' }],
    })
    await authorization.getByLabel('Código do OpenSocial').fill(userCode)
    const [providerRedirect] = await Promise.all([
      authorization.waitForResponse(
        (res) =>
          res.request().method() === 'POST' &&
          new URL(res.url()).pathname.startsWith('/api/social/authorize/'),
      ),
      authorization.getByRole('button', { name: 'Continuar na rede' }).click(),
    ])
    assert.equal(
      providerRedirect.status(),
      303,
      providerRedirect.status() >= 400 ? await providerRedirect.text() : 'Abrir o provedor',
    )
    await authorization.waitForURL('https://accounts.google.com/o/oauth2/v2/auth*')
    assert.equal(await authorization.title(), 'Consentimento de teste')
    const consent = new URL(authorization.url())
    assert.equal(consent.searchParams.get('client_id'), 'cliente-da-instalacao')
    assert.equal(consent.searchParams.get('redirect_uri'), base + '/api/social/youtube/callback')
    const back = new URL(consent.searchParams.get('redirect_uri')!)
    back.searchParams.set('state', consent.searchParams.get('state')!)
    back.searchParams.set('error', 'access_denied')
    await authorization.goto(back.href)
    await authorization.getByText('Autorização cancelada.').waitFor()
    await authorization.close()
    await pair.getByRole('button', { name: 'Fechar' }).click()
    assert.ok(
      await card('YouTube').getByRole('button', { name: 'Conectar com Google' }).isEnabled(),
    )
  }
  await page.getByLabel('Nome do destino de teste').fill('Canal local')
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await page.getByText('Canal local', { exact: true }).waitFor()
  const rest = async (n: string, i: Record<string, unknown> = {}) => {
    const res = await page.request.post(base + '/api/v1/operations/' + n, {
      data: i,
      headers: { 'idempotency-key': randomUUID(), origin: base },
    })
    assert.equal(res.status(), 200, await res.text())
    return res.json()
  }
  const acct = (await rest('accounts_list'))[0],
    project = (await rest('projects_list'))[0]
  const g = await rest('agents_create', {
    name: 'Cliente do teste',
    accounts: [acct.id],
    scopes: ['read', 'media', 'publish', 'analytics'],
    days: 1,
  })
  const mp4 = resolve(dir, 'teste.mp4')
  await copyFile(resolve(root, 'apps/site/manual/media/campaign.mp4'), mp4)
  await agent.connect(
    new StdioClientTransport({
      command: installedCli || process.execPath,
      args: installedCli ? ['mcp'] : [resolve(root, 'scripts/opensocial-mcp.mjs')],
      cwd: dir,
      env: {
        PATH: process.env.PATH!,
        ...(process.env.OPENSOCIAL_DESKTOP_HOME && {
          OPENSOCIAL_DESKTOP_HOME: process.env.OPENSOCIAL_DESKTOP_HOME,
        }),
        OPENSOCIAL_TOKEN: g.credential,
        OPENSOCIAL_URL: base,
        OPENSOCIAL_MEDIA_ROOT: dir,
      },
    }),
  )
  async function tool(n: string, i: Record<string, unknown>) {
    const result = await agent.callTool({ name: n, arguments: i })
    assert.ok(!result.isError, JSON.stringify(result.content))
    return JSON.parse((result.content as { type: string; text: string }[])[0].text)
  }
  assert.ok((await agent.listTools()).tools.some((t) => t.name === 'media_upload_file'))
  const uploaded = await tool('media_upload_file', {
    requestKey: 'upload-1',
    projectId: project.id,
    path: 'teste.mp4',
  })
  assert.equal(uploaded.metadata.width, 1280)
  const draft = await tool('publications_draft', {
    requestKey: 'draft-1',
    mediaId: uploaded.id,
    caption: 'Publicado pelo conector local',
    targets: [{ accountId: acct.id, title: 'Vídeo no ar' }],
  })
  const id = draft.publications[0].id
  await tool('publications_schedule', {
    requestKey: 'envio-1',
    id,
    version: 1,
    timezone: 'America/Sao_Paulo',
  })
  await agent.close()
  await remote.connect(
    new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + g.credential } },
    }),
  )
  let status = ''
  for (let i = 0; i < 25; i++) {
    const r = await remote.callTool({ name: 'publications_get', arguments: { id } })
    status = (r.structuredContent as any).result.status
    if (status === 'confirmed') break
    await new Promise((r) => setTimeout(r, 500))
  }
  assert.equal(status, 'confirmed')
  await page.route('**/api/v1/operations/analytics_publication_counts', (route) => {
    assert.deepEqual(route.request().postDataJSON(), { publicationId: id })
    return route.fulfill({ json: { state: 'available', views: 12345, likes: 8, comments: 0 } })
  })
  await page.goto(base + '/estudio?view=dashboard')
  const delivery = page.getByRole('region', { name: 'Serviço de publicação' })
  await delivery.getByText(/Em atividade/).waitFor()
  await page.goto(base + '/estudio?view=publications&publication=' + encodeURIComponent(id))
  await page.getByText(/Horário original ·/).waitFor()
  await page.getByText('Tentativa iniciada').first().waitFor()
  const postMetrics = page.getByRole('region', { name: 'Métricas da publicação' })
  await postMetrics.getByText('12.345', { exact: true }).waitFor()
  assert.deepEqual(await postMetrics.locator('dt').allTextContents(), [
    'Visualizações',
    'Curtidas',
    'Comentários',
  ])
  assert.deepEqual(await postMetrics.locator('dd').allTextContents(), ['12.345', '8', '0'])
  assert.equal(await page.getByRole('button', { name: 'Reconciliar resultado' }).count(), 0)
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  assert.equal(new URL(page.url()).searchParams.has('publication'), false)
  await page.getByRole('button', { name: /Vídeo no ar/ }).click()
  await page.getByText('ID remoto · sim-' + id).waitFor()
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.getByRole('button', { name: 'Nova publicação', exact: true }).first().click()
  await page.getByLabel('Vídeo da biblioteca').selectOption(uploaded.id)
  await page.getByRole('checkbox', { name: /Canal local/ }).check()
  await page.getByLabel('Legenda principal').fill('Rascunho do painel')
  const deliveryMode = page.getByRole('combobox', { name: /^Entrega\b/ })
  assert.equal(await deliveryMode.inputValue(), 'best')
  await page.getByText('Estimativa inicial · 18h locais').waitFor()
  await deliveryMode.selectOption('draft')
  await page.getByRole('button', { name: 'Salvar rascunho', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Rascunho salvo.' }).waitFor()
  const list = await remote.callTool({ name: 'publications_list', arguments: { status: 'draft' } })
  assert.equal((list.structuredContent as any).result[0].payload.caption, 'Rascunho do painel')

  const redirect = 'http://127.0.0.1:43992/opensocial/callback'
  const registered = await page.request.post(base + '/api/oauth/register', {
    data: { client_name: 'CLI de ensaio', redirect_uris: [redirect] },
  })
  assert.equal(registered.status(), 201)
  const clientId = (await registered.json()).client_id
  const verifier = randomBytes(32).toString('base64url')
  const authorize = new URL('/api/oauth/authorize', base)
  authorize.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    state: 'consentimento-de-ensaio',
    scope: 'read',
  }).toString()
  await page.route(redirect + '*', (route) => route.fulfill({ body: 'Conexão autorizada' }))
  await page.goto(authorize.href)
  const consent = page.getByRole('dialog', { name: 'Conectar ferramenta' })
  await consent.getByText('CLI de ensaio', { exact: true }).waitFor()
  assert.equal(await consent.getByRole('checkbox', { name: /Canal local/ }).count(), 0)
  await consent.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(redirect + '*')
  const code = new URL(page.url()).searchParams.get('code')
  assert.ok(code)
  const exchange = await page.request.post(base + '/api/oauth/token', {
    data: {
      client_id: clientId,
      redirect_uri: redirect,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
    },
  })
  assert.equal(exchange.status(), 200)
  const delegated = await page.request.post(base + '/api/v1/operations/agents_connection', {
    data: {},
    headers: { authorization: 'Bearer ' + (await exchange.json()).access_token },
  })
  const connection = await delegated.json()
  assert.deepEqual(connection.scopes, ['read'])
  assert.equal(connection.accounts, null)
  assert.equal(connection.expiresAt, null)

  await page.goto(base + '/estudio?view=settings')
  await page.getByRole('button', { name: 'Limitar acesso', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Publicar e agendar', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Salvar limites' }).click()
  await page.getByRole('button', { name: 'Editar limites' }).waitFor()
  const restrictedConnection = await remote.callTool({ name: 'agents_connection', arguments: {} })
  assert.ok(!(restrictedConnection.structuredContent as any).result.scopes.includes('publish'))
  await page.getByRole('button', { name: 'Restaurar acesso padrão' }).click()
  await page.getByRole('button', { name: 'Limitar acesso', exact: true }).waitFor()
  const restoredConnection = await remote.callTool({ name: 'agents_connection', arguments: {} })
  assert.ok((restoredConnection.structuredContent as any).result.scopes.includes('publish'))

  const batchId = randomUUID()
  const target = { batchId, itemId: 'ensaio', accountId: acct.id }
  const batchCall = async (name: string, args: object) => {
    const result = await remote.callTool({ name, arguments: { ...args, requestKey: randomUUID() } })
    assert.ok(!result.isError, JSON.stringify(result.content))
    return (result.structuredContent as any).result
  }
  await batchCall('batches_register', {
    manifest: {
      version: 1,
      batchId,
      projectId: project.id,
      timezone: 'America/Sao_Paulo',
      items: [
        {
          itemId: target.itemId,
          source: { mediaId: uploaded.id },
          caption: 'Revisão pelo titular',
          targets: [
            {
              account: { accountId: acct.id },
              at: new Date(Date.now() + 2 * 86400000).toISOString(),
            },
          ],
        },
      ],
    },
  })
  const review = await batchCall('batches_apply', target)
  assert.equal(review.state, 'awaiting_owner')
  await page.goto(review.approvalUrl)
  await page.getByRole('heading', { name: 'Revisão de agendamentos', exact: true }).waitFor()
  const batch = page.locator('#agent-batches')
  await batch.getByText('Revisão pelo titular', { exact: true }).waitFor()
  const approve = batch.getByRole('button', { name: 'Aprovar 1 agendamento' })
  assert.equal(await approve.isDisabled(), true)
  await batch.getByRole('checkbox', { name: /Revisei os vídeos/ }).check()
  await approve.click()
  await page.getByRole('status').filter({ hasText: 'Agendamentos aprovados.' }).waitFor()
  assert.equal((await rest('batches_status', { batchId })).entries[0].state, 'scheduled')
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('heading', { name: 'Configurações', exact: true }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Workspace', exact: true }).count(), 0)
  assert.equal(await batch.count(), 0)
  assert.equal(new URL(page.url()).searchParams.has('batch'), false)

  const zone = (await rest('workspace_get')).timezone
  const dayKey = (days: number) =>
    new Date(Date.now() + days * 86400000).toLocaleDateString('sv-SE', { timeZone: zone })
  const busyDay = dayKey(4)
  const nextDay = dayKey(5)
  const calendarPost = async (title: string, at: string) => {
    const draft = await rest('publications_draft', {
      mediaId: uploaded.id,
      caption: `Legenda de ${title}`,
      targets: [{ accountId: acct.id, title }],
    })
    await rest('publications_schedule', {
      id: draft.publications[0].id,
      version: 1,
      timezone: zone,
      at: localInstant(at, zone),
    })
  }
  // Insert out of order and include a late post, whose UTC date differs from the studio date.
  for (let i = 14; i >= 1; i--)
    await calendarPost(
      `Vídeo do dia ${i}`,
      `${busyDay}T${i === 14 ? '23' : String(i + 5).padStart(2, '0')}:30`,
    )
  for (const [i, time] of ['08:00', '09:00', '10:00'].entries())
    await calendarPost(`Vídeo de amanhã ${i + 1}`, `${nextDay}T${time}`)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Abrir menu' }).click()
  await page.getByRole('button', { name: 'Calendário', exact: true }).click()
  await page.getByRole('heading', { name: 'Calendário editorial' }).waitFor()
  await page.locator('.cal-day').getByRole('button', { name: 'Vídeo no ar', exact: true }).click()
  await postMetrics.getByText('12.345', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await fitsViewport()
  const view = page.getByLabel('Visualização')
  await view.selectOption('day')
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Seguinte' }).click()
  const cell = page.locator('.calendar .cal-day').filter({ hasText: 'Vídeo do dia 1' })
  const more = cell.getByRole('button', { name: '+ 11 publicações no dia', exact: true })
  await more.waitFor()
  assert.deepEqual(await cell.locator('button:not(.cal-more)').allTextContents(), [
    'Vídeo do dia 1',
    'Vídeo do dia 2',
    'Vídeo do dia 3',
  ])
  const preview = cell.getByRole('button', { name: 'Vídeo do dia 1', exact: true })
  await preview.click()
  const detail = page.getByRole('dialog', { name: 'Detalhe da publicação' })
  await detail.getByText('Legenda de Vídeo do dia 1', { exact: true }).waitFor()
  assert.equal(await postMetrics.count(), 0)
  await page.keyboard.press('Escape')
  await preview.and(page.locator(':focus')).waitFor()

  const dayDialog = page.getByRole('dialog', { name: /^Publicações de / })
  const previous = dayDialog.getByRole('button', { name: 'Página anterior' })
  const next = dayDialog.getByRole('button', { name: 'Próxima página' })
  await more.click()
  await dayDialog
    .getByRole('status')
    .filter({ hasText: 'Página 1 de 3 · 14 publicações' })
    .waitFor()
  assert.equal(await dayDialog.locator('.post').count(), 6)
  assert.equal(await previous.isDisabled(), true)
  assert.equal(await dayDialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await next.click()
  assert.equal(await dayDialog.locator('.post').count(), 6)
  await next.click()
  await dayDialog
    .getByRole('status')
    .filter({ hasText: 'Página 3 de 3 · 14 publicações' })
    .waitFor()
  assert.equal(await dayDialog.locator('.post').count(), 2)
  assert.equal(await next.isDisabled(), true)
  const last = dayDialog.getByRole('button', { name: /Vídeo do dia 14/ })
  await last.getByText('23:30', { exact: true }).waitFor()
  await last.click()
  await detail.getByText('Legenda de Vídeo do dia 14', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await last.and(page.locator(':focus')).waitFor()
  await previous.click()
  await dayDialog
    .getByRole('status')
    .filter({ hasText: 'Página 2 de 3 · 14 publicações' })
    .waitFor()
  await dayDialog.getByRole('button', { name: 'Fechar' }).click()
  await more.and(page.locator(':focus')).waitFor()

  await page.setViewportSize({ width: 1280, height: 850 })
  for (const mode of ['month', 'week', 'day']) {
    await view.selectOption(mode)
    await more.waitFor()
    assert.equal(await cell.locator('button:not(.cal-more)').count(), 3)
  }
  await page.getByRole('button', { name: 'Seguinte' }).click()
  await page.getByRole('button', { name: 'Vídeo de amanhã 3', exact: true }).waitFor()
  assert.equal(await page.locator('.calendar .cal-day button').count(), 3)
  assert.equal(await page.locator('.calendar .cal-more').count(), 0)

  const yt = {
    id: 'canal-principal',
    name: 'Canal principal',
    platform: 'youtube',
    status: 'connected',
  }
  const ytSecond = { ...yt, id: 'canal-secundario', name: 'Canal secundário' }
  const ig = {
    id: 'instagram',
    name: 'Instagram de teste',
    platform: 'instagram',
    status: 'connected',
  }
  const channels = [yt, ytSecond, ig]
  const point = (day: string, views: number) => ({ day, views, likes: 14, comments: 3 })
  const today = dayKey(0)
  const yesterday = dayKey(-1)
  const accountTrends = [
    {
      accountId: yt.id,
      points: [
        { ...point(yesterday, 80), followers: 120 },
        { ...point(today, 105), followers: 125 },
      ],
    },
    { accountId: ytSecond.id, points: [{ ...point(today, 7), followers: 45 }] },
    { accountId: ig.id, points: [{ ...point(today, 200), followers: 300 }] },
  ]
  await page.route('**/api/v1/operations/accounts_list', (route) =>
    route.fulfill({ json: channels }),
  )
  const overviewRequests: { from: string; to: string; platform?: string; accountId?: string }[] = []
  await page.route('**/api/v1/operations/analytics_overview', (route) => {
    const input = route.request().postDataJSON() as (typeof overviewRequests)[number]
    overviewRequests.push(input)
    const selected = channels.filter(
      (a) =>
        (!input.platform || a.platform === input.platform) &&
        (!input.accountId || a.id === input.accountId),
    )
    return route.fulfill({
      json: {
        overview:
          input.platform === 'instagram'
            ? [point(today, 200)]
            : [point(yesterday, 80), point(today, 312)],
        accounts: accountTrends.filter((trend) => selected.some((a) => a.id === trend.accountId)),
        ranking: [
          { platform: 'instagram', views: 200 },
          { platform: 'youtube', views: 112 },
        ].filter((row) => selected.some((a) => a.platform === row.platform)),
      },
    })
  })
  await page.goto(base + '/estudio?view=analytics')
  const summary = page.getByRole('region', { name: 'Evolução de todos os vídeos' })
  await summary.getByText('312', { exact: true }).waitFor()
  const plottedViews = (chart: Locator) =>
    chart.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
      let first = width
      let last = -1
      for (let i = 0; i < pixels.length; i += 4) {
        if (
          pixels[i] === 57 &&
          pixels[i + 1] === 132 &&
          pixels[i + 2] === 206 &&
          pixels[i + 3] === 255
        ) {
          const x = (i / 4) % width
          first = Math.min(first, x)
          last = Math.max(last, x)
        }
      }
      return { first: first / width, last: last / width }
    })
  await expect
    .poll(async () => {
      const { first, last } = await plottedViews(summary)
      return last - first
    })
    .toBeGreaterThan(0.8)
  assert.equal(overviewRequests[0].from, dayKey(-29))
  assert.equal(overviewRequests[0].to, today)
  assert.equal(await page.getByLabel('Comparar vídeo').count(), 0)
  assert.equal(await page.getByLabel('Projeto', { exact: true }).count(), 0)
  await summary.getByRole('slider').press('ArrowLeft')
  await summary.getByText('80', { exact: true }).waitFor()
  const youtube = page.getByRole('region', { name: 'Evolução no YouTube' })
  await youtube.getByText('125', { exact: true }).waitFor()
  await youtube.getByLabel('Conta do YouTube').selectOption(ytSecond.id)
  await youtube.getByText('45', { exact: true }).waitFor()
  assert.equal(await youtube.getByText('125', { exact: true }).count(), 0)
  const ranking = page.getByRole('region', { name: 'Visualizações por rede' })
  assert.deepEqual(await ranking.locator('li > span').allTextContents(), ['Instagram', 'YouTube'])
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport()
  await page.getByLabel('Rede', { exact: true }).selectOption('instagram')
  await summary.locator('dd').filter({ hasText: /^200$/ }).waitFor()
  await summary.getByText(/Primeiro dia com dados no período/).waitFor()
  await expect
    .poll(async () => {
      const { first, last } = await plottedViews(summary)
      return first > 0.45 && last < 0.55 && last > first
    })
    .toBe(true)
  await page.getByLabel('Conta', { exact: true }).selectOption(ig.id)
  await Promise.all([
    page.waitForRequest(
      (request) =>
        request.url().endsWith('/analytics_overview') &&
        request.postDataJSON().accountId === ig.id &&
        request.postDataJSON().from === yesterday,
    ),
    page.getByLabel('Data inicial').fill(yesterday),
  ])

  assert.deepEqual(jsErrors, [])
  console.log(
    'OK: navegador desktop e mobile, MP4 local, MCP stdio e HTTP, publicação, histórico, rascunho e calendário paginado.',
  )
} finally {
  await remote.close().catch(() => {})
  await agent.close().catch(() => {})
  await browser?.close()
  const exit = (p: typeof api) =>
    new Promise<void>((res) => {
      if (!p || p.exitCode !== null || p.signalCode) {
        res()
        return
      }
      p.once('exit', () => res())
      p.kill('SIGTERM')
    })
  await Promise.all([exit(api), exit(web)])
  await rm(dir, { recursive: true, force: true })
}
