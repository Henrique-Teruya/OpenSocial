# Invite members and inspect the audit log

Control who can read, edit or administer the studio.

![Invite members and inspect the audit log](../media/team.webp)

## In the studio

1. As owner, open **Configurações → Membros**. Enter a registered user’s email, select **Editor** or **Leitor** (viewer), then choose **Conceder acesso**. Share the invitation link with the intended member. They must sign in with the same email and accept before expiry.
2. Review the member list to change a role or remove access. Check **Atividade recente** for operations and times. Agent requests requiring the owner appear in **Integrações** for approval or rejection.

## Check the result

If an invitation expires, issue a new one and verify the recipient. To investigate automation, use `audit_list` with administrative permission and correlate the operation with its publication or batch ID.
