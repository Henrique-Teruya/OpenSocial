CREATE TABLE provider_limits(platform text PRIMARY KEY, not_before timestamptz NOT NULL);
ALTER TABLE media ADD COLUMN uploaded_by text;
ALTER TABLE media ADD COLUMN upload_grant text;
ALTER TABLE publications ADD COLUMN rights_checked_at timestamptz;
CREATE TABLE handoffs(id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces,grant_id text NOT NULL REFERENCES grants,operation text NOT NULL,input jsonb NOT NULL,status text NOT NULL DEFAULT 'pending',created_at timestamptz DEFAULT now(),resolved_at timestamptz);
CREATE INDEX attempts_history ON attempts(publication_id,created_at);
CREATE INDEX media_library ON media(workspace_id,project_id,created_at);
CREATE INDEX audit_workspace ON audit(workspace_id,created_at);

