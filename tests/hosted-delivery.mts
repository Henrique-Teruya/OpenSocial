import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { database } from '../packages/database/index.ts'
import { initSecret, scopes } from '../packages/core/config.ts'
import { execute } from '../packages/core/operations.ts'
import { initStorage } from '../packages/storage/index.ts'

const url = process.env.DATABASE_URL
assert.equal(url, 'postgresql://rehearsal:rehearsal@db/opensocial_delivery_test')
assert.equal(process.env.ENABLE_SIMULATED, 'true')
await initSecret()
const db = await database(url)
const actor = {
  workspaceId: 'rehearsal',
  userId: 'operator',
  role: 'owner',
  scopes,
  accounts: null,
}
const mode = process.argv[2]
const call = (name: string, args: Record<string, unknown> = {}, key?: string) =>
  execute(db, actor, name, args, key)
try {
  if (mode === 'seed') {
    const until = Date.now() + 45000
    for (;;) {
      try {
        await initStorage()
        break
      } catch (e) {
        if (Date.now() >= until) throw e
        await wait(1000)
      }
    }
    await db.tx(async (q) => {
      assert.equal((await q.query('SELECT id FROM workspaces')).length, 0)
      await q.query("INSERT INTO workspaces(id,name) VALUES('rehearsal','Rehearsal')")
      await q.query("INSERT INTO members VALUES('rehearsal','operator','owner')")
      await q.query("INSERT INTO projects VALUES('project','rehearsal','Test')")
      await q.query(
        "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES('account','rehearsal','simulated','test','Rehearsal')",
      )
      await q.query(
        "INSERT INTO media(id,workspace_id,project_id,name,object_key,status,metadata) VALUES('media','rehearsal','project','video','test','ready','{}')",
      )
    })
  }
  if (mode === 'seed' || mode === 'queue') {
    const integration = await call('agents_create', { name: 'Ferramenta de ensaio' }, 'integration')
    const client = { ...actor, grantId: integration.id }
    const connection = await execute(db, client, 'agents_connection', {})
    assert.equal(connection.expiresAt, null)
    assert.equal(connection.accounts, null)
    const d = await execute(
      db,
      client,
      'publications_draft',
      { mediaId: 'media', targets: [{ accountId: 'account' }] },
      'draft-' + mode,
    )
    await execute(
      db,
      client,
      'publications_schedule',
      { id: d.publications[0].id, timezone: 'UTC', version: 1 },
      'queue-' + mode,
    )
    console.log('Scheduled', d.publications[0].id)
  } else {
    assert.ok(mode === 'first' || mode === 'verify')
    const count = mode === 'first' ? 1 : 2
    for (let i = 0; ; i++) {
      const { groups, total } = await call('publications_summary')
      assert.equal(total, count)
      if (groups.find((g: { status: string }) => g.status === 'confirmed')?.count === count) break
      if (i >= 45) throw Error('Timed out waiting for confirmed deliveries')
      await wait(1000)
    }
    const list = await call('publications_list')
    assert.equal(new Set(list.map((p: { remote_id: string }) => p.remote_id)).size, count)
    const health = await call('delivery_health')
    assert.equal(health.state, 'ready')
    assert.equal(health.storageReady, true)
    console.log('Confirmed ' + count + ' unique deliveries. Storage and dispatcher ready.')
  }
} finally {
  await db.close()
}
