import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { PGlite } from '@electric-sql/pglite'
import { hashPassword } from 'better-auth/crypto'
import { database, type Database } from '../packages/database/index.ts'
import { initSecret, seal, unseal, uid, hash } from '../packages/core/config.ts'
import { api } from '../apps/api/server.ts'

const base = 'http://localhost:3000'
const password = 'senha-persistente-de-teste-123'
const ownerId = uid(),
  studioId = uid(),
  projectId = uid(),
  accountId = uid()
let db: Database, app: ReturnType<typeof api>, dir: string, cookie: string
let clientAddress = 1

const auth = (path: string, body?: object, session = cookie) =>
  app.inject({
    remoteAddress: '127.0.0.' + clientAddress++,
    method: body ? 'POST' : 'GET',
    url: '/api/auth/' + path,
    headers: { origin: base, ...(session ? { cookie: session } : {}) },
    ...(body ? { payload: body } : {}),
  })
const rpc = (operation: string, body = {}, session = cookie, headers = {}) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/operations/' + operation,
    headers: { origin: base, cookie: session, 'idempotency-key': uid(), ...headers },
    payload: body,
  })
function success(response: { statusCode: number; body: string; json: () => any }) {
  assert.equal(response.statusCode, 200, response.body)
  return response.json()
}
function sessionCookie(response: Awaited<ReturnType<typeof auth>>) {
  success(response)
  const value = response.cookies.map((c) => c.name + '=' + c.value).join('; ')
  assert.ok(value)
  return value
}

before(async () => {
  dir = await mkdtemp(resolve(tmpdir(), 'opensocial-auth-'))
  process.env.DATA_DIR = dir
  process.env.PUBLIC_URL = base
  process.env.BILLING_MODE = 'local'
  process.env.ENABLE_SIMULATED = 'true'
  delete process.env.APP_SECRET
  delete process.env.BETTER_AUTH_API_KEY
  await initSecret()
  // Start with the schema and data of an existing installation, before organizations.
  const legacy = new PGlite(resolve(dir, 'postgres'))
  const migrations = new URL('../packages/database/', import.meta.url)
  await legacy.exec('CREATE TABLE schema_versions(version integer primary key)')
  for (const file of (await readdir(migrations))
    .filter((f) => /^\d+.*\.sql$/.test(f) && Number(f.slice(0, 3)) < 16)
    .sort()) {
    await legacy.exec(await readFile(new URL(file, migrations), 'utf8'))
    await legacy.query('INSERT INTO schema_versions VALUES($1)', [Number(file.slice(0, 3))])
  }
  await legacy.query(
    "INSERT INTO auth_user VALUES($1,'Titular','titular@example.test',false,NULL,now(),now())",
    [ownerId],
  )
  await legacy.query(
    "INSERT INTO auth_account(id,account_id,provider,user_id,password,created,updated) VALUES($1,$2,'credential',$2,$3,now(),now())",
    [uid(), ownerId, await hashPassword(password)],
  )
  await legacy.query(
    "INSERT INTO workspaces(id,name) VALUES($1,'Pessoal'),($2,'Estúdio preservado')",
    [ownerId, studioId],
  )
  await legacy.query("INSERT INTO members VALUES($1,$1,'owner'),($2,$1,'owner')", [
    ownerId,
    studioId,
  ])
  await legacy.query("INSERT INTO projects VALUES($1,$2,'Projeto preservado')", [
    projectId,
    studioId,
  ])
  await legacy.query(
    "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES($1,$2,'youtube','canal-preservado','Canal existente')",
    [accountId, studioId],
  )
  await legacy.query('INSERT INTO credentials VALUES($1,$2)', [
    accountId,
    seal({ accessToken: 'token-ficticio-preservado', refreshToken: 'refresh-ficticio' }),
  ])
  await legacy.query(
    "UPDATE workspaces SET timezone='Europe/Lisbon',integration_scopes=ARRAY['read','publish'],integration_accounts=ARRAY[$2] WHERE id=$1",
    [studioId, accountId],
  )
  await legacy.close()
  db = await database(undefined, resolve(dir, 'postgres'))
  app = api(db)
})
after(async () => {
  await app?.close()
  await db?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})

test('migração preserva a conta, organizações, funções e credenciais anteriores', async () => {
  cookie = sessionCookie(
    await auth('sign-in/email', { email: 'titular@example.test', password }, ''),
  )
  const session = success(await auth('get-session'))
  assert.equal(session.user.id, ownerId)
  assert.equal(session.session.activeOrganizationId, ownerId)
  assert.equal(session.user.lastWorkspaceId, undefined)
  const organizations = success(await auth('organization/list'))
  assert.deepEqual(new Set(organizations.map((o: any) => o.id)), new Set([ownerId, studioId]))
  success(await auth('organization/set-active', { organizationId: studioId }))
  const workspace = success(await rpc('workspace_get'))
  assert.equal(workspace.id, studioId)
  assert.equal(workspace.timezone, 'Europe/Lisbon')
  assert.deepEqual(workspace.integration_accounts, [accountId])
  assert.deepEqual(workspace.integration_scopes, ['read', 'publish'])
  assert.equal(success(await rpc('accounts_list'))[0].id, accountId)
  assert.equal(success(await rpc('projects_list'))[0].id, projectId)
  assert.deepEqual(
    unseal(
      (await db.query('SELECT sealed FROM credentials WHERE account_id=$1', [accountId]))[0].sealed,
    ),
    {
      accessToken: 'token-ficticio-preservado',
      refreshToken: 'refresh-ficticio',
    },
  )
  assert.equal(
    (await db.query('SELECT last_workspace_id FROM auth_user WHERE id=$1', [ownerId]))[0]
      .last_workspace_id,
    studioId,
  )
})

test('logout, novo login e reinício restauram o estúdio e suas contas sem recriar dados', async () => {
  success(await auth('sign-out', {}))
  assert.equal((await rpc('workspace_get')).statusCode, 401)
  cookie = sessionCookie(
    await auth('sign-in/email', { email: 'titular@example.test', password }, ''),
  )
  assert.equal(success(await rpc('workspace_get')).id, studioId)
  await app.close()
  await db.close()
  await initSecret()
  db = await database(undefined, resolve(dir, 'postgres'))
  app = api(db)
  assert.equal(success(await rpc('workspace_get')).id, studioId)
  assert.equal(success(await rpc('accounts_list'))[0].id, accountId)
  assert.equal(success(await auth('get-session')).session.activeOrganizationId, studioId)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM workspaces'))[0].n, 2)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth_user'))[0].n, 1)
  assert.equal(
    unseal(
      (await db.query('SELECT sealed FROM credentials WHERE account_id=$1', [accountId]))[0].sealed,
    ).refreshToken,
    'refresh-ficticio',
  )
})

test('cadastro isolado, senha incorreta, sessão expirada e origem não autorizada', async () => {
  const forged = await auth(
    'sign-up/email',
    { name: 'Outra pessoa', email: 'outra@example.test', password, lastWorkspaceId: studioId },
    '',
  )
  assert.equal(forged.statusCode, 400)
  const signup = await auth(
    'sign-up/email',
    {
      name: 'Outra pessoa',
      email: 'outra@example.test',
      password,
    },
    '',
  )
  const otherCookie = sessionCookie(signup),
    otherId = signup.json().user.id
  assert.equal(success(await rpc('workspace_get', {}, otherCookie)).id, otherId)
  assert.deepEqual(success(await rpc('accounts_list', {}, otherCookie)), [])
  assert.equal(success(await auth('organization/list', undefined, otherCookie)).length, 1)
  assert.notEqual(
    (await auth('organization/set-active', { organizationId: studioId }, otherCookie)).statusCode,
    200,
  )
  assert.equal(
    (await rpc('accounts_list', {}, otherCookie, { 'x-workspace-id': studioId })).statusCode,
    404,
  )
  assert.equal(
    (
      await auth(
        'sign-in/email',
        { email: 'titular@example.test', password: 'senha-incorreta' },
        '',
      )
    ).statusCode,
    401,
  )
  const csrf = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-out',
    headers: { origin: 'https://outro.example', cookie },
    payload: {},
  })
  assert.equal(csrf.statusCode, 403)
  await db.query("UPDATE auth_session SET expires=now()-interval '1 second' WHERE user_id=$1", [
    otherId,
  ])
  assert.equal((await rpc('workspace_get', {}, otherCookie)).statusCode, 401)
  const relogin = sessionCookie(
    await auth('sign-in/email', { email: 'outra@example.test', password }, ''),
  )
  assert.equal(success(await rpc('workspace_get', {}, relogin)).id, otherId)
  assert.equal(success(await rpc('workspace_get')).id, studioId)
})

test('organizações criadas e editadas pelo Better Auth usam os mesmos workspaces do estúdio', async () => {
  const created = success(
    await auth('organization/create', { name: 'Organização nova', slug: 'nova' }),
  )
  assert.equal(success(await rpc('workspace_get')).id, created.id)
  assert.equal(success(await rpc('projects_list'))[0].name, 'Principal')
  success(
    await auth('organization/update', {
      organizationId: created.id,
      data: { name: 'Organização renomeada' },
    }),
  )
  assert.equal(success(await rpc('workspace_get')).name, 'Organização renomeada')
  success(await rpc('workspace_update', { name: 'Nome pelo estúdio', timezone: 'UTC' }))
  assert.equal(success(await auth('organization/get-full-organization')).name, 'Nome pelo estúdio')
  const legacy = success(
    await rpc('workspace_create', { name: 'Workspace pela API', timezone: 'UTC' }),
  )
  assert.ok(success(await auth('organization/list')).some((o: any) => o.id === legacy.id))
  success(await auth('organization/set-active', { organizationId: studioId }))
})

test('convites anteriores continuam válidos e remoção pelo Better Auth revoga delegações', async () => {
  const signup = await auth(
    'sign-up/email',
    { name: 'Editora', email: 'editora@example.test', password },
    '',
  )
  const editorCookie = sessionCookie(signup),
    editorId = signup.json().user.id
  const invitation = success(
    await rpc('members_set', { email: 'editora@example.test', role: 'editor' }),
  )
  const invitationToken = new URL(invitation.inviteUrl).searchParams.get('invite')!
  success(await rpc('members_accept', { invitation: invitationToken }, editorCookie))
  success(await auth('organization/set-active', { organizationId: studioId }, editorCookie))
  const full = success(await auth('organization/get-full-organization'))
  const editor = full.members.find((m: any) => m.userId === editorId)
  assert.equal(editor.role, 'editor')
  assert.notEqual(
    (
      await auth(
        'organization/update',
        { organizationId: studioId, data: { name: 'Sem permissão' } },
        editorCookie,
      )
    ).statusCode,
    200,
  )
  success(
    await auth('organization/update-member-role', {
      organizationId: studioId,
      memberId: editor.id,
      role: 'viewer',
    }),
  )
  assert.equal(success(await rpc('workspace_get', {}, editorCookie)).role, 'viewer')
  assert.equal(
    (await rpc('projects_create', { name: 'Sem permissão' }, editorCookie)).statusCode,
    403,
  )
  const credential = 'os_' + 'a'.repeat(40),
    grantId = uid()
  await db.query(
    "INSERT INTO grants(id,workspace_id,user_id,name,digest,scopes) VALUES($1,$2,$3,'Delegação anterior',$4,ARRAY['read'])",
    [grantId, studioId, editorId, hash(credential)],
  )
  success(
    await auth('organization/remove-member', {
      organizationId: studioId,
      memberIdOrEmail: editor.id,
    }),
  )
  assert.equal(
    (await db.query('SELECT revoked FROM grants WHERE id=$1', [grantId]))[0].revoked,
    true,
  )
  assert.equal(success(await rpc('workspace_get', {}, editorCookie)).id, editorId)
  assert.notEqual(
    (await auth('organization/set-active', { organizationId: studioId }, editorCookie)).statusCode,
    200,
  )
  assert.equal(
    (await rpc('workspace_get', {}, '', { authorization: 'Bearer ' + credential })).statusCode,
    401,
  )
})

test('convites de organização respeitam o destinatário e as funções do OpenSocial', async () => {
  const editorCookie = sessionCookie(
    await auth('sign-in/email', { email: 'editora@example.test', password }, ''),
  )
  const invite = success(
    await auth('organization/invite-member', {
      organizationId: studioId,
      email: 'editora@example.test',
      role: 'editor',
    }),
  )
  assert.notEqual(
    (await auth('organization/accept-invitation', { invitationId: invite.id })).statusCode,
    200,
  )
  success(await auth('organization/accept-invitation', { invitationId: invite.id }, editorCookie))
  success(await auth('organization/set-active', { organizationId: studioId }, editorCookie))
  assert.equal(success(await rpc('workspace_get', {}, editorCookie)).role, 'editor')
  assert.notEqual(
    (
      await auth('organization/invite-member', {
        organizationId: studioId,
        email: 'outra@example.test',
        role: 'owner',
      })
    ).statusCode,
    200,
  )
})
