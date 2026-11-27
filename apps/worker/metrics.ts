import type { Sql } from '../../packages/database/index.ts'

export async function queueMissingMetrics(q: Sql) {
  await q.query(`
    INSERT INTO jobs(id,publication_id,kind,due_at)
    SELECT p.id||':baseline',p.id,'baseline',now()
    FROM publications p JOIN social_accounts a ON a.id=p.account_id
    WHERE p.status='confirmed' AND p.confirmed_at>=now()-interval '30 days'
      AND p.remote_id IS NOT NULL AND p.remote_id_kind IS DISTINCT FROM 'submission'
      AND a.status='connected'
      AND ((a.platform='youtube' AND 'https://www.googleapis.com/auth/youtube.readonly'=ANY(a.scopes))
        OR (a.platform='instagram' AND a.scopes && ARRAY['instagram_basic','instagram_business_basic'])
        OR (a.platform='tiktok' AND 'video.list'=ANY(a.scopes) AND p.remote_id~'^[0-9]+$'))
      AND NOT EXISTS(SELECT 1 FROM provider_limits pl WHERE pl.platform=a.platform AND pl.not_before>now())
      AND NOT EXISTS(SELECT 1 FROM snapshots s WHERE s.publication_id=p.id
        AND (s.slot='baseline' OR (s.metric='views' AND s.availability='available')))
      AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.id=p.id||':baseline')
      AND NOT EXISTS(SELECT 1 FROM attempts t WHERE t.publication_id=p.id AND t.state='analytics_error'
        AND t.created_at>=now()-interval '1 hour')
    ORDER BY p.confirmed_at DESC,p.id LIMIT 8
    ON CONFLICT(id) DO NOTHING
  `)
}
