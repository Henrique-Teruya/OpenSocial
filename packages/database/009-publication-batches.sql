ALTER TABLE media ADD COLUMN expected_sha256 text;
ALTER TABLE publications ADD COLUMN error_code text;

CREATE TABLE publication_batches (
  workspace_id text NOT NULL REFERENCES workspaces,
  id text NOT NULL,
  project_id text NOT NULL,
  fingerprint text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id)
);

CREATE TABLE publication_batch_items (
  workspace_id text NOT NULL,
  batch_id text NOT NULL,
  id text NOT NULL,
  source jsonb NOT NULL,
  media_id text NOT NULL,
  group_id text,
  upload_ticket text,
  upload_grant text,
  PRIMARY KEY (workspace_id,batch_id,id),
  FOREIGN KEY (workspace_id,batch_id) REFERENCES publication_batches(workspace_id,id),
  FOREIGN KEY (workspace_id,group_id) REFERENCES publication_groups(workspace_id,id)
);

CREATE TABLE publication_batch_targets (
  workspace_id text NOT NULL,
  batch_id text NOT NULL,
  item_id text NOT NULL,
  account_id text NOT NULL,
  payload jsonb NOT NULL,
  due_at timestamptz NOT NULL,
  timezone text NOT NULL,
  initial_handle text,
  publication_id text UNIQUE REFERENCES publications,
  state text NOT NULL DEFAULT 'planned',
  problem jsonb,
  requested_by text,
  requested_grant text,
  approved_by text,
  approved_at timestamptz,
  PRIMARY KEY (workspace_id,batch_id,item_id,account_id),
  FOREIGN KEY (workspace_id,batch_id,item_id) REFERENCES publication_batch_items(workspace_id,batch_id,id),
  FOREIGN KEY (workspace_id,account_id) REFERENCES social_accounts(workspace_id,id)
);

CREATE INDEX publication_batch_review ON publication_batch_targets(workspace_id,state,batch_id);
