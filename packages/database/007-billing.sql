CREATE TABLE studio_billing (
  workspace_id text NOT NULL REFERENCES workspaces,
  mode text NOT NULL CHECK(mode IN ('test','live')),
  customer_id text UNIQUE,
  subscription_id text UNIQUE,
  status text NOT NULL DEFAULT 'inactive',
  paid_until timestamptz,
  checkout_id text,
  checkout_generation integer NOT NULL DEFAULT 1,
  terms_version text,
  accepted_by text,
  accepted_at timestamptz,
  PRIMARY KEY(workspace_id,mode)
)
