import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { database, type Database } from '../packages/database/index.ts'
import { initSecret, scopes, uid } from '../packages/core/config.ts'
import { execute } from '../packages/core/operations.ts'
import { startWorker, tick } from '../apps/worker/engine.ts'

test(
  'restauração recupera 100 destinos e retoma uma entrega com checkpoint',
  // Includes provisioning 100 destinations and copying a complete database before timing recovery.
  { timeout: 240000 },
  async () => {
    const dir = await mkdtemp(resolve(tmpdir(), 'opensocial-recovery-'))
    process.env.DATA_DIR = dir
    process.env.ENABLE_SIMULATED = 'true'
    delete process.env.REDIS_URL
    const user = uid(),
      w = uid(),
      project = uid(),
      acct = uid(),
      media = uid(),
      actor = { workspaceId: w, userId: user, role: 'owner', scopes, accounts: null }
    await initSecret()
    let db: Database | undefined, stop: (() => Promise<void>) | undefined
    try {
      db = await database(undefined, resolve(dir, 'original'))
      await db.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [w, 'Carga'])
      await db.query("INSERT INTO members VALUES($1,$2,'owner')", [w, user])
      await db.query('INSERT INTO projects VALUES($1,$2,$3)', [project, w, 'Projetos'])
      await db.query(
        "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES($1,$2,'simulated','test','Ensaio')",
        [acct, w],
      )
      await db.query(
        "INSERT INTO media(id,workspace_id,project_id,name,object_key,status,metadata) VALUES($1,$2,$3,'Ensaio','fake','ready','{}')",
        [media, w, project],
      )
      for (let i = 0; i < 100; i++) {
        const d = await execute(
          db,
          actor,
          'publications_draft',
          { mediaId: media, targets: [{ accountId: acct }] },
          'draft-' + i,
        )
        await execute(
          db,
          actor,
          'publications_schedule',
          { id: d.publications[0].id, version: 1, timezone: 'UTC' },
          'schedule-' + i,
        )
      }
      await tick(db)
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM publications WHERE status='processing'"))[0]
          .n,
        1,
      )
      await db.close()
      db = undefined
      await cp(resolve(dir, 'original'), resolve(dir, 'restored'), { recursive: true })
      db = await database(undefined, resolve(dir, 'restored'))
      const start = Date.now()
      stop = await startWorker(db)
      let confirmed = 0
      while (Date.now() - start < 60000) {
        confirmed = (
          await db.query("SELECT count(*)::int AS n FROM publications WHERE status='confirmed'")
        )[0].n
        if (confirmed === 100) break
        await new Promise((r) => setTimeout(r, 125))
      }
      assert.equal(confirmed, 100)
      const ids = await db.query(
        "SELECT count(DISTINCT remote_id)::int AS n FROM publications WHERE status='confirmed'",
      )
      assert.equal(ids[0].n, 100)
      const dispatched = (await db.query('SELECT sent_at FROM publications ORDER BY sent_at')).map(
        (p) => Math.max(0, +new Date(p.sent_at) - start),
      )
      const p95 = dispatched[94]
      assert.ok(p95 <= 60000)
      console.log(
        'Recuperação local: 100 destinos, p95 de despacho após restauração = ' + p95 + ' ms.',
      )
    } finally {
      if (stop) await stop()
      if (db) await db.close()
      await rm(dir, { recursive: true, force: true })
    }
  },
)
