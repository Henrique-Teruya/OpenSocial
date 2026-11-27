# Manage workspaces and projects

Organize campaigns by project and set a shared time zone.

![Workspace selector in the sidebar](../media/overview.webp)

## In the studio

1. Use the selector in the sidebar to switch the active workspace.
2. Select the project when uploading media and preparing a campaign.

Through the API, use `workspace_create` to create a workspace and `workspace_update` to change its name and time zone. Use `projects_create` to create a project and `projects_update` to rename it.

## Check the result

If a project or asset disappears from the filters, check the active workspace and file's project. Agents should retrieve IDs with `workspace_get` and `projects_list`.
