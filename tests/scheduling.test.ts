import test from 'node:test'
import assert from 'node:assert/strict'
import { database } from '../packages/database/index.ts'
import { execute } from '../packages/core/operations.ts'
import { initSecret, uid, scopes } from '../packages/core/config.ts'
import { postOne } from '../apps/cli/post.ts'
import { StudioClient } from '../apps/cli/client.ts'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('sugestões por conta respeitam o fuso, a fonte, o calendário e a confirmação do CLI', async (t) => {
  process.env.APP_SECRET = 'teste-de-sugestoes-de-horario-sem-credenciais'
  process.env.ENABLE_SIMULATED = 'true'
  await initSecret()
  const db = await database()
  t.after(() => db.close())
  const actor = { workspaceId: 'w', userId: 'u', role: 'owner', scopes, accounts: null }
  const call = (op: string, args: Record<string, unknown> = {}, key?: string) =>
    execute(db, actor, op, args, key ?? uid())
  await db.query("INSERT INTO workspaces(id,name) VALUES('w','Workspace')")
  await db.query("INSERT INTO members VALUES('w','u','owner')")
  await db.query("INSERT INTO projects VALUES('p','w','Project')")
  await db.query(
    "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES('a','w','simulated','r','A')",
  )
  await db.query(
    "INSERT INTO media(id,workspace_id,project_id,name,status,object_key,metadata) VALUES('m','w','p','video','ready','file','{}')",
  )
  const timezone = 'Asia/Kathmandu'
  const args = { accountId: 'a', timezone }
  const suggest = () => call('publications_suggest_time', args)
  let slot = await suggest()
  assert.equal(slot.source, 'estimate')
  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso))
  assert.equal(time(slot.at), '18:00')
  await call('accounts_set_publishing_windows', { accountId: 'a', windows: ['10:37'] })
  slot = await suggest()
  assert.equal(slot.source, 'preferences')
  const later = await call('publications_suggest_time', { ...args, after: slot.at })
  assert.ok(Date.parse(later.at) > Date.parse(slot.at))
  assert.equal(time(later.at), '10:37')
  assert.equal(time(slot.at), '10:37')
  await assert.rejects(
    call('accounts_set_publishing_windows', { accountId: 'a', windows: ['24:91'] }),
  )
  const dir = await mkdtemp(join(tmpdir(), 'single-publish-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'post.json')
  await writeFile(
    path,
    JSON.stringify({
      mediaId: 'm',
      target: { accountId: 'a' },
      timezone,
      caption: 'Teste',
      hashtags: ['teste'],
    }),
  )
  const client = new StudioClient('http://localhost:3000')
  client.call = call
  const preview = await postOne(client, path, false)
  assert.equal(preview.mode, 'best')
  assert.equal(preview.at, slot.at)
  assert.equal((await db.query('SELECT id FROM publications')).length, 0)
  const scheduled = await postOne(client, path, true, preview.requestKey, preview.at)
  assert.equal(scheduled.due_at, slot.at)
  assert.deepEqual(await postOne(client, path, true, preview.requestKey, preview.at), scheduled)
  assert.notEqual((await suggest()).at, slot.at)
  await assert.rejects(postOne(client, path, true, uid(), slot.at), { code: 'slot_taken' })
  await call('accounts_set_publishing_windows', { accountId: 'a', windows: [] })
  await db.query(
    "UPDATE social_accounts SET platform='instagram',scopes=ARRAY['instagram_business_manage_insights'] WHERE id='a'",
  )
  await db.query("INSERT INTO metrics VALUES('instagram','views',1,'count')")
  for (let d = 0; d < 3; d++) {
    const when = 'now()::date - ' + (d + 2) + " + time '12:00'"
    const group = uid(),
      id = uid()
    await db.query(
      "INSERT INTO publication_groups(id,workspace_id,project_id,media_id,caption,hashtags) VALUES($1,'w','p','m','','{}')",
      [group],
    )
    await db.query(
      "INSERT INTO publications(id,workspace_id,group_id,account_id,payload,status,confirmed_at) VALUES($1,'w',$2,'a','{}','confirmed'," +
        when +
        ')',
      [id, group],
    )
    await db.query(
      "INSERT INTO snapshots(id,publication_id,slot,platform,metric,value,availability,period,observed_at) VALUES($1,$2,'24h','instagram','views',25,'available','lifetime',(" +
        when +
        ")+interval '24 hours')",
      [uid(), id],
    )
  }
  const history = await suggest()
  assert.equal(history.source, 'history')
  assert.equal(history.sampleSize, 3)
  await db.query("UPDATE social_accounts SET platform='youtube' WHERE id='a'")
  assert.equal((await suggest()).source, 'estimate')
  await assert.rejects(execute(db, { ...actor, accounts: [] }, 'publications_suggest_time', args), {
    code: 'forbidden',
  })
})
