import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'
import assert from 'node:assert/strict'
import { database } from '../packages/database/index.ts'
import { execute } from '../packages/core/operations.ts'
import { uid, scopes, initSecret, seal } from '../packages/core/config.ts'
import { tick } from '../apps/worker/engine.ts'
import { advance, ProviderError } from '../packages/integrations/index.ts'
import { probeMedia } from '../packages/storage/index.ts'

test('entrega distingue falha local, limite, rejeição e resposta perdida, com recuperação auditada', async (t) => {
  process.env.APP_SECRET = 'teste-de-entrega-local-sem-credenciais-reais'
  process.env.ENABLE_SIMULATED = 'true'
  await initSecret()
  const db = await database()
  t.after(() => db.close())
  const w = uid(),
    u = uid(),
    account = uid(),
    project = uid(),
    media = uid()
  const actor = { workspaceId: w, userId: u, role: 'owner', scopes, accounts: null }
  await db.query('INSERT INTO workspaces(id,name) VALUES($1,$1)', [w])
  await db.query("INSERT INTO members VALUES($1,$2,'owner')", [w, u])
  await db.query('INSERT INTO projects VALUES($1,$2,$1)', [project, w])
  await db.query(
    "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES($1,$2,'simulated',$1,'Ensaio')",
    [account, w],
  )
  await db.query(
    "INSERT INTO media(id,workspace_id,project_id,name,object_key,status,metadata) VALUES($1,$2,$3,'ensaio','teste','ready','{}')",
    [media, w, project],
  )
  const call = (name: string, args: Record<string, unknown> = {}) =>
    execute(db, actor, name, args, uid())
  const create = async () => {
    const draft = await call('publications_draft', {
      mediaId: media,
      targets: [{ accountId: account }],
    })
    const id = draft.publications[0].id
    await call('publications_schedule', { id, version: 1, timezone: 'UTC' })
    return id as string
  }
  const get = (id: string) => call('publications_get', { id })
  const due = (id: string) =>
    db.query("UPDATE jobs SET due_at=now() WHERE kind='publish' AND publication_id=$1", [id])
  const local = await create()
  await tick(db, {
    advance,
    probe: async () => {
      throw Error('sensitive storage URL')
    },
  })
  let detail = await get(local)
  assert.equal(detail.remote_started, false)
  assert.ok(detail.diagnosis.nextAt)
  assert.equal(detail.diagnosis.cause, 'storage_read_failed')
  assert.ok(!JSON.stringify(detail).includes('sensitive'))
  await db.query('UPDATE jobs SET retries=5,due_at=now() WHERE publication_id=$1', [local])
  await tick(db, {
    advance,
    probe: async () => {
      throw Error('sensitive')
    },
  })
  detail = await get(local)
  assert.equal(detail.diagnosis.canRetry, true)
  assert.equal(detail.diagnosis.stage, 'file_read')
  await call('publications_schedule', { id: local, version: detail.version, timezone: 'UTC' })
  await tick(db)
  await due(local)
  await tick(db)
  detail = await get(local)
  assert.equal(detail.status, 'confirmed')
  assert.equal(
    new Set(detail.attempts.filter((v: any) => v.state === 'claimed').map((v: any) => v.attempt_id))
      .size,
    4,
  )

  const lost = await create()
  await tick(db, {
    probe: probeMedia,
    advance: async (_a, _p, _m, _token, _save, before) => {
      await before!()
      throw Error('lost response')
    },
  })
  detail = await get(lost)
  assert.equal(detail.diagnosis.action, 'verify_remote')
  assert.equal(detail.first_request_at !== null, true)
  await assert.rejects(call('publications_reconcile', { id: lost }), { code: 'action_required' })
  const args = {
    id: lost,
    version: detail.version,
    decision: 'retry_absent',
    confirm: true,
    timezone: 'UTC',
  }
  const receipt = seal({
    type: 'remote_post',
    workspace: w,
    account: 'another',
    remote: 'xyz',
    expires: Date.now() + 10000,
  })
  await assert.rejects(call('publications_review', { ...args, decision: 'link', receipt }), {
    code: 'invalid_receipt',
  })
  assert.equal((await call('publications_review', args)).id, lost)
  await tick(db)
  await due(lost)
  await tick(db)
  detail = await get(lost)
  assert.ok(detail.attempts.some((v: any) => v.state === 'owner_verified_absence'))
  const rejected = await create()
  await tick(db, {
    probe: probeMedia,
    advance: async (_a, _p, _m, _t, _s, before) => {
      await before!()
      throw new ProviderError(422, 0, 'invalid_format', 'trace-123')
    },
  })
  detail = await get(rejected)
  assert.equal(detail.status, 'failed')
  assert.ok(
    detail.attempts.some(
      (v: any) =>
        v.http_status === 422 && v.support_id === 'trace-123' && v.code === 'invalid_format',
    ),
  )
  assert.equal(detail.diagnosis.action, 'correct_publication')
  assert.equal(
    (
      await call('publications_review', {
        id: rejected,
        version: detail.version,
        timezone: 'UTC',
        decision: 'revise',
        confirm: true,
      })
    ).status,
    'draft',
  )
  const limited = await create()
  await tick(db, {
    probe: probeMedia,
    advance: async () => {
      throw new ProviderError(429, 60000)
    },
  })
  assert.ok(Date.parse((await get(limited)).diagnosis.nextAt) >= Date.now() + 59000)
  await db.query('DELETE FROM provider_limits')
  await db.query("DELETE FROM jobs WHERE kind='publish' AND publication_id=$1", [limited])

  await db.query("UPDATE publications SET status='cancelled' WHERE id=$1", [limited])
  const backlog = await create()
  await db.query("UPDATE publications SET due_at=now()-interval '9 minutes' WHERE id=$1", [backlog])
  await db.query("UPDATE jobs SET due_at=now()-interval '9 minutes' WHERE publication_id=$1", [
    backlog,
  ])
  assert.ok((await call('delivery_health')).oldestDelaySeconds >= 540)
  await tick(db)
  assert.equal((await get(backlog)).error_code, 'backlog_review')
  const obsolete = await create()
  await db.query("UPDATE publications SET status='sending',remote_started=true WHERE id=$1", [
    obsolete,
  ])
  await db.query(
    "UPDATE jobs SET lease_id='expired',lease_until=now()-interval '1 minute' WHERE publication_id=$1",
    [obsolete],
  )
  await tick(db)
  assert.equal((await get(obsolete)).error_code, 'lease_lost')
  assert.equal(
    (
      await call('accounts_remote_posts', {
        accountId: account,
        from: '2020-01-01T00:00:00Z',
        to: '2030-01-01T00:00:00Z',
      })
    ).state,
    'unsupported',
  )
  const old = await get(obsolete)
  const evidence = seal({
    type: 'remote_post',
    workspace: w,
    account,
    remote: 'existing-post',
    url: null,
    expires: Date.now() + 60000,
  })
  await call('publications_review', {
    id: obsolete,
    version: old.version,
    decision: 'link',
    confirm: true,
    timezone: 'UTC',
    receipt: evidence,
  })
  assert.equal((await get(obsolete)).remote_id, 'existing-post')
  const interrupted = await create()
  await db.query(
    "UPDATE publications SET status='unknown',remote_started=true,checkpoint=$2 WHERE id=$1",
    [interrupted, JSON.stringify(seal({ id: 'same-at-provider' }))],
  )
  await db.query('DELETE FROM jobs WHERE publication_id=$1', [interrupted])
  assert.equal((await get(interrupted)).diagnosis.canReconcile, true)
  await call('publications_reconcile', { id: interrupted })
  await tick(db)
  assert.equal((await get(interrupted)).remote_id, 'same-at-provider')
  const batch = uid()
  await db.query(
    "INSERT INTO publication_batches(workspace_id,id,project_id,fingerprint,created_by) VALUES($1,$2,$3,'test',$4)",
    [w, batch, project, u],
  )
  const original = Date.now() - 7200000
  const ids = []
  for (let i = 0; i < 3; i++) {
    const id = await create(),
      when = new Date(original + i * 2400000),
      item = 'v' + i
    ids.push(id)
    await db.query(
      "INSERT INTO publication_batch_items(workspace_id,batch_id,id,source,media_id) VALUES($1,$2,$3,'{}',$4)",
      [w, batch, item, media],
    )
    await db.query(
      "INSERT INTO publication_batch_targets(workspace_id,batch_id,item_id,account_id,payload,due_at,timezone,publication_id) VALUES($1,$2,$3,$4,'{}',$5,'UTC',$6)",
      [w, batch, item, account, when, id],
    )
    await db.query('UPDATE publications SET original_due_at=$2,due_at=$2 WHERE id=$1', [id, when])
    await db.query('UPDATE jobs SET due_at=$2 WHERE publication_id=$1', [id, when])
  }
  for (const id of ids) await tick(db)
  const delayed = await Promise.all(ids.map(get))
  for (let i = 0; i < 3; i++) {
    assert.equal(delayed[i].diagnosis.originalDueAt, new Date(original + i * 2400000).toISOString())
    assert.equal(delayed[i].due_at, delayed[i].diagnosis.originalDueAt)
    assert.equal(delayed[i].status, 'action_required')
    assert.equal(delayed[i].error_code, 'backlog_review')
    assert.equal(delayed[i].diagnosis.canRetry, true)
  }
  await call('publications_schedule', { id: ids[0], version: delayed[0].version, timezone: 'UTC' })
  await tick(db)
  assert.equal((await get(ids[0])).status, 'processing')
  await due(ids[0])
  await tick(db)

  const channel = uid()
  await db.query(
    "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name,scopes) VALUES($1,$2,'youtube','canal','Canal',ARRAY['https://www.googleapis.com/auth/youtube.upload'])",
    [channel, w],
  )
  await db.query('INSERT INTO credentials VALUES($1,$2)', [
    channel,
    seal({ access_token: 'ficticio', expires: Date.now() + 3600000 }),
  ])
  async function youtubePost(title: string) {
    const draft = await call('publications_draft', {
      mediaId: media,
      targets: [{ accountId: channel, title, visibility: 'public', madeForKids: false }],
    })
    const id = draft.publications[0].id
    await call('publications_schedule', { id, version: 1, timezone: 'UTC' })
    return id
  }
  const first = await youtubePost('Primeiro vídeo')
  const second = await youtubePost('Segundo vídeo')
  await tick(db, {
    probe: async () => {},
    advance: async (_a, _p, _m, _t, _s, before) => {
      await before!()
      throw new ProviderError(400, 0, 'uploadLimitExceeded')
    },
  })
  const firstDetail = await get(first)
  assert.equal(firstDetail.status, 'scheduled')
  assert.equal(firstDetail.error_code, 'youtube_upload_limit')
  assert.equal(firstDetail.remote_started, false)
  assert.ok(
    firstDetail.attempts.some(
      (attempt: any) => attempt.code === 'uploadLimitExceeded' && attempt.http_status === 400,
    ),
  )
  assert.ok(Date.parse(firstDetail.diagnosis.nextAt) > Date.now() + 3500000)
  const secondDetail = await get(second)
  assert.equal(secondDetail.status, 'scheduled')
  assert.equal(secondDetail.diagnosis.nextAt, firstDetail.diagnosis.nextAt)
  assert.equal(await tick(db), false)
})

test('migração preserva a grade antiga e não atribui uma causa ao histórico sem evidência', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-pre-delivery-'))
  try {
    const pg = new PGlite(dir)
    try {
      const folder = new URL('../packages/database/', import.meta.url)
      for (const name of (await readdir(folder))
        .filter((n) => /^00[1-9]-.+\.sql$/.test(n))
        .sort()) {
        await pg.exec(await readFile(new URL(name, folder), 'utf8'))
      }
      await pg.exec(`CREATE TABLE schema_versions(version integer PRIMARY KEY);
     INSERT INTO schema_versions SELECT generate_series(1,9);
     INSERT INTO workspaces(id,name) VALUES('w','workspace');
     INSERT INTO members VALUES('w','u','owner');
     INSERT INTO projects VALUES('project','w','prod');
     INSERT INTO grants(id,workspace_id,user_id,name,digest,scopes,accounts,expires_at) VALUES
       ('old-key','w','u','audit','digest','{read}','{a}','2020-01-01T00:00Z');
     INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES('a','w','simulated','ref','conta');
     INSERT INTO media(id,workspace_id,project_id,name,object_key,status) VALUES('m','w','project','clip','key','ready');
     INSERT INTO publication_groups(id,workspace_id,media_id,project_id,caption,hashtags) VALUES ('old','w','m','project','','{}'),('future','w','m','project','','{}');
     INSERT INTO publications(id,workspace_id,group_id,account_id,payload,status,due_at,error_code) VALUES ('legacy','w','old','a','{"caption":"original"}','unknown','2026-11-24 12:00Z','unknown'),('queued','w','future','a','{"caption":"fila"}','scheduled','2030-01-01 12:00Z',null);
     INSERT INTO jobs(id,publication_id,kind,due_at) VALUES('queued:publish','queued','publish','2030-01-01 12:00Z');`)
    } finally {
      await pg.close()
    }
    const db = await database(undefined, dir)
    try {
      const actor = { workspaceId: 'w', userId: 'u', accounts: null, role: 'owner', scopes }
      const old = await execute(db, actor, 'publications_get', { id: 'legacy' })
      assert.equal(old.status, 'unknown')
      assert.equal(old.diagnosis.cause, null)
      assert.equal(old.diagnosis.action, 'verify_remote')
      assert.equal(old.payload.caption, 'original')
      assert.deepEqual(
        await db.query("SELECT accounts,scopes,active FROM effective_grants WHERE id='old-key'"),
        [{ accounts: ['a'], scopes: ['read'], active: false }],
      )
      const queued = await execute(db, actor, 'publications_get', { id: 'queued' })
      assert.equal(queued.diagnosis.originalDueAt, '2030-01-01T12:00:00.000Z')
      assert.equal(queued.diagnosis.nextAt, queued.diagnosis.originalDueAt)
      assert.deepEqual(await db.query('SELECT publication_id FROM jobs'), [
        { publication_id: 'queued' },
      ])
    } finally {
      await db.close()
    }
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
})
