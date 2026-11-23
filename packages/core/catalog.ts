import { z } from 'zod'
import type { Sql } from '../database/index.ts'
import { Fault, uid, type Actor, type Scope } from './config.ts'
export type Context = { q: Sql; a: Actor; w: string }
export type Operation = {
  description: string
  scope: Scope
  write: boolean
  schema: z.ZodObject<any>
  run: (ctx: Context, input: any) => Promise<any>
}
export const operations: Record<string, Operation> = {}
export function define<T extends z.ZodRawShape>(
  name: string,
  description: string,
  scope: Scope,
  write: boolean,
  shape: T,
  run: (c: Context, i: z.infer<z.ZodObject<T>>) => Promise<any>,
) {
  operations[name] = { description, scope, write, schema: z.strictObject(shape), run }
}
export const id = z.string().min(1).max(128),
  name = z.string().trim().min(1).max(140)
export const zone = z
  .string()
  .max(80)
  .refine((s) => {
    try {
      new Intl.DateTimeFormat('pt', { timeZone: s })
      return true
    } catch {
      return false
    }
  }, 'Fuso IANA inválido.')
export const page = {
  limit: z.number().int().min(1).max(200).default(100),
  offset: z.number().int().nonnegative().default(0),
}
export const iso = z.iso.datetime({ offset: true })
export const memberOnly = (a: Actor) => {
  if (a.grantId)
    throw new Fault('action_required', 'Abra Configurações e confirme com a conta titular.', 403)
}
async function logState(q: Sql, id: string, state: string, detail?: string) {
  await q.query('INSERT INTO attempts(id,publication_id,state,detail) VALUES($1,$2,$3,$4)', [
    uid(),
    id,
    state,
    detail || null,
  ])
}
export { logState }
