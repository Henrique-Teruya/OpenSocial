ALTER TABLE social_accounts ADD COLUMN upload_retry_after timestamptz;

CREATE OR REPLACE VIEW delivery_pending AS
  SELECT j.publication_id,p.workspace_id,p.account_id,
    greatest(j.due_at,pl.not_before,CASE WHEN p.checkpoint IS NULL THEN a.upload_retry_after END) AS due_at,j.lease_until
  FROM jobs j JOIN publications p ON p.id=j.publication_id JOIN social_accounts a ON a.id=p.account_id
  LEFT JOIN provider_limits pl ON pl.platform=a.platform WHERE j.kind='publish';
