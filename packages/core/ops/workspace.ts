import { brokerEnabled } from '../../integrations/broker-client.ts'
import { studioScopes } from '../access.ts'
import { z } from 'zod'
import { define, id, name, zone, page, memberOnly } from '../catalog.ts'
import { uid, one, token, hash, origin, Fault, scopes, type Actor } from '../config.ts'
import {
  callbackAllowed,
  configured,
  socialCallback,
  tiktokPosting,
} from '../../integrations/index.ts'
import type { Sql } from '../../database/index.ts'
import { billingMode } from '../subscriptions.ts'
define(
  'workspace_get',
  'Consultar workspace, capacidades e identidade atual.',
  'read',
  false,
  {},
  async ({ q, a, w }) => ({
    ...(await one(
      q,
      a.role === 'owner' && !a.grantId
        ? 'SELECT id,name,timezone,integration_scopes,integration_accounts FROM workspaces WHERE id=$1'
        : 'SELECT id,name,timezone FROM workspaces WHERE id=$1',
      [w],
    )),
    role: a.role,
    managed: billingMode() !== 'local',
    scopes: a.scopes,
    accounts: a.accounts,
    grantId: a.grantId || null,
    platforms: await Promise.all(
      ['youtube', 'instagram', 'simulated', 'tiktok', 'x'].map(async (platform) => {
        const own =
          configured(platform) ||
          (billingMode() === 'local' &&
            (
              await q.query('SELECT 1 FROM social_apps WHERE workspace_id=$1 AND platform=$2', [
                w,
                platform,
              ])
            ).length > 0)
        const managed = !own && brokerEnabled(platform)
        const active = own || managed
        const allowed = managed || platform === 'simulated' || callbackAllowed(platform)
        return {
          platform,
          configured: active,
          ready: active && allowed,
          callbackAllowed: allowed,
          callback: socialCallback(platform),
          ...(platform === 'tiktok' && { posting: tiktokPosting() }),
        }
      }),
    ),
  }),
)
define(
  'profile_get',
  'Consultar o perfil da identidade atual.',
  'read',
  false,
  {},
  async ({ q, a }) => one(q, 'SELECT id,name FROM auth_user WHERE id=$1', [a.userId]),
)
define(
  'profile_update',
  'Atualizar o nome do perfil do titular.',
  'admin',
  true,
  { name },
  async ({ q, a }, i) => {
    memberOnly(a)
    return one(q, 'UPDATE auth_user SET name=$2,updated=now() WHERE id=$1 RETURNING id,name', [
      a.userId,
      i.name,
    ])
  },
)
define(
  'workspace_update',
  'Alterar nome e fuso do workspace.',
  'admin',
  true,
  { name, timezone: zone },
  async ({ q, w }, i) =>
    one(q, 'UPDATE workspaces SET name=$2,timezone=$3 WHERE id=$1 RETURNING *', [
      w,
      i.name,
      i.timezone,
    ]),
)
define('workspace_list', 'Listar workspaces acessíveis.', 'read', false, {}, async ({ q, a, w }) =>
  q.query(
    'SELECT w.id,w.name,w.timezone,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=$1 AND ($2::text IS NULL OR w.id=$2) ORDER BY w.name',
    [a.userId, a.grantId ? w : null],
  ),
)
define(
  'workspace_create',
  'Criar workspace com projeto inicial.',
  'admin',
  true,
  { name, timezone: zone },
  async ({ q, a }, i) => {
    memberOnly(a)
    const w = uid()
    await q.query('INSERT INTO workspaces VALUES($1,$2,$3)', [w, i.name, i.timezone])
    await q.query("INSERT INTO members VALUES($1,$2,'owner')", [w, a.userId])
    await q.query('INSERT INTO projects VALUES($1,$2,$3)', [uid(), w, 'Principal'])
    return { id: w }
  },
)
define('members_list', 'Consultar membros e funções.', 'admin', false, {}, async ({ q, w }) =>
  q.query(
    'SELECT m.user_id,m.role,u.name,u.email FROM members m JOIN auth_user u ON m.user_id=u.id WHERE workspace_id=$1 ORDER BY u.name',
    [w],
  ),
)
define(
  'members_set',
  'Preparar convite privado para usuário cadastrado ou alterar a função de um membro.',
  'admin',
  true,
  { email: z.email(), role: z.enum(['editor', 'viewer']) },
  async ({ q, w }, i) => {
    const u = await one(q, 'SELECT id FROM auth_user WHERE lower(email)=lower($1)', [i.email])
    const existing = (
      await q.query('SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [w, u.id])
    )[0]
    if (existing) {
      if (existing.role === 'owner')
        throw new Fault('forbidden', 'O proprietário mantém a administração do workspace.', 403)
      return one(
        q,
        'UPDATE members SET role=$3 WHERE workspace_id=$1 AND user_id=$2 RETURNING user_id,role',
        [w, u.id, i.role],
      )
    }
    const secret = token()
    const invite = await one(
      q,
      "INSERT INTO member_invitations VALUES($1,$2,$3,$4,$5,now()+interval '48 hours') ON CONFLICT(workspace_id,recipient_id) DO UPDATE SET role=excluded.role,digest=excluded.digest,expires_at=excluded.expires_at RETURNING id",
      [uid(), w, u.id, i.role, hash(secret)],
    )
    return { id: invite.id, status: 'invited', inviteUrl: origin() + '/?invite=' + secret }
  },
)
define(
  'members_accept',
  'Aceitar convite privado no workspace com a conta destinatária.',
  'read',
  true,
  { invitation: z.string().min(32).max(128) },
  async ({ q, a }, i) => {
    memberOnly(a)
    const invitation = await one(
      q,
      'DELETE FROM member_invitations WHERE digest=$1 AND recipient_id=$2 AND expires_at>now() RETURNING workspace_id,role',
      [hash(i.invitation), a.userId],
    )
    await q.query('INSERT INTO members VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [
      invitation.workspace_id,
      a.userId,
      invitation.role,
    ])
    return { workspaceId: invitation.workspace_id }
  },
)
define(
  'members_remove',
  'Remover membro e revogar suas delegações no workspace.',
  'admin',
  true,
  { userId: id },
  async ({ q, w }, i) => {
    const member = await one(
      q,
      "DELETE FROM members WHERE workspace_id=$1 AND user_id=$2 AND role<>'owner' RETURNING user_id",
      [w, i.userId],
    )
    await q.query('UPDATE grants SET revoked=true WHERE workspace_id=$1 AND user_id=$2', [
      w,
      i.userId,
    ])
    return member
  },
)
define('projects_list', 'Listar projetos editoriais.', 'read', false, {}, async ({ q, w }) =>
  q.query('SELECT id,name FROM projects WHERE workspace_id=$1 ORDER BY name,id', [w]),
)
define(
  'projects_create',
  'Criar projeto editorial.',
  'projects',
  true,
  { name },
  async ({ q, w }, i) =>
    one(q, 'INSERT INTO projects VALUES($1,$2,$3) RETURNING id,name', [uid(), w, i.name]),
)
define(
  'projects_update',
  'Renomear projeto.',
  'projects',
  true,
  { id, name },
  async ({ q, w }, i) =>
    one(q, 'UPDATE projects SET name=$3 WHERE workspace_id=$1 AND id=$2 RETURNING id,name', [
      w,
      i.id,
      i.name,
    ]),
)
define(
  'workspace_integration_limits',
  'Definir os limites opcionais das ferramentas conectadas ao estúdio.',
  'admin',
  true,
  {
    scopes: z.array(z.enum(scopes)).max(scopes.length).nullable(),
    accounts: z.array(id).nullable(),
  },
  async ({ q, a, w }, i) => {
    memberOnly(a)
    if (i.accounts?.length) {
      const rows = await q.query(
        'SELECT id FROM social_accounts WHERE workspace_id=$1 AND id=ANY($2::text[])',
        [w, i.accounts],
      )
      if (rows.length !== new Set(i.accounts).size)
        throw new Fault('invalid_account', 'Escolha contas deste estúdio.')
    }
    return one(
      q,
      'UPDATE workspaces SET integration_scopes=$2,integration_accounts=$3 WHERE id=$1 RETURNING id,integration_scopes,integration_accounts',
      [w, i.scopes, i.accounts],
    )
  },
)
define(
  'agents_list',
  'Consultar delegações, escopos e expiração.',
  'admin',
  false,
  {},
  async ({ q, w }) =>
    q.query(
      'SELECT id,name,scopes,accounts,expires_at,revoked FROM grants WHERE workspace_id=$1 ORDER BY name',
      [w],
    ),
)
define(
  'agents_create',
  'Criar uma chave de integração com o acesso padrão do estúdio ou limites específicos.',
  'admin',
  true,
  {
    name,
    scopes: z.array(z.enum(scopes)).min(1).default(studioScopes),
    accounts: z.array(id).nullable().default(null),
    days: z.number().int().min(1).max(365).nullable().default(null),
  },
  async ({ q, a, w }, i) => {
    memberOnly(a)
    return grant(q, a, i)
  },
)
export async function grant(
  q: Sql,
  a: Pick<Actor, 'userId' | 'workspaceId'>,
  i: { name: string; scopes: string[]; accounts: string[] | null; days: number | null },
) {
  if (i.accounts)
    for (const acct of i.accounts)
      await one(q, 'SELECT id FROM social_accounts WHERE workspace_id=$1 AND id=$2', [
        a.workspaceId,
        acct,
      ])
  const credential = 'os_' + token(),
    id = uid()
  await q.query(
    'INSERT INTO grants(id,workspace_id,user_id,name,digest,scopes,accounts,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      id,
      a.workspaceId,
      a.userId,
      i.name,
      hash(credential),
      i.scopes,
      i.accounts,
      i.days === null ? null : new Date(Date.now() + i.days * 86400000),
    ],
  )
  return { id, credential }
}
define('agents_revoke', 'Revogar uma delegação.', 'admin', true, { id }, async ({ q, w }, i) =>
  one(q, 'UPDATE grants SET revoked=true WHERE workspace_id=$1 AND id=$2 RETURNING id,revoked', [
    w,
    i.id,
  ]),
)
