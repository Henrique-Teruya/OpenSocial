CREATE TABLE social_apps(workspace_id text REFERENCES workspaces, platform text NOT NULL, config text NOT NULL, PRIMARY KEY(workspace_id,platform));
CREATE TABLE studio_links(workspace_id text REFERENCES workspaces,provider text NOT NULL,grant_id text UNIQUE NOT NULL REFERENCES grants,models jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(workspace_id,provider));
ALTER TABLE edit_runs ADD COLUMN model text;
CREATE TABLE studio_pairings(digest text PRIMARY KEY,expires_at timestamptz NOT NULL);
