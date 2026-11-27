ALTER TABLE grants ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE workspaces ADD COLUMN integration_scopes text[];
ALTER TABLE workspaces ADD COLUMN integration_accounts text[];
CREATE VIEW effective_grants AS
  SELECT g.id,g.workspace_id,g.user_id,g.name,g.digest,g.expires_at,g.revoked,
    (NOT g.revoked AND (g.expires_at IS NULL OR g.expires_at>now())) AS active,
    CASE WHEN w.integration_scopes IS NULL THEN g.scopes ELSE
      ARRAY(SELECT s FROM unnest(g.scopes) AS s WHERE s=ANY(w.integration_scopes)) END AS scopes,
    CASE WHEN w.integration_accounts IS NULL THEN g.accounts WHEN g.accounts IS NULL THEN w.integration_accounts ELSE
      ARRAY(SELECT a FROM unnest(g.accounts) AS a WHERE a=ANY(w.integration_accounts)) END AS accounts
  FROM grants g JOIN workspaces w ON w.id=g.workspace_id;
