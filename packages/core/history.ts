import { z } from 'zod'
import { id, iso } from './catalog.ts'
import { Fault } from './config.ts'
export const historyFilter = {
  projectId: id.optional(),
  accountId: id.optional(),
  status: z.string().max(40).optional(),
  timeBasis: z.enum(['effective', 'original']).optional(),
  from: iso.optional(),
  to: iso.optional(),
}
export function historyWhere(basis: 'effective' | 'original' | undefined) {
  const when =
    basis === 'original'
      ? 'coalesce(p.original_due_at,p.due_at,p.created_at)'
      : 'coalesce(p.due_at,p.created_at)'
  return ` WHERE p.workspace_id=$1 AND ($2::text[] IS NULL OR p.account_id=ANY($2)) AND ($3::text IS NULL OR g.project_id=$3) AND ($4::text IS NULL OR p.account_id=$4) AND ($5::text IS NULL OR p.status=$5) AND ($6::timestamptz IS NULL OR ${when}>=$6) AND ($7::timestamptz IS NULL OR ${when}<$7)`
}
export function historyParams(
  w: string,
  accounts: string[] | null,
  i: z.infer<z.ZodObject<typeof historyFilter>>,
) {
  if (i.from && i.to && Date.parse(i.from) >= Date.parse(i.to))
    throw new Fault('invalid_period', 'Escolha um período com fim posterior ao início.')
  return [
    w,
    accounts,
    i.projectId ?? null,
    i.accountId ?? null,
    i.status ?? null,
    i.from ?? null,
    i.to ?? null,
  ]
}
