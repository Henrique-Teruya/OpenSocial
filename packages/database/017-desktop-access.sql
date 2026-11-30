CREATE TABLE desktop_owner (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  user_id text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE
);
CREATE TABLE desktop_delegations (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  tool text NOT NULL CHECK (tool IN ('cli','mcp')),
  grant_id text NOT NULL UNIQUE REFERENCES grants(id) ON DELETE CASCADE,
  credential text NOT NULL,
  PRIMARY KEY(workspace_id,user_id,tool)
);
