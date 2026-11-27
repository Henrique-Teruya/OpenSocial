export type Item = Record<string, any>
export async function request(path: string, options: RequestInit = {}) {
  const ws = typeof window === 'undefined' ? null : localStorage.getItem('os-workspace')
  const result = await fetch(path, {
    ...options,
    headers: { ...(ws ? { 'x-workspace-id': ws } : {}), ...options.headers },
    cache: 'no-store',
  })
  const data = await result.json().catch(() => ({}))
  if (!result.ok)
    throw Object.assign(new Error(data.message || 'Não foi possível concluir a operação.'), {
      status: result.status,
      code: data.code,
    })
  return data
}
export const rpc = (name: string, args: Item = {}, key = crypto.randomUUID()) =>
  request('/api/v1/operations/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify(args),
  })
export const authCall = (path: string, body: Item) =>
  request('/api/auth/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
export const statusNames: Record<string, string> = {
  draft: 'Rascunho',
  scheduled: 'Agendada',
  sending: 'Enviando',
  processing: 'Processando',
  confirmed: 'Confirmada',
  unknown: 'Resultado incerto',
  failed: 'Falha',
  action_required: 'Ação necessária',
  cancelled: 'Cancelada',
  ready: 'Pronto',
  upload_pending: 'Aguardando envio',
  uploading: 'Enviando',
  connected: 'Conectada',
  disconnected: 'Desconectada',
  reconnect: 'Reconectar',
  planned: 'Planejada',
  awaiting_owner: 'Aguardando aprovação',
  blocked: 'Bloqueada',
  declined: 'Recusada',
}
export const networks: Record<string, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  simulated: 'Simulação',
  tiktok: 'TikTok',
  x: 'X',
}
export function accountLabel(name: string, handle?: string) {
  return handle && handle.slice(1).toLowerCase() !== name.toLowerCase()
    ? `${name} (${handle})`
    : name
}
export const dateLabel = (s: string, zone?: string) =>
  new Date(s).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone,
  })
export function localInstant(value: string, zone: string) {
  const raw = Date.parse(value + 'Z')
  if (!Number.isFinite(raw)) throw Error('Escolha uma data e um horário.')
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const offsets = new Set(
    [-86400000, 0, 86400000].map(
      (d) => Date.parse(fmt.format(raw + d).replace(' ', 'T') + 'Z') - (raw + d),
    ),
  )
  const matches = [...offsets]
    .map((n) => new Date(raw - n))
    .filter((d) => fmt.format(d).replace(' ', 'T') === value)
  if (matches.length !== 1)
    throw Error('O horário é ambíguo ou inexistente nesse fuso. Escolha outro.')
  return matches[0].toISOString()
}
