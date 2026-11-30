import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { chromium, expect, type BrowserContext, type Page } from '@playwright/test'
import { database } from '../packages/database/index.ts'
import { initSecret } from '../packages/core/config.ts'
import { api } from '../apps/api/server.ts'

// Run against a development frontend, with every API request routed to a disposable database.
const base = process.env.OPENSOCIAL_AUTH_BROWSER_URL || 'http://localhost:3000'
const dir = await mkdtemp(resolve(tmpdir(), 'opensocial-auth-browser-'))
process.env.PUBLIC_URL = base
process.env.DATA_DIR = dir
process.env.BILLING_MODE = 'local'
process.env.ENABLE_SIMULATED = 'true'
delete process.env.APP_SECRET
delete process.env.BETTER_AUTH_API_KEY
await initSecret()
const db = await database()
const app = api(db)
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
const errors: string[] = []
const password = 'senha-do-browser-de-teste-123'

async function login(page: Page, create = false) {
  await page.goto(base + '/estudio')
  if (create) {
    await page.getByRole('button', { name: 'Criar uma conta', exact: true }).click()
    await page.getByLabel('Nome', { exact: true }).fill('Titular do teste')
    await page.getByRole('checkbox', { name: /Aceito os termos/ }).check()
  }
  await page.getByLabel('E-mail', { exact: true }).fill('browser@example.test')
  await page.getByLabel('Senha', { exact: true }).fill(password)
  await page.getByRole('button', { name: create ? 'Criar conta' : 'Entrar', exact: true }).click()
  await page.getByLabel('Workspace', { exact: true }).waitFor()
}
async function rpc(page: Page, operation: string, args = {}) {
  return page.evaluate(
    async ({ operation, args }) => {
      const response = await fetch('/api/v1/operations/' + operation, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify(args),
      })
      const body = await response.json()
      if (!response.ok) throw Error(JSON.stringify(body))
      return body
    },
    { operation, args },
  )
}

try {
  const backend = await app.listen({ port: 0, host: '127.0.0.1' })
  browser = await chromium.launch(
    process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {},
  )
  async function context(): Promise<BrowserContext> {
    const context = await browser!.newContext()
    await context.route('**/api/**', async (route) => {
      const url = new URL(route.request().url())
      const response = await route.fetch({ url: backend + url.pathname + url.search })
      await route.fulfill({ response })
    })
    context.on('page', (page) => {
      page.setDefaultTimeout(60000)
      page.on('pageerror', (error) => errors.push(error.message))
    })
    return context
  }
  const first = await context(),
    page = await first.newPage()
  await login(page, true)
  const personal = await page.getByLabel('Workspace', { exact: true }).inputValue()
  const workspace = await rpc(page, 'workspace_create', {
    name: 'Estúdio persistente',
    timezone: 'Europe/Lisbon',
  })
  await page.reload()
  await Promise.all([
    page.waitForEvent('load'),
    page.getByLabel('Workspace', { exact: true }).selectOption(workspace.id),
  ])
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveValue(workspace.id)
  await expect.poll(async () => (await rpc(page, 'workspace_get')).id).toBe(workspace.id)
  const account = await rpc(page, 'accounts_simulate', { name: 'Canal preservado' })
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Sair', exact: true }).click(),
  ])
  await page.getByRole('button', { name: 'Entrar', exact: true }).waitFor()
  await login(page)
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveValue(workspace.id)
  assert.equal((await rpc(page, 'accounts_list'))[0].id, account.id)
  assert.equal((await rpc(page, 'workspace_get')).timezone, 'Europe/Lisbon')
  assert.equal(await page.evaluate(() => localStorage.getItem('os-workspace')), null)
  const fresh = await context(),
    freshPage = await fresh.newPage()
  await login(freshPage)
  await expect(freshPage.getByLabel('Workspace', { exact: true })).toHaveValue(workspace.id)
  assert.equal((await rpc(freshPage, 'accounts_list'))[0].id, account.id)
  await Promise.all([
    freshPage.waitForEvent('load'),
    freshPage.getByLabel('Workspace', { exact: true }).selectOption(personal),
  ])
  await expect.poll(async () => (await rpc(freshPage, 'workspace_get')).id).toBe(personal)
  assert.deepEqual(await rpc(freshPage, 'accounts_list'), [])
  await Promise.all([
    freshPage.waitForEvent('load'),
    freshPage.getByRole('button', { name: 'Sair', exact: true }).click(),
  ])
  // Upgrade an old browser whose selected workspace predates server-side preferences.
  await freshPage.evaluate((id) => localStorage.setItem('os-workspace', id), workspace.id)
  await login(freshPage)
  await expect(freshPage.getByLabel('Workspace', { exact: true })).toHaveValue(workspace.id)
  assert.equal((await rpc(freshPage, 'accounts_list'))[0].id, account.id)
  assert.equal(await freshPage.evaluate(() => localStorage.getItem('os-workspace')), null)
  assert.deepEqual(errors, [])
  console.log(
    'Browser: cadastro, seleção de organização, logout, novo login e navegador sem dados locais preservam contas e configurações.',
  )
} finally {
  await browser?.close()
  await app.close()
  await db.close()
  await rm(dir, { recursive: true, force: true })
}
