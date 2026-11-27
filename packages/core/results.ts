import { manualEntry, manualArticle } from './manual.ts'
import { z } from 'zod'
import { modelList } from './studio-link.ts'
import { provider } from './studio-link.ts'
import { proposal } from './chat-proposal.ts'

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
const delivery = obj({
  firstRequestAt: text.nullable(),
  lastCheckedAt: text.nullable(),
  reviewUrl: text.nullable(),
  stage: text.nullable(),
  cause: text.nullable(),
  attemptId: text.nullable(),
  originalDueAt: text.nullable(),
  effectiveDueAt: text.nullable(),
  delaySeconds: number.nullable(),
  nextAt: text.nullable(),
  canRetry: z.boolean(),
  canRevise: z.boolean(),
  canReconcile: z.boolean(),
  canResume: z.boolean(),
  needsReview: z.boolean(),
  action: text.nullable(),
})
const publication = change.extend({
  account_id: text,
  group_id: text,
  diagnosis: delivery,
  platform: text,
  account_name: text,
  account_handle: text.nullable(),
  media_name: text,
  payload: obj({ caption: text }),
  due_at: text.nullable(),
  remote_id: text.nullable(),
  confirmed_at: text.nullable(),
  error_code: text.nullable(),
})
const capabilities = obj({
  connected: z.boolean(),
  publish: z.boolean(),
  analytics: z.boolean(),
  nativeSchedule: z.boolean(),
  simulation: z.boolean(),
})
const draftTarget = obj({ accountId: text, errors: strings })
const operationProblem = obj({ code: text, message: text, action: text, operation: text })
const installation = obj({
  version: text,
  apiVersion: text,
  maxUploadBytes: number,
  features: obj({ batches: number, agentOAuth: z.boolean(), tiktokPosting: text }),
})
const diagnosis = obj({
  publish: z.boolean(),
  schedule: z.boolean(),
  verification: text,
  mode: text.nullable(),
  publicPosting: z.boolean().nullable().optional(),
  ownerConsentRequired: z.boolean().optional(),
  remoteListing: text.nullable().optional(),
  blocked: operationProblem.nullable(),
  confirmation: text.nullable(),
})
const batchEntry = obj({
  diagnosis: delivery.nullable().optional(),
  itemId: text,
  accountId: text.nullable(),
  accountName: text.nullable(),
  platform: text.nullable(),
  handle: text.nullable(),
  mediaId: text.nullable(),
  mediaName: text.nullable(),
  mediaStatus: text.nullable(),
  publicationId: text.nullable(),
  remoteId: text.nullable(),
  remoteUrl: text.nullable(),
  at: text,
  timezone: text,
  state: text,
  confirmation: text.nullable(),
  problems: z.array(operationProblem),
  payload: obj({ caption: text }),
  approvalUrl: text.optional(),
})
const batch = obj({
  batchId: text,
  projectId: text,
  existing: z.boolean(),
  canApply: z.boolean(),
  entries: z.array(batchEntry),
})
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
const trendPoint = z.strictObject({
  day: z.iso.date(),
  views: number.nullable(),
  likes: number.nullable(),
  comments: number.nullable(),
})

export const results: Record<string, z.ZodType> = {
  docs_search: z.array(manualEntry),
  docs_read: manualArticle,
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
        proposals: z.array(proposal),
        confirmed_posts: strings.nullable(),
        reply: text,
      }),
    ),
  }),
  chats_confirm: entity.extend({ publications: strings }),
  chats_send: state.extend({ chatId: text }),
  chats_retry: state,
  chats_cancel: state,
  profile_get: named,
  profile_update: z.union([named, handoff]),
  workspace_get: workspace.extend({
    integration_scopes: strings.nullable().optional(),
    integration_accounts: strings.nullable().optional(),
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
  workspace_integration_limits: entity.extend({
    integration_scopes: strings.nullable(),
    integration_accounts: strings.nullable(),
  }),
  agents_list: z.array(
    named.extend({
      scopes: strings,
      accounts: strings.nullable(),
      expires_at: text.nullable(),
      revoked: z.boolean(),
    }),
  ),
  agents_create: z.union([grant, handoff]),
  agents_revoke: entity.extend({ revoked: z.boolean() }),
  agents_connection: obj({
    installation,
    workspace: named,
    scopes: strings,
    accounts: strings.nullable(),
    grantId: text.nullable(),
    expiresAt: text.nullable(),
    auth: text,
  }),
  handoffs_list: z.array(state.extend({ operation: text, input: z.unknown() })),
  handoffs_get: state.extend({ operation: text }),
  handoffs_resolve: state.extend({ result: z.unknown().optional() }),
  accounts_configure: obj({ platform: text, configured: z.boolean() }),
  accounts_list: z.array(
    named.extend({
      platform: text,
      remote_id: text,
      handle: text.nullable(),
      status: text,
      capabilities,
      diagnosis,
    }),
  ),
  accounts_simulate: named.extend({ platform: text }),
  accounts_connect: state.extend({ url: text, userCode: text.optional() }),
  accounts_connection_finish: state,
  accounts_connection_status: state,
  accounts_disconnect: state,
  media_list: z.array(media),
  media_begin: entity.extend({ uploadUrl: text }),
  media_preview: media.extend({ url: text }),
  media_update: named.extend({ project_id: text }),
  media_delete: state,
  accounts_set_publishing_windows: obj({ accountId: text, windows: strings }),
  publications_suggest_time: obj({
    accountId: text,
    timezone: text,
    at: text,
    source: z.enum(['history', 'preferences', 'estimate']),
    sampleSize: number,
    windows: strings,
  }),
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
  publications_summary: obj({
    total: number,
    groups: z.array(obj({ status: text, count: number, ids: strings, overdue: strings })),
    coverage: text,
    accounts: strings.nullable(),
  }),
  delivery_health: obj({
    state: text,
    heartbeatAt: text.nullable(),
    lastDispatchAt: text.nullable(),
    storageReady: z.boolean().nullable(),
    overdue: number,
    oldest_at: text.nullable(),
    oldestDelaySeconds: number,
    alerts: z.array(obj({ id: text, account_id: text, kind: text, since: text })),
    coverage: text,
  }),
  accounts_remote_posts: obj({
    accountId: text,
    state: text,
    coverage: text,
    items: z.array(
      obj({ id: text, at: text, title: text, url: text.nullable().optional(), receipt: text }),
    ),
    next: text.nullable(),
  }),
  publications_review: change,
  publications_get: publication.extend({
    attempts: z.array(
      obj({
        state: text,
        detail: text.nullable(),
        created_at: text,
        attempt_id: text.nullable(),
        source: text.nullable(),
        code: text.nullable(),
        http_status: number.nullable(),
        support_id: text.nullable(),
        next_at: text.nullable(),
      }),
    ),
  }),
  publications_schedule: change.extend({ due_at: text }),
  publications_cancel: change,
  publications_reconcile: state,
  batches_plan: batch,
  batches_register: batch,
  batches_status: batch,
  batches_apply: batchEntry,
  batches_upload: obj({ mediaId: text, state: text, uploadUrl: text.optional() }),
  batches_pending: z.array(obj({ batchId: text, createdAt: text, pending: number })),
  batches_approve: batch,
  analytics_list: z.array(measurement),
  analytics_overview: z.strictObject({
    overview: z.array(trendPoint),
    accounts: z.array(
      z.strictObject({
        accountId: text,
        points: z.array(trendPoint.extend({ followers: number.nullable() })),
      }),
    ),
    ranking: z.array(z.strictObject({ platform: text, views: number })),
  }),
  analytics_publication_counts: z.strictObject({
    views: z.int().nonnegative().nullable(),
    likes: z.int().nonnegative().nullable(),
    comments: z.int().nonnegative().nullable(),
    state: z.enum(['available', 'unavailable', 'authorization_required', 'not_published']),
    savedAt: text.optional(),
  }),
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
