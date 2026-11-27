// Capture the installed UI against a disposable studio. All provider responses are fixtures.
import { chromium, type Locator } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { database } from '../packages/database/index.ts'
import { initSecret } from '../packages/core/config.ts'
import { initStorage } from '../packages/storage/index.ts'
import { startWorker } from '../apps/worker/engine.ts'
import { api } from '../apps/api/server.ts'

const exec = promisify(execFile)
const tmp = await mkdtemp(join(tmpdir(), 'opensocial-manual-'))
const base = 'http://127.0.0.1:43994'
const media = resolve(process.env.OPENSOCIAL_MANUAL_OUTPUT || 'apps/site/manual/media')
const journeys: Record<string, string[][]> = JSON.parse(
  await readFile('apps/site/manual/journeys.json', 'utf8'),
)
const scenes = new Set(
  Object.values(journeys)
    .flat()
    .map(([id]) => id),
)
Object.assign(process.env, {
  DATA_DIR: tmp,
  APP_SECRET: randomBytes(32).toString('hex'),
  PUBLIC_URL: base,
  ENABLE_SIMULATED: 'true',
  BILLING_MODE: 'local',
  S3_ENDPOINT: '',
  DATABASE_URL: '',
  REDIS_URL: '',
  YOUTUBE_CLIENT_ID: 'demo',
  YOUTUBE_CLIENT_SECRET: 'demo',
  TIKTOK_POSTING: 'off',
})
await initSecret()
await initStorage()
const db = await database()
const app = api(db)
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, options) => {
  const target = new URL(String(url instanceof Request ? url.url : url))
  if (target.hostname === 'oauth2.googleapis.com')
    return Response.json({
      access_token: 'demo',
      refresh_token: 'demo',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/youtube.upload',
    })
  if (target.hostname === 'www.googleapis.com')
    return Response.json({
      items: [{ id: 'demo-channel', snippet: { title: 'Atlas Filmes', customUrl: '@atlas-demo' } }],
    })
  if (!['localhost', '127.0.0.1'].includes(target.hostname))
    throw Error('Unexpected provider in capture')
  return originalFetch(url, options)
}
await app.listen({ host: '127.0.0.1', port: 4100 })
const web = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', 'apps/web', '-p', '43994', '-H', '127.0.0.1'],
  { stdio: 'ignore' },
)
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
})
page.setDefaultTimeout(10000)
const camera = await page.context().newCDPSession(page)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function shot(id: string, act: () => Promise<unknown>, target?: Locator) {
  console.log('Capture ' + id)
  const frames: Buffer[] = []
  let recording = scenes.has(id)
  const take = (async () => {
    while (recording) {
      frames.push(await page.screenshot({ type: 'jpeg', quality: 80 }))
      await sleep(120)
    }
  })()
  try {
    await act()
    if (target) {
      await target.first().scrollIntoViewIfNeeded()
      await target.first().evaluate((e) => {
        e.setAttribute('data-guide-focus', '')
        ;(e as HTMLElement).style.outline = '3px solid #5478ff'
      })
    }
    await sleep(400)
    const jpg = await page.screenshot({ type: 'jpeg', quality: 90 })
    const still = await camera.send('Page.captureScreenshot', { format: 'webp', quality: 83 })
    await writeFile(join(media, id + '.webp'), Buffer.from(still.data, 'base64'))
    if (recording) for (let i = 0; i < 8; i++) frames.push(jpg)
  } finally {
    recording = false
    await take
  }
  if (scenes.has(id)) {
    const folder = join(tmp, id)
    await mkdir(folder)
    await Promise.all(
      frames.map((b, i) => writeFile(join(folder, String(i).padStart(4, '0') + '.jpg'), b)),
    )
    await exec('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(frames.length / 5),
      '-i',
      join(folder, '%04d.jpg'),
      '-t',
      '5',
      '-vf',
      'fps=20,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '24',
      join(tmp, id + '.mp4'),
    ])
  }
  await page.locator('[data-guide-focus]').evaluateAll((es) =>
    es.forEach((e) => {
      ;(e as HTMLElement).style.outline = ''
      e.removeAttribute('data-guide-focus')
    }),
  )
}
const view = (v: string) => page.goto(base + '/estudio?view=' + v)
const button = (s: string) => page.getByRole('button', { name: s, exact: true }).first()
const heading = (s: string) => page.getByRole('heading', { name: s, exact: true }).first()
async function post(path: string, data: object, headers: Record<string, string> = {}) {
  const r = await page.request.post(base + path, { data, headers: { origin: base, ...headers } })
  assert.ok(r.ok(), path + ' ' + r.status())
  return r.json()
}
const op = (n: string, data: object = {}, bearer?: string) =>
  post('/api/v1/operations/' + n, data, {
    'idempotency-key': randomUUID(),
    ...(bearer ? { authorization: 'Bearer ' + bearer } : {}),
  })
async function terminal(command: string, result: unknown) {
  await page.goto('about:blank')
  await page.setContent(
    '<html><body style="background:#142124;color:#e3efec;font:24px/1.6 monospace;padding:56px"><h1 style="font:26px sans-serif">OpenSocial CLI</h1><pre style="color:#99e5c0;white-space:pre-wrap"></pre><pre style="font-size:21px;white-space:pre-wrap"></pre></body></html>',
  )
  await page
    .locator('pre')
    .first()
    .evaluate((e, s) => (e.textContent = '$ ' + s), command)
  await sleep(450)
  await page
    .locator('pre')
    .last()
    .evaluate((e, s) => (e.textContent = s), JSON.stringify(result, null, 2))
}
try {
  await mkdir(media, { recursive: true })
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(base + '/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await sleep(500)
  }
  await shot('login', () => page.goto(base + '/estudio'), heading('Entre no estúdio'))
  await post('/api/auth/sign-up/email', {
    name: 'Atlas',
    email: 'atlas@example.test',
    password: randomBytes(18).toString('hex'),
  })
  const project = (await op('projects_list'))[0].id
  const accounts: string[] = []
  for (const name of ['Atlas · Cinema', 'Atlas · Trilhas'])
    accounts.push((await op('accounts_simulate', { name })).id)
  const source = await readFile('apps/site/assets/entre-picos.mp4')
  const slot = await op('media_begin', { projectId: project, name: 'Entre picos.mp4' })
  assert.ok(
    (
      await page.request.put(slot.uploadUrl, {
        data: source,
        headers: { 'content-type': 'application/octet-stream' },
      })
    ).ok(),
  )
  await shot('networks', () => view('accounts'), button('Conectar com Google'))
  const oauth = await op('accounts_connect', { platform: 'youtube' })
  await shot(
    'accounts',
    () =>
      page.goto(
        base +
          '/api/social/youtube/callback?code=demo&state=' +
          encodeURIComponent(new URL(oauth.url).searchParams.get('state')!),
      ),
    page.getByText(/@atlas-demo/).first(),
  )
  await shot(
    'library',
    () => view('library'),
    page.getByText('Entre picos.mp4', { exact: true }).first(),
  )
  await view('publications')
  await shot(
    'publish',
    async () => {
      await button('Nova publicação').click()
      await page.getByLabel('Vídeo da biblioteca').selectOption(slot.id)
      await page.getByRole('checkbox', { name: /Atlas · Cinema/ }).check()
      await page.getByLabel('Legenda principal').fill('Entre picos · Atlas')
    },
    page.getByLabel('Legenda principal'),
  )
  await shot(
    'schedule',
    async () => {
      await page.getByLabel('Entrega').selectOption('schedule')
      const at = new Date(Date.now() + 86400000).toISOString().slice(0, 16)
      await page.getByLabel('Data e hora').fill(at)
      await page.getByLabel('Fuso IANA').fill('UTC')
    },
    page.getByLabel('Data e hora'),
  )
  await button('Agendar').click()
  await page.getByText('Publicação agendada.', { exact: true }).waitFor()
  await shot('calendar', () => view('calendar'), heading('Calendário editorial'))
  await shot('overview', () => view('dashboard'), heading('Visão geral'))
  const channel = (await op('accounts_list')).find(
    (account: { platform: string }) => account.platform === 'youtube',
  )
  const trend = await op('publications_draft', {
    mediaId: slot.id,
    targets: [{ accountId: channel.id, title: 'Entre picos · Atlas' }],
  })
  const publicationId = trend.publications[0].id
  await db.query(
    "UPDATE publications SET status='confirmed',confirmed_at=now()-interval '27 days' WHERE id=$1",
    [publicationId],
  )
  for (const metric of ['views', 'likes', 'comments'])
    await db.query("INSERT INTO metrics VALUES('youtube',$1,1,'count') ON CONFLICT DO NOTHING", [
      metric,
    ])
  for (const [daysAgo, views, likes, comments, followers] of [
    [25, 240, 19, 4, 580],
    [19, 820, 67, 13, 604],
    [13, 1520, 119, 27, 620],
    [7, 1840, 151, 38, 662],
    [0, 2415, 182, 51, 720],
  ]) {
    await db.query(
      `INSERT INTO snapshots(id,publication_id,slot,platform,metric,value,availability,period,observed_at)
       SELECT $1||metric,$2,$1,'youtube',metric,value,'available','demo',now()-$3::int*interval '1 day'
       FROM (VALUES('views',$4::double precision),('likes',$5),('comments',$6)) AS m(metric,value)`,
      ['exemplo-' + daysAgo, publicationId, daysAgo, views, likes, comments],
    )
    await db.query(
      `INSERT INTO follower_samples(account_id,day,observed_at,value)
       VALUES($1,current_date-$2::int,now()-$2::int*interval '1 day',$3)`,
      [channel.id, daysAgo, followers],
    )
  }
  await page.setViewportSize({ width: 1280, height: 1400 })
  await shot('analytics', () => view('analytics'), heading('Visualizações por rede'))
  await page.setViewportSize({ width: 1280, height: 800 })
  await shot('team', () => view('settings'), heading('Membros'))
  await shot(
    'api',
    () => button('Abrir catálogo').click(),
    page
      .locator('section.panel')
      .filter({ has: heading('Operações da API') })
      .locator('select'),
  )
  const guide = page.getByText('Conectar CLI ou MCP', { exact: true })
  await shot('agents', () => guide.click(), guide)
  await shot(
    'eligibility',
    async () => {
      await button('Testar conexão do painel').click()
      await page
        .getByText(/OpenSocial 0\.1\.0 · API/)
        .first()
        .waitFor()
    },
    button('Testar conexão do painel'),
  )
  const redirect = 'http://127.0.0.1:43992/opensocial/callback'
  const client = await post('/api/oauth/register', {
    client_name: 'OpenSocial CLI',
    redirect_uris: [redirect],
  })
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: redirect,
    state: 'demo',
    code_challenge_method: 'S256',
    code_challenge: randomBytes(32).toString('base64url'),
    scope: 'read media publish',
  })
  await shot(
    'consent',
    async () => {
      await page.goto(base + '/api/oauth/authorize?' + params)
      await page.getByRole('dialog', { name: 'Conectar ferramenta' }).waitFor()
    },
    button('Continuar'),
  )
  const { credential } = await op('agents_create', {
    name: 'Atlas Studio',
    accounts,
    scopes: ['read', 'media', 'publish'],
    days: 1,
  })
  const cli = async (args: string[]) => {
    const result = await exec(process.execPath, [resolve('scripts/opensocial.mjs'), ...args], {
      env: { ...process.env, OPENSOCIAL_TOKEN: credential, OPENSOCIAL_URL: base },
      maxBuffer: 2e6,
    })
    return result.stdout
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
  }
  const stopWorker = await startWorker(db)
  let doctor
  try {
    for (let i = 0; i < 30; i++) {
      if ((await op('delivery_health')).state === 'ready') break
      await sleep(150)
    }
    ;[doctor] = await cli(['doctor', '--json'])
  } finally {
    await stopWorker()
  }
  await shot('doctor', () =>
    terminal(
      'opensocial doctor --json',
      doctor.checks
        .filter((r: any) =>
          ['mcp_http', 'credential', 'installation', 'publication_scope'].includes(r.check),
        )
        .map(({ check, state }: any) => ({ check, state })),
    ),
  )
  const at = new Date(Date.now() + 3600000).toISOString()
  const items = Array.from({ length: 15 }, (_, i) => ({
    itemId: 'video-' + (i + 1),
    caption: 'Atlas ' + (i + 1),
    source: { mediaId: slot.id },
    targets: accounts.map((accountId) => ({ account: { accountId }, at })),
  }))
  const manifest = {
    version: 1,
    batchId: randomUUID(),
    projectId: project,
    timezone: 'America/Sao_Paulo',
    items,
  }
  const file = join(tmp, 'campaign.json')
  await writeFile(file, JSON.stringify(manifest))
  const [plan] = await cli(['batch', 'plan', file, '--dry-run', '--json'])
  await shot('plan', () =>
    terminal('opensocial batch plan campaign.json --dry-run --json', {
      canApply: plan.canApply,
      destinations: plan.entries.length,
      items: items.length,
    }),
  )
  await op('batches_register', { manifest }, credential)
  await op(
    'batches_apply',
    { batchId: manifest.batchId, itemId: items[0].itemId, accountId: accounts[0] },
    credential,
  )
  const [partial] = await cli(['batch', 'status', manifest.batchId, '--json'])
  await shot('partial', () =>
    terminal('opensocial batch status ' + manifest.batchId + ' --json', {
      scheduled: partial.entries.filter((e: any) => e.publicationId).length,
      planned: partial.entries.filter((e: any) => e.state === 'planned').length,
    }),
  )
  const applied = await cli(['batch', 'apply', file, '--jsonl'])
  const ids = new Set(applied.filter((e) => e.type === 'destination').map((e) => e.publicationId))
  assert.equal(ids.size, 30)
  await shot('campaign', () =>
    terminal('opensocial batch apply campaign.json --jsonl', {
      scheduled: applied.at(-1).scheduled,
      distinctPublicationIds: ids.size,
      pendingApproval: applied.at(-1).pendingApproval,
    }),
  )
  const reviewId = randomUUID()
  await op(
    'batches_register',
    {
      manifest: {
        ...manifest,
        batchId: reviewId,
        items: [
          {
            ...items[0],
            targets: [
              {
                account: { accountId: accounts[0] },
                at: new Date(Date.now() + 172800000).toISOString(),
              },
            ],
          },
        ],
      },
    },
    credential,
  )
  const request = await op(
    'batches_apply',
    { batchId: reviewId, itemId: items[0].itemId, accountId: accounts[0] },
    credential,
  )
  await shot(
    'review',
    () => page.goto(request.approvalUrl),
    page.getByRole('checkbox', { name: /Revisei os vídeos/ }),
  )
  await shot(
    'approved',
    async () => {
      await page.getByRole('checkbox', { name: /Revisei os vídeos/ }).check()
      await button('Aprovar 1 agendamento').click()
      await page.getByText('Agendamentos aprovados.', { exact: true }).waitFor()
    },
    page.locator('#agent-batches .preview'),
  )
  const bad = await op(
    'batches_plan',
    {
      manifest: {
        ...manifest,
        batchId: randomUUID(),
        items: [
          {
            ...items[0],
            targets: [{ account: { platform: 'tiktok', handle: '@atlas-demo' }, at }],
          },
        ],
      },
    },
    credential,
  )
  await shot('blocked', () => terminal('batches_plan', bad.entries[0].problems))
  for (const [id, steps] of Object.entries(journeys)) {
    const list = join(tmp, id + '.txt')
    await writeFile(
      list,
      steps.map(([name]) => "file '" + join(tmp, name + '.mp4') + "'").join('\n'),
    )
    await exec('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      join(media, id + '.mp4'),
    ])
  }
} finally {
  globalThis.fetch = originalFetch
  await browser.close()
  web.kill('SIGTERM')
  await app.close()
  await db.close()
  await rm(tmp, { recursive: true, force: true })
}
