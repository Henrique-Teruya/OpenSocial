import { z } from 'zod'
import { define, id, iso, zone, type Context } from '../catalog.ts'
import { accountAccess, Fault, one } from '../config.ts'

const times = z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(24)
const accountInput = { accountId: id, timezone: zone, after: iso.optional() }
const occupied = "p.status IN ('scheduled','sending','processing','confirmed')"

define(
  'accounts_set_publishing_windows',
  'Definir horários diários preferidos da conta, no fuso escolhido ao agendar. Uma lista vazia restaura a estimativa padrão.',
  'publish',
  true,
  { accountId: id, windows: times },
  async ({ q, a, w }, { accountId, windows }) => {
    accountAccess(a, accountId)
    return one(
      q,
      'UPDATE social_accounts SET publishing_windows=$3 WHERE id=$1 AND workspace_id=$2 RETURNING id AS "accountId",publishing_windows AS windows',
      [accountId, w, [...new Set(windows)].sort()],
    )
  },
)

define(
  'publications_suggest_time',
  'Sugerir um horário futuro livre da conta, informando a origem da sugestão, o fuso e a amostra utilizada.',
  'read',
  false,
  accountInput,
  async ({ q, a, w }, { accountId, timezone, after }) => {
    accountAccess(a, accountId)
    const account = await one(
      q,
      'SELECT platform,status,scopes,publishing_windows FROM social_accounts WHERE id=$1 AND workspace_id=$2',
      [accountId, w],
    )
    const windows: string[] = account.publishing_windows
    const analyticsScope =
      account.platform === 'tiktok'
        ? 'video.list'
        : ['instagram_business_manage_insights', 'instagram_manage_insights'].find((s) =>
            account.scopes?.includes(s),
          )
    const useHistory =
      ['instagram', 'tiktok'].includes(account.platform) &&
      account.status === 'connected' &&
      analyticsScope &&
      account.scopes?.includes(analyticsScope) &&
      a.scopes.includes('analytics')
    // Compare public posts on this account at the same observation age.
    const history = useHistory
      ? await q.query<{ hour: string; samples: number }>(
          `SELECT to_char(p.confirmed_at AT TIME ZONE $2,'HH24') AS hour,count(*)::int AS samples
       FROM publications p JOIN snapshots s ON s.publication_id=p.id
       WHERE p.account_id=$1 AND p.status='confirmed' AND p.confirmed_at>=now()-interval '90 days'
         AND s.platform=$3 AND s.slot='24h' AND s.metric='views' AND s.availability='available' AND s.value>=0
         AND s.observed_at BETWEEN p.confirmed_at+interval '23 hours' AND p.confirmed_at+interval '27 hours'
       GROUP BY 1 HAVING count(*)>=3 ORDER BY avg(s.value) DESC,count(*) DESC,hour`,
          [accountId, timezone, account.platform],
        )
      : []
    const ranked = history.flatMap((row) => {
      const matches = windows.length
        ? windows.filter((t) => t.startsWith(row.hour + ':'))
        : [row.hour + ':00']
      return matches.map((time) => ({ time, samples: row.samples }))
    })
    const choices = ranked.length ? ranked.map((r) => r.time) : windows.length ? windows : ['18:00']
    const [slot] = await q.query(
      `WITH slots AS (
         SELECT ((greatest(now(),$4::timestamptz) AT TIME ZONE $2)::date + day + t::time) AS wall_time, t, rank
         FROM generate_series(0,365) day CROSS JOIN unnest($3::text[]) WITH ORDINALITY AS pref(t,rank)
       ) SELECT wall_time AT TIME ZONE $2 AS at, t FROM slots
       WHERE wall_time AT TIME ZONE $2 > greatest(now()+interval '1 minute',$4::timestamptz)
         AND (wall_time AT TIME ZONE $2) AT TIME ZONE $2=wall_time
         AND NOT EXISTS(SELECT 1 FROM publications p WHERE p.account_id=$1 AND ${occupied}
           AND p.due_at >= (wall_time AT TIME ZONE $2) - interval '59 seconds' AND p.due_at <= (wall_time AT TIME ZONE $2) + interval '59 seconds')
       ORDER BY wall_time::date, rank LIMIT 1`,
      [accountId, timezone, choices, after ?? null],
    )
    if (!slot)
      throw new Fault(
        'no_available_slot',
        'Nenhuma janela livre no próximo ano. Ajuste os horários da conta.',
        409,
      )
    return {
      accountId,
      timezone,
      at: slot.at,
      windows,
      source: ranked.length ? 'history' : windows.length ? 'preferences' : 'estimate',
      sampleSize: ranked.find((r) => r.time === slot.t)?.samples ?? 0,
    }
  },
)

// Call with the account row locked, so competing suggested posts cannot take the same slot.
export async function checkSuggestedSlot(
  c: Context,
  accountId: string,
  publicationId: string,
  at: Date,
) {
  const [collision] = await c.q.query(
    `SELECT p.id FROM publications p WHERE p.account_id=$1 AND p.id<>$2 AND ${occupied}
    AND p.due_at BETWEEN $3::timestamptz-interval '59 seconds' AND $3::timestamptz+interval '59 seconds' LIMIT 1`,
    [accountId, publicationId, at],
  )
  if (collision)
    throw new Fault(
      'slot_taken',
      'Outro vídeo ocupou esse horário. Consulte uma nova sugestão.',
      409,
    )
}
