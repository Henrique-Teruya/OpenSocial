import { requireSubscription } from '../../packages/core/subscriptions.ts'
import type { Database } from '../../packages/database/index.ts'
import { accessToken, audienceCount, ProviderError } from '../../packages/integrations/index.ts'

export async function collectAudience(db: Database) {
  const claims = await db.query(
    `INSERT INTO follower_samples(account_id,day)
     SELECT a.id,(now() AT TIME ZONE w.timezone)::date
     FROM social_accounts a
     JOIN workspaces w ON w.id=a.workspace_id
     JOIN credentials c ON c.account_id=a.id
     LEFT JOIN provider_limits limits ON limits.platform=a.platform
     LEFT JOIN follower_samples f ON f.account_id=a.id AND f.day=(now() AT TIME ZONE w.timezone)::date
     WHERE a.status='connected' AND (limits.not_before IS NULL OR limits.not_before<=now())
       AND ((a.platform='youtube' AND 'https://www.googleapis.com/auth/youtube.readonly'=ANY(a.scopes))
         OR (a.platform='instagram' AND a.scopes && ARRAY['instagram_basic','instagram_business_basic'])
         OR (a.platform='tiktok' AND 'user.info.stats'=ANY(a.scopes)))
       AND (f.account_id IS NULL OR (f.observed_at IS NULL AND f.attempted_at<now()-interval '1 hour'))
     ORDER BY f.attempted_at NULLS FIRST,a.id LIMIT 12
     ON CONFLICT(account_id,day) DO UPDATE SET attempted_at=excluded.attempted_at
       WHERE follower_samples.observed_at IS NULL AND follower_samples.attempted_at<now()-interval '1 hour'
     RETURNING account_id,day::text,attempted_at::text`,
  )
  await Promise.all(
    claims.map(async (claim) => {
      const [account] = await db.query(
        "SELECT * FROM social_accounts WHERE id=$1 AND status='connected'",
        [claim.account_id],
      )
      if (!account) return
      let value: number | null
      try {
        await requireSubscription(db, account.workspace_id)
        const signal = AbortSignal.timeout(10_000)
        value = await audienceCount(account, await accessToken(db, account, signal), signal)
      } catch (error) {
        if (!(error instanceof ProviderError) || ![401, 403].includes(error.status)) return
        if (error.status === 401)
          await db.query('DELETE FROM follower_samples WHERE account_id=$1', [account.id])
        return
      }
      await db.query(
        `UPDATE follower_samples SET observed_at=now(),value=$4
         WHERE account_id=$1 AND day=$2 AND attempted_at=$3
           AND EXISTS(SELECT 1 FROM social_accounts a WHERE a.id=$1 AND a.status='connected')`,
        [claim.account_id, claim.day, claim.attempted_at, value],
      )
    }),
  )
  await db.query(
    `DELETE FROM follower_samples f USING social_accounts a
     WHERE a.id=f.account_id AND
       (a.status='disconnected' OR
        (f.value IS NULL AND f.attempted_at<now()-interval '2 days') OR
        (a.platform='youtube' AND f.attempted_at<now()-interval '30 days' AND NOT EXISTS
          (SELECT 1 FROM follower_samples fresh WHERE fresh.account_id=f.account_id
           AND fresh.observed_at>=now()-interval '30 days' AND fresh.value IS NOT NULL)))`,
  )
}
