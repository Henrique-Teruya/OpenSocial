import { z } from 'zod'
import { define, id, name, memberOnly } from '../catalog.ts'
import { uid, one, accountAccess, Fault, token, seal, hash } from '../config.ts'
import { appKeys, capabilities, configured, consentUrl } from '../../integrations/index.ts'
import { billingMode } from '../subscriptions.ts'
define(
  'accounts_list',
  'Listar contas e recursos efetivamente disponíveis.',
  'read',
  false,
  {},
  async ({ q, w, a }) =>
    (
      await q.query(
        'SELECT id,name,platform,status,scopes,remote_id FROM social_accounts WHERE workspace_id=$1 AND ($2::text[] IS NULL OR id=ANY($2)) ORDER BY name',
        [w, a.accounts],
      )
    ).map((r) => ({ ...r, capabilities: capabilities(r) })),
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
  { platform: z.enum(['youtube', 'instagram', 'tiktok']), accountId: id.optional() },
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
      keys = await appKeys(q, w, i.platform),
      url = consentUrl(i.platform, state, verifier, keys)
    await q.query(
      "INSERT INTO oauth_flows(id,workspace_id,user_id,platform,state_hash,expires_at,verifier) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes',$6)",
      [
        id,
        w,
        a.userId,
        i.platform,
        hash(state),
        seal({ verifier, keys, accountId: i.accountId, grantId: a.grantId }),
      ],
    )
    return { id, status: 'action_required', url }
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
  },
  async ({ q, a, w }, i) => {
    memberOnly(a)
    if (billingMode() !== 'local')
      throw new Fault('forbidden', 'A Seele 7th gerencia a conexão desta rede.', 403)
    await q.query(
      'INSERT INTO social_apps VALUES($1,$2,$3) ON CONFLICT(workspace_id,platform) DO UPDATE SET config=excluded.config',
      [w, i.platform, seal({ clientId: i.clientId, clientSecret: i.clientSecret })],
    )
    return { platform: i.platform, configured: true }
  },
)
