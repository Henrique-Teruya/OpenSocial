import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { Fault, getSecret, origin, unseal } from './config.ts'
export const provider = z.enum(['codex', 'claude', 'antigravity'])
export const modelList = z
  .array(
    z.object({
      id: z
        .string()
        .min(1)
        .max(160)
        .regex(/^[\w./:-]+$/),
      name: z.string().min(1).max(160),
    }),
  )
  .min(1)
  .max(200)
export const pairShape = z.object({
  provider: z.literal('codex'),
  workspace: z.string(),
  user: z.string(),
  until: z.number(),
  origin: z.string(),
  nonce: z.string(),
})
export function pairing(ticket: string) {
  try {
    const p = pairShape.parse(unseal(ticket))
    if (p.until > Date.now() && p.origin === origin()) return p
  } catch {}
  throw new Fault('expired', 'A conexão expirou. Clique em Conectar novamente.', 403)
}
export const linkProof = (ticket: string) =>
  createHmac('sha256', getSecret())
    .update('studio-pair:' + ticket)
    .digest('hex')
export const proofValid = (ticket: string, value: string) =>
  /^[0-9a-f]{64}$/.test(value) &&
  timingSafeEqual(Buffer.from(linkProof(ticket)), Buffer.from(value))
