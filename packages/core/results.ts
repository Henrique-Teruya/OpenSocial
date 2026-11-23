import { z } from 'zod'
import { modelList } from './studio-link.ts'
import { editTool, provider } from './edit-tools.ts'

const text = z.string(),
  number = z.number(),
  strings = z.array(text)
const obj = z.looseObject
const entity = obj({ id: text }),
  named = obj({ id: text, name: text }),
  state = obj({ id: text, status: text })
const change = state.extend({ version: number })
const workspace = named.extend({ timezone: text })
const member = obj({ user_id: text, role: text.optional() })
const grant = entity.extend({ credential: text })
const handoff = obj({ id: text, status: z.literal('action_required'), reason: text, url: text })
const media = named.extend({
  project_id: text,
  status: text,
  metadata: z.nullable(
    obj({ width: number, height: number, duration: number, codec: text, size: number }),
  ),
})
const publication = change.extend({
  account_id: text,
  group_id: text,
  platform: text,
  account_name: text,
  media_name: text,
  payload: obj({ caption: text }),
  due_at: text.nullable(),
  remote_id: text.nullable(),
  confirmed_at: text.nullable(),
})
const capabilities = obj({
  connected: z.boolean(),
  publish: z.boolean(),
  analytics: z.boolean(),
  nativeSchedule: z.boolean(),
  simulation: z.boolean(),
})
const draftTarget = obj({ accountId: text, errors: strings })
const measurement = obj({
  publication_id: text,
  account_id: text,
  media_id: text,
  platform: text,
  metric: text.nullable(),
  value: number.nullable(),
  unit: text.nullable(),
  availability: z.enum(['available', 'pending', 'unavailable']),
  period: text.nullable(),
  observed_at: text.nullable(),
})

export const results: Record<string, z.ZodType> = {
  edit_tools_list: z.array(editTool),
  studio_connections: z.array(obj({ provider, models: modelList, online: z.boolean() })),
  studio_pair_start: obj({ ticket: text }),
  studio_disconnect: obj({ provider, status: text }),
  studio_status: z.array(obj({ provider })),
  chats_list: z.array(entity.extend({ title: text, updated_at: text })),
  chats_get: entity.extend({
    title: text,
    project_id: text,
    runs: z.array(
      state.extend({
        seq: number,
        provider,
        prompt: text,
        tools: z.array(editTool),
        reply: text,
        assets: z.array(
          named.extend({ direction: z.enum(['input', 'output']), metadata: z.unknown() }),
        ),
      }),
    ),
  }),
  chats_send: state.extend({ chatId: text }),
  chats_retry: state,
  chats_cancel: state,
  profile_get: named,
  profile_update: z.union([named, handoff]),
  workspace_get: workspace.extend({
    managed: z.boolean(),
    role: text,
    scopes: strings,
    accounts: strings.nullable(),
    platforms: z.array(
      obj({
        platform: text,
        configured: z.boolean(),
        ready: z.boolean(),
        callbackAllowed: z.boolean(),
        callback: text,
      }),
    ),
  }),
  workspace_list: z.array(workspace),
  workspace_update: workspace,
  workspace_create: z.union([entity, handoff]),
  projects_list: z.array(named),
  projects_create: named,
  projects_update: named,
  members_list: z.array(member),
  members_remove: z.union([member, handoff]),
  members_accept: obj({ workspaceId: text }),
  members_set: z.union([
    member,
    obj({ id: text, status: z.literal('invited'), inviteUrl: text }),
    handoff,
  ]),
  agents_list: z.array(
    named.extend({
      scopes: strings,
      accounts: strings.nullable(),
      expires_at: text,
      revoked: z.boolean(),
    }),
  ),
  agents_create: z.union([grant, handoff]),
  agents_revoke: entity.extend({ revoked: z.boolean() }),
  handoffs_list: z.array(state.extend({ operation: text, input: z.unknown() })),
  handoffs_get: state.extend({ operation: text }),
  handoffs_resolve: state.extend({ result: z.unknown().optional() }),
  accounts_configure: obj({ platform: text, configured: z.boolean() }),
  accounts_list: z.array(
    named.extend({ platform: text, remote_id: text, status: text, capabilities }),
  ),
  accounts_simulate: named.extend({ platform: text }),
  accounts_connect: state.extend({ url: text }),
  accounts_connection_status: state,
  accounts_disconnect: state,
  media_list: z.array(media),
  media_begin: entity.extend({ uploadUrl: text }),
  media_preview: media.extend({ url: text }),
  media_update: named.extend({ project_id: text }),
  media_delete: state,
  publications_preview: obj({
    mediaId: text,
    projectId: text,
    targets: z.array(draftTarget.extend({ platform: text, payload: obj({ caption: text }) })),
  }),
  publications_draft: obj({
    groupId: text,
    publications: z.array(draftTarget.extend({ id: text })),
  }),
  publications_edit: entity.extend({ version: number, payload: obj({ caption: text }) }),
  publications_list: z.array(publication),
  publications_get: publication.extend({
    attempts: z.array(obj({ state: text, detail: text.nullable(), created_at: text })),
  }),
  publications_schedule: change.extend({ due_at: text }),
  publications_cancel: change,
  publications_reconcile: state,
  analytics_list: z.array(measurement),
  analytics_csv: obj({ csv: text, count: number }),
  audit_list: z.array(
    obj({
      operation: text,
      user_id: text,
      grant_id: text.nullable(),
      subject: text.nullable(),
      created_at: text,
    }),
  ),
}
