import { z } from 'zod'
import { define, id, iso, page, type Context } from '../catalog.ts'
const analyticsShape = {
  mediaId: id.optional(),
  publicationId: id.optional(),
  accountId: id.optional(),
  projectId: id.optional(),
  platform: z.enum(['youtube', 'instagram', 'simulated']).optional(),
  from: iso.optional(),
  to: iso.optional(),
  ...page,
}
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
