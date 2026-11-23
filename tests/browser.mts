import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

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
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.getByRole('heading', { name: /Edite vídeos/ }).waitFor()
  const model = page.getByLabel('Modelo para esta edição')
  await page.getByRole('checkbox', { name: /Claude/ }).check()
  await model.selectOption('claude')
  await page.getByRole('checkbox', { name: /Antigravity/ }).check()
  assert.equal(await model.inputValue(), 'claude')
  assert.equal(await model.locator('option').count(), 3)
  await page.getByLabel('Métrica do YouTube').selectOption({ label: 'Minutos assistidos' })
  assert.match(await page.locator('figure.report:visible').innerText(), /610/)
  const movie = page.locator('video#filme')
  assert.equal(
    await movie.evaluate(async (video: HTMLVideoElement) => {
      video.muted = true
      await video.play()
      video.pause()
      return Math.round(video.duration)
    }),
    8,
  )
  await page.getByRole('link', { name: 'Ver assinatura', exact: true }).click()
  await page.getByRole('heading', { name: 'OpenSocial Estúdio' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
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
  await page.getByRole('heading', { name: /Como você quer/ }).waitFor()
  if (!process.env.OPENSOCIAL_SMOKE_URL) {
    await page.route('http://127.0.0.1:41731/connect', async (route) => {
      const { ticket } = route.request().postDataJSON()
      const models = [{ id: 'fixture', name: 'Modelo de teste' }],
        proof = createHmac('sha256', env.APP_SECRET)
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
      .getByRole('button', { name: 'Conectar', exact: true })
      .click()
    await page.getByText('1 modelo(s)', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Voltar ao chat', exact: true }).click()
    assert.equal(
      await page.getByLabel('Mensagem para o agente').inputValue(),
      'Meu pedido em andamento',
    )
    await page.getByLabel('Modelo de IA').selectOption('codex|fixture')
    await page.getByRole('button', { name: 'Dublagem', exact: true }).click()
    await page.getByRole('button', { name: '@Dublagem', exact: true }).click()
    await page
      .getByRole('dialog')
      .getByText(/Use OpenVoice V2/)
      .waitFor()
    await page.getByRole('button', { name: 'Fechar', exact: true }).click()
    const audioPath = resolve(dir, 'fala.wav')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=0.2', audioPath])
    const transfer = await page.evaluateHandle(
      (data) => {
        const dt = new DataTransfer()
        dt.items.add(
          new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'fala.wav', {
            type: 'audio/wav',
          }),
        )
        dt.items.add(
          new File(
            [
              Uint8Array.from(
                atob('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'),
                (c) => c.charCodeAt(0),
              ),
            ],
            'figura.webp',
            { type: 'image/webp' },
          ),
        )
        return dt
      },
      (await readFile(audioPath)).toString('base64'),
    )
    await page.locator('.chat-compose').dispatchEvent('drop', { dataTransfer: transfer })
    await page.getByRole('button', { name: 'Remover figura.webp', exact: true }).waitFor()
    await page.getByLabel('Mensagem para o agente').fill('Duble este áudio para inglês')
    await page.getByRole('button', { name: 'Enviar mensagem' }).click()
    await page.getByText('Na fila', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'fala.wav', exact: true }).click()
    await page.getByRole('dialog').locator('audio').waitFor()
    await page.getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.reload()
    await page.getByText('Na fila', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Cancelar edição' }).click()
    await page.getByText('Edição cancelada', { exact: true }).waitFor()
  }
  await page.getByRole('button', { name: 'Contas', exact: true }).click()
  if (!process.env.OPENSOCIAL_SMOKE_URL) {
    const card = (name: string) => page.locator('section.integration').filter({ hasText: name })
    for (const label of ['TikTok', 'Instagram']) {
      assert.ok(
        await card(label)
          .getByRole('button', { name: 'Conectar com ' + label })
          .isDisabled(),
      )
    }
    assert.equal(await page.getByLabel('Segredo do cliente').count(), 0)
    await page.getByRole('button', { name: 'Ativar redes em Configurações', exact: true }).click()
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
    await page.route('https://accounts.google.com/o/oauth2/v2/auth*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<title>Consentimento de teste</title>',
      }),
    )
    await card('YouTube').getByRole('button', { name: 'Conectar com Google' }).click()
    await page.waitForURL('https://accounts.google.com/o/oauth2/v2/auth*')
    const consent = new URL(page.url())
    assert.equal(consent.searchParams.get('client_id'), 'cliente-da-instalacao')
    assert.equal(consent.searchParams.get('redirect_uri'), base + '/api/social/youtube/callback')
    const back = new URL(consent.searchParams.get('redirect_uri')!)
    back.searchParams.set('state', consent.searchParams.get('state')!)
    back.searchParams.set('error', 'access_denied')
    await page.goto(back.href)
    await page.getByText(/Você cancelou a conexão/).waitFor()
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
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=red:s=160x240:d=3',
    '-c:v',
    'libx264',
    mp4,
  ])
  await agent.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve(root, 'scripts/opensocial-mcp.mjs')],
      cwd: dir,
      env: {
        PATH: process.env.PATH!,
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
  assert.equal(uploaded.metadata.width, 160)
  const draft = await tool('publications_draft', {
    requestKey: 'draft-1',
    mediaId: uploaded.id,
    caption: 'Publicado pelo conector local',
    targets: [{ accountId: acct.id }],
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
  await page.getByRole('button', { name: 'Publicações', exact: true }).first().click()
  await page.getByText('teste.mp4', { exact: true }).first().click()
  await page.getByText('ID remoto · sim-' + id).waitFor()
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.getByRole('button', { name: 'Nova publicação', exact: true }).first().click()
  await page.getByLabel('Vídeo da biblioteca').selectOption(uploaded.id)
  await page.getByRole('checkbox', { name: /Canal local/ }).check()
  await page.getByLabel('Legenda principal').fill('Rascunho do painel')
  await page.getByRole('button', { name: 'Salvar rascunho', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Rascunho salvo.' }).waitFor()
  const list = await remote.callTool({ name: 'publications_list', arguments: { status: 'draft' } })
  assert.equal((list.structuredContent as any).result[0].payload.caption, 'Rascunho do painel')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Abrir menu' }).click()
  await page.getByRole('button', { name: 'Calendário', exact: true }).click()
  await page.getByRole('heading', { name: 'Calendário editorial' }).waitFor()
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  )
  assert.deepEqual(jsErrors, [])
  console.log(
    'OK: navegador desktop e mobile, MP4 local, MCP stdio e HTTP, publicação, histórico e paridade de rascunho.',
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
