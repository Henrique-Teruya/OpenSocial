ALTER TABLE publications ADD COLUMN original_due_at timestamptz;
UPDATE publications p SET original_due_at=coalesce((SELECT t.due_at FROM publication_batch_targets t WHERE t.publication_id=p.id),p.due_at) WHERE p.due_at IS NOT NULL;
ALTER TABLE publications ADD COLUMN delivery_stage text;
ALTER TABLE publications ADD COLUMN first_request_at timestamptz;
ALTER TABLE publications ADD COLUMN last_checked_at timestamptz;
ALTER TABLE publications ADD COLUMN attempt_id text;
ALTER TABLE publications ADD COLUMN remote_started boolean;
ALTER TABLE publications ADD COLUMN manage_backlog boolean NOT NULL DEFAULT false;
ALTER TABLE publications ALTER COLUMN manage_backlog SET DEFAULT true;
ALTER TABLE attempts ADD COLUMN attempt_id text;
ALTER TABLE attempts ADD COLUMN source text;
ALTER TABLE attempts ADD COLUMN code text;
ALTER TABLE attempts ADD COLUMN http_status integer;
ALTER TABLE attempts ADD COLUMN support_id text;
ALTER TABLE attempts ADD COLUMN next_at timestamptz;
ALTER TABLE jobs ADD COLUMN inspect_only boolean NOT NULL DEFAULT false;
CREATE TABLE delivery_worker (id text PRIMARY KEY, heartbeat_at timestamptz, dispatch_at timestamptz, storage_ready boolean);
CREATE TABLE delivery_alerts (publication_id text REFERENCES publications(id) ON DELETE CASCADE, kind text, opened_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, PRIMARY KEY(publication_id,kind));
CREATE INDEX delivery_attempt_history ON attempts(publication_id,created_at);
ALTER TABLE publications ADD COLUMN verified_visibility text;
ALTER TABLE publications ADD COLUMN remote_id_kind text;
ALTER TABLE publications ADD COLUMN run_started_at timestamptz;
UPDATE publications SET run_started_at=sent_at WHERE status IN ('sending','processing');
CREATE VIEW delivery_pending AS
  SELECT j.publication_id,p.workspace_id,p.account_id,greatest(j.due_at,pl.not_before) AS due_at,j.lease_until
  FROM jobs j JOIN publications p ON p.id=j.publication_id JOIN social_accounts a ON a.id=p.account_id
  LEFT JOIN provider_limits pl ON pl.platform=a.platform WHERE j.kind='publish';
CREATE VIEW delivery_attention AS
  SELECT p.id,p.workspace_id,p.account_id,p.status,p.error_code,'review'::text AS kind,coalesce(p.last_checked_at,p.sent_at,p.due_at,p.created_at) AS since
  FROM publications p WHERE p.status IN ('unknown','action_required','failed')
  UNION ALL
  SELECT p.id,p.workspace_id,p.account_id,p.status,p.error_code,'overdue'::text AS kind,j.due_at+interval '5 minutes' AS since
  FROM delivery_pending j JOIN publications p ON p.id=j.publication_id
  WHERE j.due_at<=now()-interval '5 minutes' AND (j.lease_until IS NULL OR j.lease_until<now())
  AND p.status IN ('scheduled','sending','processing');
