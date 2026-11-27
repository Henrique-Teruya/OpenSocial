import {
  randomBytes,
  createHash,
  createCipheriv,
  createDecipheriv,
  createHmac,
  timingSafeEqual,
  randomUUID,
} from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Sql } from '../database/index.ts'
export const uid = randomUUID
export const token = () => randomBytes(32).toString('base64url')
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export const dataDir = () => resolve(process.env.DATA_DIR || '.data')
export const origin = () => (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '')
export class Fault extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export async function one(sql: Sql, query: string, params: any[] = []) {
  const row = (await sql.query(query, params))[0]
  if (!row) throw new Fault('not_found', 'Registro não encontrado.', 404)
  return row
}
let secret: string
export async function initSecret() {
  secret = process.env.APP_SECRET || ''
  if (!secret) {
    if (process.env.NODE_ENV === 'production')
      throw Error('Configure APP_SECRET (mínimo de 32 caracteres).')
    const directory = dataDir()
    await mkdir(directory, { recursive: true })
    const path = resolve(directory, 'app.key')
    try {
      await writeFile(path, token(), { flag: 'wx', mode: 0o600 })
    } catch (e: any) {
      if (e.code !== 'EEXIST') throw e
    }
    secret = (await readFile(path, 'utf8')).trim()
  }
  if (secret.length < 32) throw Error('APP_SECRET precisa ter 32 caracteres ou mais.')
  return secret
}
export const getSecret = () => secret
const key = () =>
  createHash('sha256')
    .update('social-credentials:' + secret)
    .digest()
export function seal(data: unknown) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', key(), iv)
  const bytes = Buffer.concat([c.update(JSON.stringify(data)), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), bytes]).toString('base64url')
}
export function unseal<T = any>(s: string): T {
  const bytes = Buffer.from(s, 'base64url'),
    d = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12))
  d.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString())
}
export function signature(id: string, expires: string) {
  return createHmac('sha256', secret)
    .update('read:' + id + ':' + expires)
    .digest('hex')
}
export function validSignature(id: string, expires: string, sign: string) {
  return (
    Number(expires) > Date.now() &&
    /^[0-9a-f]{64}$/.test(sign) &&
    timingSafeEqual(Buffer.from(signature(id, expires)), Buffer.from(sign))
  )
}
export const previewUrl = (id: string, ttl = 600_000) => {
  const exp = String(Date.now() + ttl)
  return origin() + '/api/media/' + id + '/content?exp=' + exp + '&sig=' + signature(id, exp)
}
export const thumbUrl = (id: string) => {
  const exp = String(Date.now() + 1800000)
  return (
    origin() + '/api/media/' + id + '/thumbnail?exp=' + exp + '&sig=' + signature(id + '.jpg', exp)
  )
}
export const scopes = [
  'read',
  'projects',
  'media',
  'accounts',
  'publish',
  'analytics',
  'admin',
] as const
export type Scope = (typeof scopes)[number]
export type Actor = {
  userId: string
  workspaceId: string
  role: string
  grantId?: string
  grantExpiresAt?: string
  scopes: readonly string[]
  accounts: string[] | null
}
export function allow(actor: Actor, scope: Scope) {
  if (
    !actor.scopes.includes(scope) ||
    (scope === 'admin' && actor.role !== 'owner') ||
    (actor.role === 'viewer' && !['read', 'analytics'].includes(scope))
  )
    throw new Fault('forbidden', 'Acesso insuficiente para esta operação.', 403)
}
export function accountAccess(actor: Actor, id: string) {
  if (actor.accounts && !actor.accounts.includes(id))
    throw new Fault('forbidden', 'Conta fora da delegação.', 403)
}
