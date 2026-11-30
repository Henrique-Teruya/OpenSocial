-- Reuse existing workspaces and memberships so social accounts, settings and grants keep their IDs.
ALTER TABLE workspaces ADD COLUMN slug text NOT NULL DEFAULT gen_random_uuid()::text;
ALTER TABLE workspaces ADD COLUMN logo text;
ALTER TABLE workspaces ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE workspaces ADD COLUMN metadata text;
UPDATE workspaces SET slug='studio-' || id;
CREATE UNIQUE INDEX workspaces_slug ON workspaces(slug);
ALTER TABLE members ADD COLUMN id text NOT NULL DEFAULT gen_random_uuid()::text;
ALTER TABLE members ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX members_id ON members(id);
CREATE INDEX members_user ON members(user_id);
ALTER TABLE auth_user ADD COLUMN last_workspace_id text REFERENCES workspaces(id) ON DELETE SET NULL;
ALTER TABLE auth_session ADD COLUMN active_organization_id text REFERENCES workspaces(id) ON DELETE SET NULL;
CREATE TABLE auth_invitation (
  id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK(role IN ('editor','viewer')),
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  inviter_id text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE
);
CREATE INDEX auth_invitation_organization ON auth_invitation(organization_id);
CREATE INDEX auth_invitation_email ON auth_invitation(email);
