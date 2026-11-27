import {
  brokerEnabled,
  brokerOrigin,
  brokerRequest,
  brokerProfiles,
} from '../../integrations/broker-client.ts'
import { finishConnection } from '../../integrations/finish-connection.ts'
import { z } from 'zod'
import { define, id, name, memberOnly } from '../catalog.ts'
import { uid, one, accountAccess, Fault, token, seal, unseal, hash, origin } from '../config.ts'
import { appKeys, capabilities, configured, consentUrl } from '../../integrations/index.ts'
import { billingMode } from '../subscriptions.ts'
import { accountDiagnostic, installationInfo } from '../diagnostics.ts'
define(
  'agents_connection',
  'Testar a sessão do agente e consultar a versão e as permissões da instalação.',
  'read',
  false,
  {},
  async ({ q, w, a }) => ({
    installation: installationInfo(),
    workspace: await one(q, 'SELECT id,name FROM workspaces WHERE id=$1', [w]),
    scopes:
      a.role === 'viewer' ? a.scopes.filter((s) => s === 'read' || s === 'analytics') : a.scopes,
    accounts: a.accounts,
    expiresAt: a.grantExpiresAt ?? null,
    grantId: a.grantId ?? null,
    auth: a.grantId ? 'delegated' : 'session',
  }),
)
define(
  'accounts_list',
  'Listar contas e recursos disponíveis. Identifique canais do YouTube pelo handle (@) ou pelo remote_id, pois o nome exibido pode ser diferente.',
  'read',
  false,
  { verify: z.boolean().default(false) },
  async (c, i) => {
    const rows = await c.q.query(
      'SELECT id,name,handle,platform,status,scopes,remote_id FROM social_accounts WHERE workspace_id=$1 AND ($2::text[] IS NULL OR id=ANY($2)) ORDER BY name',
      [c.w, c.a.accounts],
    )
    const result = []
    for (const row of rows) {
      const { handle, diagnosis } = await accountDiagnostic(c, row, i.verify)
      result.push({ ...row, handle, diagnosis, capabilities: capabilities(row) })
    }
    return result
  },
)
define(
  'accounts_simulate',
  'Conectar destino de testes local identificado como simulação.',
  'accounts',
  true,
  { name },
  async ({ q, w, a }, i) => {
    if (a.accounts || !configured('simulated'))
      throw new Fault('unavailable', 'Destino de testes indisponível.', 403)
    return one(
      q,
      "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name) VALUES($1,$2,'simulated',$3,$4) RETURNING id,name,platform",
      [uid(), w, uid(), i.name],
    )
  },
)
define(
  'accounts_connect',
  'Iniciar autorização oficial ou reconexão pelo titular.',
  'accounts',
  true,
  {
    platform: z.enum(['youtube', 'instagram', 'tiktok']),
    accountId: id.optional(),
    externalBrowser: z.boolean().optional(),
  },
  async ({ q, w, a }, i) => {
    if (i.accountId) {
      accountAccess(a, i.accountId)
      await one(
        q,
        'SELECT id FROM social_accounts WHERE workspace_id=$1 AND id=$2 AND platform=$3',
        [w, i.accountId, i.platform],
      )
    } else if (a.accounts)
      throw new Fault('forbidden', 'A delegação admite apenas contas existentes.', 403)
    const id = uid(),
      state = token(),
      verifier = token(),
      keys = await appKeys(q, w, i.platform)
    const broker = !keys.clientId && brokerEnabled(i.platform) ? brokerOrigin() : null
    const device = broker
      ? z
          .object({ id: z.uuid(), userCode: z.string().regex(/^[A-F0-9]{8}$/) })
          .parse(await brokerRequest('start', { platform: i.platform, proof: hash(verifier) }))
      : null
    const url = device
      ? broker + '/api/broker/authorize/' + device.id
      : consentUrl(i.platform, state, verifier, keys)
    const localCode = i.externalBrowser && !device ? uid().slice(0, 8).toUpperCase() : undefined
    await q.query(
      "INSERT INTO oauth_flows(id,workspace_id,user_id,platform,state_hash,expires_at,verifier) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes',$6)",
      [
        id,
        w,
        a.userId,
        i.platform,
        hash(state),
        seal({
          verifier,
          keys,
          ...(localCode && { browserCode: hash(localCode), providerUrl: url, attempts: 0 }),
          broker,
          deviceId: device?.id,
          accountId: i.accountId,
          grantId: a.grantId,
        }),
      ],
    )
    return {
      id,
      status: 'action_required',
      url: localCode ? origin() + '/api/social/authorize/' + id : url,
      userCode: localCode ?? device?.userCode,
    }
  },
)
define(
  'accounts_connection_finish',
  'Concluir a autorização pelo aplicativo oficial do OpenSocial.',
  'accounts',
  true,
  { id },
  async ({ q, w, a }, i) => {
    const f = await one(
      q,
      'SELECT * FROM oauth_flows WHERE id=$1 AND workspace_id=$2 AND user_id=$3 AND expires_at>now() FOR UPDATE',
      [i.id, w, a.userId],
    )
    if (f.completed) return { id: i.id, status: 'completed' }
    if (!f.verifier) throw new Fault('authorization_expired', 'Inicie uma nova autorização.', 410)
    const stored = unseal(f.verifier)
    if (stored.browserCode)
      throw new Fault('authorization_pending', 'Conclua o login no navegador.', 409)
    if (!stored.broker || stored.broker !== brokerOrigin() || !stored.deviceId)
      throw new Fault('configuration_required', 'Inicie uma nova conexão.')
    if (a.accounts && !stored.accountId)
      throw new Fault('forbidden', 'A conexão exige acesso às contas deste workspace.', 403)
    if (stored.accountId) accountAccess(a, stored.accountId)
    await finishConnection(q, f, stored, f.platform, async () => {
      const profiles = brokerProfiles.parse(
        await brokerRequest('claim', { id: stored.deviceId, secret: stored.verifier }),
      )
      return profiles.map((p) => ({
        ...p,
        credentials: { ...p.credentials, brokerOrigin: stored.broker },
      }))
    })
    return { id: i.id, status: 'completed' }
  },
)
define(
  'accounts_connection_status',
  'Consultar conclusão de autorização.',
  'accounts',
  false,
  { id },
  async ({ q, w, a }, i) =>
    one(
      q,
      "SELECT id,CASE WHEN completed THEN 'completed' WHEN verifier IS NULL THEN 'cancelled' WHEN expires_at<now() THEN 'expired' ELSE 'action_required' END AS status FROM oauth_flows WHERE workspace_id=$1 AND user_id=$2 AND id=$3",
      [w, a.userId, i.id],
    ),
)
define(
  'accounts_disconnect',
  'Desconectar conta e apagar credenciais locais.',
  'accounts',
  true,
  { id },
  async ({ q, w, a }, i) => {
    accountAccess(a, i.id)
    const account = await one(
      q,
      "UPDATE social_accounts SET status='disconnected' WHERE workspace_id=$1 AND id=$2 RETURNING id,status",
      [w, i.id],
    )
    await q.query('DELETE FROM credentials WHERE account_id=$1', [i.id])
    await q.query('DELETE FROM follower_samples WHERE account_id=$1', [i.id])
    await q.query(
      'DELETE FROM snapshots WHERE publication_id IN (SELECT id FROM publications WHERE account_id=$1)',
      [i.id],
    )
    return account
  },
)

define(
  'accounts_configure',
  'Cadastrar o aplicativo OAuth da rede neste workspace.',
  'admin',
  true,
  {
    platform: z.enum(['youtube', 'instagram', 'tiktok']),
    clientId: z.string().trim().min(1).max(512),
    clientSecret: z.string().trim().min(1).max(1024),
    configId: z
      .string()
      .trim()
      .regex(/^\d{1,40}$/)
      .optional(),
  },
  async ({ q, a, w }, i) => {
    memberOnly(a)
    if (i.configId && i.platform !== 'instagram')
      throw new Fault('invalid_input', 'O ID da configuração é exclusivo do Instagram.')
    if (billingMode() !== 'local')
      throw new Fault('forbidden', 'A Seele 7th gerencia a conexão desta rede.', 403)
    await q.query(
      'INSERT INTO social_apps VALUES($1,$2,$3) ON CONFLICT(workspace_id,platform) DO UPDATE SET config=excluded.config',
      [
        w,
        i.platform,
        seal({ clientId: i.clientId, clientSecret: i.clientSecret, configId: i.configId }),
      ],
    )
    return { platform: i.platform, configured: true }
  },
)
