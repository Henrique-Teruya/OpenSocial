'use client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { dateLabel, rpc, type Item } from './client'

export const deliveryLabels: Record<string, string> = {
  claimed: 'Tentativa iniciada',
  verification: 'Verificação da conta e das permissões',
  file_read: 'Leitura do vídeo',
  credentials: 'Autorização na rede',
  provider_check: 'Consulta à rede',
  provider_request: 'Envio à rede',
  provider_response: 'Resposta da rede',
  processing: 'Processamento na rede',
  confirmed: 'Entrega confirmada',
  retry_scheduled: 'Nova tentativa prevista',
  attempt_ended: 'Tentativa encerrada',
  backlog_review: 'Horário requer revisão',
  schedule_shifted: 'Grade redistribuída',
  owner_linked: 'Vínculo confirmado pelo titular',
  owner_verified_absence: 'Ausência conferida pelo titular',
  owner_resumed: 'Continuação autorizada',
}
export function DeliveryHealth({
  workspace,
  zone,
  open,
}: {
  workspace: string
  zone: string
  open: (id: string) => void
}) {
  const query = useQuery({
    queryKey: ['delivery-health', workspace],
    queryFn: () => rpc('delivery_health'),
    refetchInterval: 30000,
  })
  if (query.error)
    return (
      <p role="alert">
        Não foi possível consultar o serviço de publicação.{' '}
        <button onClick={() => void query.refetch()}>Atualizar</button>
      </p>
    )
  const h = query.data
  if (!h) return null
  const states: Record<string, string> = {
    ready: 'Em atividade',
    offline: 'Sem sinal recente',
    unobserved: 'Aguardando primeiro sinal',
    storage_unavailable: 'Armazenamento indisponível',
    dispatch_stalled: 'Fila sem despacho recente',
  }
  return (
    <section aria-label="Serviço de publicação">
      <h3>Serviço de publicação</h3>
      <p>
        {states[h.state]}
        {h.heartbeatAt && ' · Último sinal ' + dateLabel(h.heartbeatAt, zone)} · {h.overdue} na fila
        com horário vencido
        {h.overdue > 0 && ' · Maior atraso ' + Math.ceil(h.oldestDelaySeconds / 60) + ' min'}
      </p>
      {h.alerts.length > 0 && (
        <details>
          <summary>{h.alerts.length} publicações precisam de atenção</summary>
          {h.alerts.map((v: Item) => (
            <p key={v.id}>
              <button onClick={() => open(v.id)}>
                {v.kind === 'overdue' ? 'Agendamento atrasado' : 'Revisar entrega'} ·{' '}
                {dateLabel(v.since, zone)} · {v.id}
              </button>
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
export function RemoteReview({
  post,
  zone,
  owner,
  change,
}: {
  post: Item
  zone: string
  owner: boolean
  change: (op: string, args: Item) => Promise<void>
}) {
  const [page, setPage] = useState<Item | null>(null),
    [items, setItems] = useState<Item[]>([]),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const [range] = useState(() => ({
    from: new Date(
      Math.min(Date.parse(post.original_due_at ?? post.created_at), Date.now()) - 86400000,
    ).toISOString(),
    to: new Date().toISOString(),
  }))
  async function load(cursor?: string) {
    setBusy(true)
    setErr('')
    try {
      const data = await rpc('accounts_remote_posts', {
        accountId: post.account_id,
        ...range,
        cursor,
      })
      setPage(data)
      setItems((prev) => (cursor ? [...prev, ...data.items] : data.items))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <p>
        Confira os vídeos da conta antes de repetir o envio. Uma resposta vazia pode refletir as
        permissões ou a visibilidade dos posts.
      </p>
      <button disabled={busy} onClick={() => void load()}>
        Consultar vídeos da conta
      </button>
      {err && <p role="alert">{err}</p>}
      {page && (
        <p>
          {page.state === 'unsupported'
            ? 'Consulta indisponível para esta rede.'
            : page.state === 'authorization_required'
              ? 'Autorize a consulta na rede. Permissão necessária: ' + page.reason
              : items.length +
                ' resultados desde ' +
                dateLabel(range.from, zone) +
                (page.coverage === 'public_only' ? ' · Vídeos públicos' : '')}
        </p>
      )}
      {items.map((v) => (
        <p key={v.id}>
          {v.title || v.id} · {dateLabel(v.at, zone)}{' '}
          {v.url && (
            <a href={v.url} target="_blank" rel="noreferrer">
              Abrir vídeo
            </a>
          )}{' '}
          {owner && (
            <button
              onClick={() => {
                if (confirm('Confirmar que este vídeo corresponde a esta publicação?'))
                  void change('publications_review', {
                    version: post.version,
                    timezone: zone,
                    decision: 'link',
                    confirm: true,
                    receipt: v.receipt,
                  })
              }}
            >
              Vincular vídeo
            </button>
          )}
        </p>
      ))}
      {page?.next && (
        <button disabled={busy} onClick={() => void load(page.next)}>
          Consultar próxima página
        </button>
      )}
    </section>
  )
}
