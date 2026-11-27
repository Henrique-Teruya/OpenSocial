import { createInterface } from 'node:readline'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { api } from '../apps/api/server.ts'
import { ensureUpload, prepareManifest } from '../apps/cli/batch.ts'
import { StudioClient } from '../apps/cli/client.ts'
import { tick } from '../apps/worker/engine.ts'
import { initSecret } from '../packages/core/config.ts'
import { database } from '../packages/database/index.ts'
import { initStorage, maxBytes } from '../packages/storage/index.ts'

const exec = promisify(execFile)
const cliPath = fileURLToPath(new URL('../scripts/opensocial.mjs', import.meta.url))
const mcpPath = fileURLToPath(new URL('../scripts/opensocial-mcp.mjs', import.meta.url))

test('lote de 15 vídeos retoma pelo CLI após reinício e renovação da credencial', async (t) => {
  const probe = createServer()
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const address = probe.address()
  assert.ok(address && typeof address === 'object')
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  const listen = { host: '127.0.0.1', port: address.port }
  const origin = (process.env.PUBLIC_URL = 'http://127.0.0.1:' + address.port)
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-batches-'))
  process.env.DATA_DIR = dir
  process.env.ENABLE_SIMULATED = 'true'
  process.env.TIKTOK_POSTING = 'off'
  delete process.env.S3_ENDPOINT
  await initSecret()
  await initStorage()
  const dbPath = join(dir, 'database')
  let db = await database(undefined, dbPath)
  let app = api(db)
  t.after(async () => {
    await app.close()
    await db.close()
    await rm(dir, { recursive: true, force: true })
  })
  await app.listen(listen)

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin },
    payload: {
      name: 'Titular do lote',
      email: 'lote@example.test',
      password: 'senha-de-ensaio-comprida',
    },
  })
  assert.equal(login.statusCode, 200, login.body)
  const cookie = login.cookies.map((item) => item.name + '=' + item.value).join('; ')
  const owner = async (operation: string, args: object = {}) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/operations/' + operation,
      headers: { origin, cookie, 'idempotency-key': randomUUID() },
      payload: args,
    })
    assert.equal(response.statusCode, 200, response.body)
    return response.json()
  }
  const projectId = (await owner('projects_list'))[0].id
  const accountIds: string[] = []
  for (const name of ['Canal de ensaio', 'Perfil de ensaio'])
    accountIds.push((await owner('accounts_simulate', { name })).id as string)
  const grant = (accounts = accountIds) =>
    owner('agents_create', {
      name: 'Agente do lote',
      scopes: ['read', 'media', 'publish', 'admin'],
      accounts,
      days: 1,
    })
  const count = async (table: 'media' | 'jobs' | 'publications' | 'publication_batches') =>
    Number((await db.query('SELECT count(*) FROM ' + table))[0].count)
  const first = await grant()
  const envFor = (credential: string) =>
    Object.fromEntries(
      Object.entries({
        ...process.env,
        OPENSOCIAL_URL: origin,
        OPENSOCIAL_TOKEN: credential,
        OPENSOCIAL_MEDIA_ROOT: dir,
      }).filter((entry): entry is [string, string] => entry[1] !== undefined),
    )
  const cli = async (credential: string, args: string[], exit = 0) => {
    const options = {
      env: { ...envFor(credential), NODE_ENV: 'test' as const },
      encoding: 'utf8' as const,
      // Applying the fixture inspects 15 files and registers 30 destinations while another CLI does the same.
      timeout: args[0] === 'batch' && args[1] === 'apply' ? 180_000 : 30_000,
      maxBuffer: 1024 * 1024,
    }
    try {
      const result = await exec(process.execPath, [cliPath, ...args], options)
      assert.equal(exit, 0, result.stdout)
      return result.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    } catch (error) {
      const failure = error as { code: unknown; killed?: boolean; stdout: string; stderr: string }
      if (failure.killed)
        throw new Error('Tempo esgotado no teste do CLI: ' + args.slice(0, 2).join(' '))
      assert.equal(failure.code, exit, failure.stdout || failure.stderr)
      return failure.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    }
  }
  const [doctor] = await cli(first.credential, ['doctor', '--json'], 1)
  assert.equal(doctor.ok, false)
  assert.equal(doctor.checks.find((c: any) => c.check === 'delivery').state, 'unobserved')
  assert.equal(doctor.checks.find((check: any) => check.check === 'mcp_http').state, 'ready')
  assert.deepEqual(
    (await cli(first.credential, ['accounts', 'list', '--json']))[0]
      .map((account: any) => account.id)
      .sort(),
    [...accountIds].sort(),
  )

  const pendingLogin = spawn(
    process.execPath,
    [cliPath, 'login', '--url', origin, '--scopes', 'read', '--no-browser', '--json'],
    { env: { ...envFor(first.credential), NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const ended = once(pendingLogin, 'close')
  const lines = createInterface({ input: pendingLogin.stdout })
  try {
    const firstLine = await once(lines, 'line', { signal: AbortSignal.timeout(30_000) })
    const consent = JSON.parse(firstLine[0])
    assert.equal(consent.type, 'consent_required')
    const authUrl = new URL(consent.url)
    assert.equal(authUrl.origin, origin)
    assert.equal(authUrl.searchParams.get('scope'), 'read')
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256')
    assert.ok(!firstLine[0].includes(first.credential))
    const back = new URL(authUrl.searchParams.get('redirect_uri')!)
    back.searchParams.set('state', authUrl.searchParams.get('state')!)
    back.searchParams.set('error', 'access_denied')
    await fetch(back)
    assert.equal((await ended)[0], 1)
  } finally {
    lines.close()
    pendingLogin.kill()
  }
  const clip = join(dir, 'original.mp4')
  await exec('ffmpeg', [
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
    clip,
  ])
  const guide = await readFile(
    new URL('../apps/site/manual/en/campaign.md', import.meta.url),
    'utf8',
  )
  const snippet = /node --input-type=module <<'JS'\n([\s\S]+?)\nJS/.exec(guide)?.[1]
  assert.ok(snippet, 'The campaign guide includes an executable manifest example')
  await exec(process.execPath, ['--input-type=module', '-e', snippet], {
    cwd: dir,
    env: {
      ...process.env,
      PROJECT_ID: projectId,
      ACCOUNT_A: accountIds[0],
      ACCOUNT_B: accountIds[1],
    },
  })
  const manifestPath = join(dir, 'campaign.json')
  const local = JSON.parse(await readFile(manifestPath, 'utf8'))
  const { batchId, items } = local as {
    batchId: string
    items: { itemId: string; source: { file: string }; targets: { at: string }[] }[]
  }
  const at = items[0].targets[0].at
  await Promise.all(items.map((item) => copyFile(clip, join(dir, item.source.file))))
  const [dryRun] = await cli(first.credential, [
    'batch',
    'plan',
    manifestPath,
    '--dry-run',
    '--json',
  ])
  assert.equal(dryRun.canApply, true)
  assert.equal(dryRun.entries.length, 30)

  const invalidPath = join(dir, 'invalida.json')
  const invalid = {
    ...local,
    batchId: randomUUID(),
    items: [
      items[0],
      {
        ...items[1],
        targets: [{ account: { platform: 'tiktok', handle: '@ensaio' }, at }],
      },
    ],
  }
  await writeFile(invalidPath, JSON.stringify(invalid))
  const failed = await cli(first.credential, ['batch', 'apply', invalidPath, '--jsonl'], 2)
  assert.equal(failed.at(-1).valid, false)
  assert.equal(
    failed.find((entry) => entry.state === 'blocked').problems[0].code,
    'tiktok_posting_disabled',
  )
  assert.equal(await count('publication_batches'), 0)
  assert.equal(await count('media'), 0)
  assert.equal(await count('jobs'), 0)

  const originalClient = new StudioClient(origin, first.credential)
  const { manifest } = await prepareManifest(manifestPath, dir, maxBytes())
  const mcp = new Client({ name: 'teste-lote', version: '1' })
  await mcp.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [mcpPath],
      env: envFor(first.credential),
    }),
  )
  try {
    const resources = await mcp.listResources()
    assert.ok(resources.resources.some((r) => r.uri === 'opensocial://docs/en/campaign'))
    const handbook = await mcp.readResource({ uri: 'opensocial://docs/en/campaign' })
    assert.ok('text' in handbook.contents[0])
    assert.equal(handbook.contents[0].text, guide)
    const search = await mcp.callTool({
      name: 'docs_search',
      arguments: { query: 'campaign', lang: 'en' },
    })
    assert.ok((search.structuredContent as any).result.some((d: any) => d.id === 'campaign'))
    const restDoc = await owner('docs_read', { lang: 'en', id: 'campaign' })
    assert.equal(restDoc.markdown, guide)
    const request = { name: 'batches_plan_file', arguments: { path: manifestPath } }
    const mcpPlan = await mcp.callTool(request)
    assert.ok(!mcpPlan.isError, mcpPlan.isError ? JSON.stringify(mcpPlan.content) : '')
    assert.equal((mcpPlan.structuredContent as any).plan.entries.length, 30)
  } finally {
    await mcp.close()
  }
  await originalClient.call('batches_register', { manifest }, randomUUID())
  const itemId = items[0].itemId
  const uploaded = await ensureUpload(
    originalClient,
    batchId,
    itemId,
    join(dir, items[0].source.file),
  )
  const applied = await originalClient.call(
    'batches_apply',
    { batchId, itemId, accountId: accountIds[0] },
    randomUUID(),
  )
  assert.equal(applied.state, 'scheduled')
  await db.query("UPDATE social_accounts SET status='reconnect' WHERE id=$1", [accountIds[1]])
  const blocked = await originalClient.call(
    'batches_apply',
    { batchId, itemId, accountId: accountIds[1] },
    randomUUID(),
  )
  assert.equal(blocked.state, 'blocked')
  assert.equal(blocked.problems[0].code, 'account_not_connected')
  assert.equal(await count('media'), 1)
  assert.equal(await count('jobs'), 1)

  const interruptedItem = items[1].itemId
  const interrupted = await originalClient.call(
    'batches_upload',
    { batchId, itemId: interruptedItem },
    randomUUID(),
  )
  await assert.rejects(
    originalClient.upload(interrupted.uploadUrl, interrupted.mediaId, manifestPath),
    {
      code: 'media_hash_mismatch',
    },
  )
  const [oldObject] = await db.query(
    "UPDATE media SET status='uploading',expires_at=now()-interval '1 second' WHERE id=$1 RETURNING object_key",
    [interrupted.mediaId],
  )

  await app.close()
  await db.close()
  db = await database(undefined, dbPath)
  app = api(db)
  await app.listen(listen)
  await owner('agents_revoke', { id: first.id })
  const replacement = await grant()
  await db.query("UPDATE social_accounts SET status='connected' WHERE id=$1", [accountIds[1]])
  const args = ['batch', 'apply', manifestPath, '--jsonl']
  const results = await Promise.all([
    cli(replacement.credential, args),
    cli(replacement.credential, args),
  ])
  for (const rows of results) {
    assert.equal(rows.length, 31)
    assert.equal(rows.at(-1).scheduled, 30)
    assert.equal(new Set(rows.slice(0, -1).map((entry) => entry.publicationId)).size, 30)
    assert.equal(
      rows.find((entry) => entry.itemId === itemId && entry.accountId === accountIds[0])
        .publicationId,
      applied.publicationId,
    )
  }
  const [finished] = await cli(replacement.credential, ['batch', 'status', batchId, '--json'])
  assert.equal(
    finished.entries.find((entry: any) => entry.itemId === itemId).mediaId,
    uploaded.mediaId,
  )
  assert.equal(
    finished.entries.find((entry: any) => entry.itemId === interruptedItem).mediaId,
    interrupted.mediaId,
  )
  const [newObject] = await db.query('SELECT object_key FROM media WHERE id=$1', [
    interrupted.mediaId,
  ])
  assert.notEqual(newObject.object_key, oldObject.object_key)
  assert.equal(await count('media'), 15)
  assert.equal(await count('publications'), 30)
  assert.equal(await count('jobs'), 30)

  const restricted = await grant([accountIds[0]])
  const [filtered] = await cli(restricted.credential, ['batch', 'status', batchId, '--json'])
  assert.equal(filtered.entries.length, 15)
  assert.ok(filtered.entries.every((entry: any) => entry.accountId === accountIds[0]))
  const agent = new StudioClient(origin, replacement.credential)
  await assert.rejects(agent.call('batches_plan', { manifest: { ...manifest, timezone: 'UTC' } }), {
    code: 'batch_conflict',
  })

  const reviewId = randomUUID()
  const futureAt = new Date(Date.now() + 48 * 3600_000).toISOString()
  const reviewPath = join(dir, 'revisao.json')
  await writeFile(
    reviewPath,
    JSON.stringify({
      ...local,
      batchId: reviewId,
      items: [
        {
          itemId,
          source: { mediaId: uploaded.mediaId },
          targets: accountIds.map((accountId) => ({ account: { accountId }, at: futureAt })),
        },
      ],
    }),
  )
  const pending = await cli(replacement.credential, ['batch', 'apply', reviewPath, '--jsonl'], 3)
  assert.equal(pending.at(-1).pendingApproval, 2)
  assert.equal(await count('jobs'), 30)
  const approve = {
    batchId: reviewId,
    targets: [{ itemId, accountId: accountIds[0] }],
    approve: true,
  }
  await assert.rejects(agent.call('batches_approve', approve, randomUUID()), {
    code: 'action_required',
  })
  await owner('batches_approve', approve)
  const reviewed = await owner('batches_approve', {
    ...approve,
    targets: [{ itemId, accountId: accountIds[1] }],
    approve: false,
  })
  const approved = reviewed.entries.find((entry: any) => entry.state === 'scheduled')
  assert.equal(
    reviewed.entries.find((entry: any) => entry.state === 'declined').publicationId,
    null,
  )
  const [record] = await db.query(
    'SELECT p.grant_id,t.requested_grant,t.approved_by,p.actor_id FROM publications p JOIN publication_batch_targets t ON t.publication_id=p.id WHERE p.id=$1',
    [approved.publicationId],
  )
  assert.equal(record.grant_id, null)
  assert.equal(record.requested_grant, replacement.id)
  assert.equal(record.actor_id, record.approved_by)
  assert.ok(record.approved_by)

  await owner('agents_revoke', { id: replacement.id })
  await db.query('UPDATE jobs SET due_at=now() WHERE publication_id=$1', [approved.publicationId])
  assert.equal(await tick(db), true)
  await db.query('UPDATE jobs SET due_at=now() WHERE publication_id=$1', [approved.publicationId])
  await tick(db)
  const confirmed = (await owner('batches_status', { batchId: reviewId })).entries.find(
    (entry: any) => entry.publicationId === approved.publicationId,
  )
  assert.equal(confirmed.state, 'confirmed')
  assert.ok(confirmed.remoteId)

  const simulatedUncertain = results[0].find(
    (row) => row.type === 'destination' && row.publicationId !== applied.publicationId,
  )
  await db.query(
    "UPDATE publications SET status='unknown',error='Confirme o resultado na rede.',error_code='unknown' WHERE id=$1",
    [simulatedUncertain.publicationId],
  )
  await db.query('DELETE FROM jobs WHERE publication_id=$1', [simulatedUncertain.publicationId])
  const finalGrant = await grant()
  const resumed = await cli(finalGrant.credential, args, 3)
  const uncertain = resumed.find((row) => row.publicationId === simulatedUncertain.publicationId)
  assert.equal(uncertain.state, 'unknown')
  assert.equal(uncertain.problems[0].action, 'verify_remote')
  assert.equal(await count('publications'), 31)
  assert.equal(await count('media'), 15)
  assert.equal(
    (
      await db.query('SELECT id FROM jobs WHERE publication_id=$1', [
        simulatedUncertain.publicationId,
      ])
    ).length,
    0,
  )
  // A standalone publication and a restricted agent use the same history as the owner's panel.
  const reader = await owner('agents_create', {
    name: 'Auditoria',
    scopes: ['read'],
    accounts: [accountIds[0]],
    days: 1,
  })
  const standalone = (
    await owner('publications_draft', {
      mediaId: confirmed.mediaId,
      targets: [{ accountId: accountIds[0] }],
    })
  ).publications[0]
  await owner('publications_schedule', {
    id: standalone.id,
    version: 1,
    timezone: 'UTC',
    at: new Date(Date.now() + 3600000).toISOString(),
  })
  const audit = new StudioClient(origin, reader.credential)
  const [listed] = await cli(reader.credential, [
    'publications',
    'list',
    '--account',
    accountIds[0],
    '--limit',
    '1',
    '--json',
  ])
  assert.equal(listed.items.length, 1)
  assert.ok(listed.summary.total > 1)
  assert.equal(listed.summary.coverage, 'selected_accounts')
  assert.ok(listed.summary.groups.some((g: any) => g.ids.includes(standalone.id)))
  const detail = await audit.call('publications_get', { id: standalone.id })
  assert.deepEqual(
    (await cli(reader.credential, ['publications', 'get', standalone.id, '--json']))[0],
    detail,
  )
  const sdk = new Client({ name: 'delivery-audit', version: '1' })
  try {
    await sdk.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [mcpPath],
        env: envFor(reader.credential),
      }),
    )
    const reply = await sdk.callTool({ name: 'publications_get', arguments: { id: standalone.id } })
    assert.deepEqual((reply.structuredContent as { result: unknown }).result, detail)
  } finally {
    await sdk.close()
  }
  await assert.rejects(audit.call('publications_list', { accountId: accountIds[1] }), {
    code: 'forbidden',
  })
})
