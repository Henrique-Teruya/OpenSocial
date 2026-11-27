import { z } from 'zod'
import { Fault } from '../core/config.ts'

export const brokerPlatform = z.enum(['youtube', 'instagram', 'tiktok'])
export type BrokerPlatform = z.infer<typeof brokerPlatform>
export function brokerOrigin() {
  const configured = process.env.OPENSOCIAL_AUTH_URL
  if (!configured) return null
  const url = URL.parse(configured)
  if (!url || url.protocol !== 'https:' || url.origin !== configured.replace(/\/$/, ''))
    throw new Fault('configuration_required', 'Use uma origem HTTPS para o serviço de autorização.')
  return url.origin
}
export function brokerEnabled(platform: string) {
  return (
    brokerPlatform.safeParse(platform).success &&
    !!brokerOrigin() &&
    (process.env.OPENSOCIAL_AUTH_NETWORKS || '')
      .split(',')
      .map((item) => item.trim())
      .includes(platform)
  )
}
export async function brokerRequest(
  path: 'start' | 'claim' | 'refresh',
  body: object,
  signal?: AbortSignal,
) {
  const origin = brokerOrigin()
  if (!origin)
    throw new Fault('configuration_required', 'O serviço de autorização aguarda ativação.')
  const response = await fetch(origin + '/api/broker/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(30000),
  })
  if (!response.ok) {
    if (response.status === 409)
      throw new Fault(
        'authorization_pending',
        'Conclua o login no navegador e tente novamente.',
        409,
      )
    if (response.status === 401 || response.status === 410)
      throw new Fault(
        'reconnect',
        'A autorização expirou ou foi recusada. Conecte a conta novamente.',
        401,
      )
    throw new Fault('broker_unavailable', 'O serviço de autorização está indisponível.', 503)
  }
  return response.json()
}
export const brokerProfiles = z
  .array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      handle: z.string().optional(),
      scopes: z.array(z.string()),
      credentials: z.object({
        access_token: z.string().min(1),
        expires: z.number().nullable(),
        brokerGrant: z.string().min(1),
      }),
    }),
  )
  .min(1)
