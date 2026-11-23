CREATE TABLE chats (
  id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces,
  project_id text NOT NULL, title text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), FOREIGN KEY(workspace_id,project_id) REFERENCES projects(workspace_id,id)
);
CREATE INDEX recent_chats ON chats(workspace_id, updated_at DESC);
CREATE TABLE edit_runs (
  id text PRIMARY KEY, workspace_id text NOT NULL, chat_id text NOT NULL,
  seq integer NOT NULL, user_id text NOT NULL, grant_id text REFERENCES grants,
  provider text NOT NULL, prompt text NOT NULL, tools jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued', reply text NOT NULL DEFAULT '',
  runner_id text REFERENCES grants, lease text, lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(chat_id,seq), UNIQUE(workspace_id,id),
  FOREIGN KEY(workspace_id,chat_id) REFERENCES chats(workspace_id,id)
);
CREATE INDEX edit_queue ON edit_runs(workspace_id,provider,status,created_at);
CREATE TABLE edit_assets (
  workspace_id text NOT NULL, run_id text NOT NULL, media_id text NOT NULL, direction text NOT NULL,
  position integer NOT NULL, PRIMARY KEY(run_id,direction,position),
  FOREIGN KEY(workspace_id,run_id) REFERENCES edit_runs(workspace_id,id),
  FOREIGN KEY(workspace_id,media_id) REFERENCES media(workspace_id,id)
);
CREATE TABLE studio_presence (
  grant_id text PRIMARY KEY REFERENCES grants, providers text[] NOT NULL, seen_at timestamptz NOT NULL
);
