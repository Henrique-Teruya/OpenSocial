import { z } from 'zod'
import { define, id, iso, page, zone, type Context } from '../catalog.ts'
import { Fault, accountAccess, one } from '../config.ts'
import {
  ProviderError,
  accountAccessToken,
  postReadScope,
  publicationCounts,
} from '../../integrations/index.ts'

define(
  'analytics_publication_counts',
  'Consultar os totais atuais de visualizações, curtidas e comentários de uma publicação.',
  'analytics',
  false,
  { publicationId: id },
  async ({ q, w, a }, { publicationId }) => {
    const row = await one(
      q,
      `SELECT a.*,p.status AS publication_status,p.remote_id AS post_id,p.remote_id_kind,
        coalesce(p.rights_checked_at,p.confirmed_at)>=now()-interval '30 days' AS verified_rights
       FROM publications p JOIN social_accounts a ON a.id=p.account_id WHERE p.workspace_id=$1 AND p.id=$2`,
      [w, publicationId],
    )
    accountAccess(a, row.id)
    const empty = { views: null, likes: null, comments: null }
    if (row.publication_status !== 'confirmed') return { ...empty, state: 'not_published' }
    const scope = postReadScope(row)
    if (
      !scope ||
      !row.post_id ||
      row.remote_id_kind === 'submission' ||
      (row.platform === 'tiktok' && !/^\d+$/.test(row.post_id))
    )
      return { ...empty, state: 'unavailable' }
    if (row.status !== 'connected' || !row.scopes?.includes(scope))
      return { ...empty, state: 'authorization_required' }
    let liveError: unknown
    let counts: Record<string, number | null> = empty
    try {
      const access = await accountAccessToken(q, row, AbortSignal.timeout(10_000))
      counts = await publicationCounts(row, row.post_id, access)
    } catch (e) {
      if (
        e instanceof ProviderError &&
        (e.status === 401 ||
          (e.status === 403 &&
            ![
              'quotaExceeded',
              'rateLimitExceeded',
              'dailyLimitExceeded',
              'userRateLimitExceeded',
            ].includes(e.reason ?? '')))
      )
        return { ...empty, state: 'authorization_required' }
      if (e instanceof ProviderError && e.status === 404) return { ...empty, state: 'unavailable' }
      liveError = e
    }
    const missing = Object.keys(counts).filter((key) => counts[key] === null)
    let savedAt: Date | undefined
    if (missing.length && (row.platform !== 'youtube' || row.verified_rights)) {
      const last = await q.query(
        `SELECT DISTINCT ON (metric) metric,value,observed_at
         FROM snapshots WHERE publication_id=$1 AND metric=ANY($2::text[])
           AND availability='available' AND observed_at IS NOT NULL AND value>=0
         ORDER BY metric,observed_at DESC,id DESC`,
        [publicationId, missing],
      )
      for (const snapshot of last) {
        if (!Number.isSafeInteger(snapshot.value)) continue
        counts = { ...counts, [snapshot.metric]: snapshot.value }
        const collected = new Date(snapshot.observed_at)
        if (!savedAt || collected < savedAt) savedAt = collected
      }
    }
    const available = Object.values(counts).some((value) => value !== null)
    if (!available && liveError)
      throw new Fault(
        'provider_unavailable',
        'A rede não retornou as métricas. Tente novamente.',
        502,
      )
    return {
      ...counts,
      state: available ? 'available' : 'unavailable',
      ...(savedAt && { savedAt }),
    }
  },
)

const analyticsShape = {
  mediaId: id.optional(),
  publicationId: id.optional(),
  accountId: id.optional(),
  projectId: id.optional(),
  platform: z.enum(['youtube', 'instagram', 'tiktok', 'simulated']).optional(),
  from: iso.optional(),
  to: iso.optional(),
  ...page,
}
type VideoMetric = 'views' | 'likes' | 'comments'
type Measurement = {
  day: string
  publication_id: string
  account_id: string
  platform: string
  metric: VideoMetric
  value: number
}
type TrendPoint = { day: string } & Record<VideoMetric, number | null>
const emptyTotals = { views: null, likes: null, comments: null }

function videoTrend(rows: Measurement[]) {
  const totals: Record<VideoMetric, number | null> = { ...emptyTotals }
  const previous = new Map<string, number>()
  const points = new Map<string, TrendPoint>()
  for (const row of rows) {
    const key = row.publication_id + ':' + row.metric
    totals[row.metric] = (totals[row.metric] ?? 0) + row.value - (previous.get(key) ?? 0)
    previous.set(key, row.value)
    points.set(row.day, { ...totals, day: row.day })
  }
  return [...points.values()]
}

define(
  'analytics_overview',
  'Consultar séries diárias das publicações, audiência por conta e visualizações por rede.',
  'analytics',
  false,
  {
    from: z.iso.date(),
    to: z.iso.date(),
    timezone: zone,
    platform: z.enum(['youtube', 'instagram', 'tiktok']).optional(),
    accountId: id.optional(),
  },
  async ({ q, w, a }, i) => {
    if (i.from > i.to)
      throw new Fault('invalid_period', 'A data final deve ser igual ou posterior à inicial.')
    if (i.accountId) accountAccess(a, i.accountId)
    const filters = [
      w,
      a.accounts,
      i.from,
      i.to,
      i.timezone,
      i.platform ?? null,
      i.accountId ?? null,
    ]
    const scope = `a.workspace_id=$1 AND a.status='connected' AND a.platform IN ('youtube','instagram','tiktok')
      AND ($2::text[] IS NULL OR a.id=ANY($2)) AND ($6::text IS NULL OR a.platform=$6) AND ($7::text IS NULL OR a.id=$7)`
    const period = (table: string) =>
      `${table}.observed_at >= ($3::date::timestamp AT TIME ZONE $5)
       AND ${table}.observed_at < (($4::date+1)::timestamp AT TIME ZONE $5)`
    const measurements = await q.query<Measurement>(
      `SELECT DISTINCT ON (day,p.id,s.metric)
         (s.observed_at AT TIME ZONE $5)::date::text AS day,p.id AS publication_id,
         a.id AS account_id,a.platform,s.metric,s.value
       FROM snapshots s JOIN publications p ON p.id=s.publication_id
       JOIN social_accounts a ON a.id=p.account_id
       WHERE ${scope} AND p.status='confirmed' AND s.availability='available' AND s.value>=0
         AND s.metric IN ('views','likes','comments') AND ${period('s')}
         AND (a.platform<>'youtube' OR coalesce(p.rights_checked_at,p.confirmed_at)>=now()-interval '30 days')
       ORDER BY day,p.id,s.metric,s.observed_at DESC,s.id DESC`,
      filters,
    )
    const audience = await q.query<{ account_id: string; sample_day: string; value: number }>(
      `SELECT DISTINCT ON (a.id,sample_day)
         a.id AS account_id,(f.observed_at AT TIME ZONE $5)::date::text AS sample_day,f.value
       FROM follower_samples f JOIN social_accounts a ON a.id=f.account_id
       WHERE ${scope} AND f.value IS NOT NULL AND ${period('f')}
         AND (a.platform<>'youtube' OR EXISTS(
           SELECT 1 FROM follower_samples fresh WHERE fresh.account_id=a.id
           AND fresh.observed_at>=now()-interval '30 days' AND fresh.value IS NOT NULL))
       ORDER BY a.id,sample_day,f.observed_at DESC`,
      filters,
    )
    const byAccount = new Map<string, Measurement[]>()
    for (const entry of measurements) {
      if (!byAccount.has(entry.account_id)) byAccount.set(entry.account_id, [])
      byAccount.get(entry.account_id)!.push(entry)
    }
    const followers = new Map<string, Map<string, number>>()
    for (const entry of audience) {
      if (!followers.has(entry.account_id)) followers.set(entry.account_id, new Map())
      followers.get(entry.account_id)!.set(entry.sample_day, entry.value)
    }
    const ranking = new Map<string, number>()
    const accounts = [...new Set([...byAccount.keys(), ...followers.keys()])].map((accountId) => {
      const entries = byAccount.get(accountId) ?? []
      const trend = videoTrend(entries)
      const last = trend.at(-1)
      if (last?.views != null) {
        const { platform } = entries[0]
        ranking.set(platform, (ranking.get(platform) ?? 0) + last.views)
      }
      const video = new Map(trend.map((point) => [point.day, point]))
      const audience = followers.get(accountId)
      const days = [...new Set([...video.keys(), ...(audience?.keys() ?? [])])].sort()
      let latest: Pick<TrendPoint, VideoMetric> = emptyTotals
      return {
        accountId,
        points: days.map((day) => {
          latest = video.get(day) ?? latest
          return { ...latest, day, followers: audience?.get(day) ?? null }
        }),
      }
    })
    return {
      overview: videoTrend(measurements),
      accounts,
      ranking: [...ranking.entries()]
        .sort(([a, av], [b, bv]) => bv - av || a.localeCompare(b))
        .map(([platform, views]) => ({ platform, views })),
    }
  },
)
async function metrics(c: Context, i: z.infer<z.ZodObject<typeof analyticsShape>>) {
  return c.q.query(
    "SELECT p.id AS publication_id,g.project_id,a.id AS account_id,a.name AS account_name,a.platform,s.metric,s.value,coalesce(s.availability,'pending') AS availability,s.observed_at,s.period,s.slot,s.version,md.unit,m.id AS media_id,m.name AS media_name FROM publications p JOIN social_accounts a ON a.id=p.account_id JOIN publication_groups g ON g.id=p.group_id JOIN media m ON m.id=g.media_id LEFT JOIN snapshots s ON s.publication_id=p.id LEFT JOIN metrics md ON md.platform=s.platform AND md.name=s.metric AND md.version=s.version WHERE p.workspace_id=$1 AND p.status='confirmed' AND ($2::text[] IS NULL OR p.account_id=ANY($2)) AND ($3::text IS NULL OR p.id=$3) AND ($4::text IS NULL OR a.id=$4) AND ($5::text IS NULL OR g.project_id=$5) AND ($6::text IS NULL OR a.platform=$6) AND ($7::timestamptz IS NULL OR coalesce(s.observed_at,p.confirmed_at)>=$7) AND ($8::timestamptz IS NULL OR coalesce(s.observed_at,p.confirmed_at)<$8) AND ($11::text IS NULL OR m.id=$11) ORDER BY coalesce(s.observed_at,p.confirmed_at) DESC,p.id,s.metric LIMIT $9 OFFSET $10",
    [
      c.w,
      c.a.accounts,
      i.publicationId ?? null,
      i.accountId ?? null,
      i.projectId ?? null,
      i.platform ?? null,
      i.from ?? null,
      i.to ?? null,
      i.limit,
      i.offset,
      i.mediaId ?? null,
    ],
  )
}
define(
  'analytics_list',
  'Consultar snapshots de métricas, unidade e período.',
  'analytics',
  false,
  analyticsShape,
  metrics,
)
define(
  'analytics_csv',
  'Exportar página de resultados com os mesmos filtros da consulta.',
  'analytics',
  false,
  analyticsShape,
  async (c, i) => {
    const rows = await metrics(c, i),
      keys = [
        'publication_id',
        'account_name',
        'platform',
        'media_name',
        'metric',
        'unit',
        'version',
        'value',
        'availability',
        'period',
        'observed_at',
      ]
    const cell = (v: any) => {
      let s = v == null ? '' : String(v)
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s
      return '"' + s.replaceAll('"', '""') + '"'
    }
    return {
      csv: [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\r\n'),
      count: rows.length,
    }
  },
)
define(
  'audit_list',
  'Consultar trilha de ações do workspace.',
  'admin',
  false,
  page,
  async ({ q, w }, i) =>
    q.query(
      'SELECT operation,user_id,grant_id,subject,created_at FROM audit WHERE workspace_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3',
      [w, i.limit, i.offset],
    ),
)
