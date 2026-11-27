import type { Row, Sql } from '../database/index.ts'
import type { exchange, SocialPlatform } from './index.ts'
import { Fault, one, uid, seal } from '../core/config.ts'
export async function finishConnection(
  q: Sql,
  f: Row,
  stored: Row,
  p: SocialPlatform,
  getProfiles: () => ReturnType<typeof exchange>,
) {
  const m = await one(q, 'SELECT role FROM members WHERE workspace_id=$1 AND user_id=$2', [
    f.workspace_id,
    f.user_id,
  ])
  if (m.role === 'viewer') throw new Fault('forbidden', 'Acesso insuficiente.', 403)
  if (stored.grantId)
    await one(
      q,
      "SELECT id FROM effective_grants WHERE id=$1 AND workspace_id=$2 AND active AND 'accounts'=ANY(scopes) AND (accounts IS NULL OR $3=ANY(accounts))",
      [stored.grantId, f.workspace_id, stored.accountId ?? null],
    )
  let profiles = await getProfiles()
  if (stored.accountId) {
    const account = await one(
      q,
      'SELECT remote_id FROM social_accounts WHERE id=$1 AND workspace_id=$2 AND platform=$3',
      [stored.accountId, f.workspace_id, p],
    )
    profiles = profiles.filter((profile) => profile.id === account.remote_id)
    if (!profiles.length)
      throw new Fault('connection_failed', 'Escolha a mesma conta para reconectar.')
  }
  for (const profile of profiles.sort((a, b) => a.id.localeCompare(b.id))) {
    const a = await one(
      q,
      "INSERT INTO social_accounts(id,workspace_id,platform,remote_id,name,scopes,handle) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(workspace_id,platform,remote_id) DO UPDATE SET status='connected',name=excluded.name,scopes=excluded.scopes,handle=coalesce(excluded.handle,social_accounts.handle) RETURNING id",
      [uid(), f.workspace_id, p, profile.id, profile.name, profile.scopes, profile.handle ?? null],
    )
    await q.query(
      'INSERT INTO credentials VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET sealed=excluded.sealed',
      [a.id, seal(profile.credentials)],
    )
  }
  await q.query('UPDATE oauth_flows SET completed=true,verifier=null WHERE id=$1', [f.id])
}
