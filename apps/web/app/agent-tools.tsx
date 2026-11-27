'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Badge, Network } from './components'
import { accountLabel, dateLabel, rpc, type Item } from './client'
import { Player } from './media'
import { TikTokReview } from './tiktok-review'

export function AgentConnectionGuide({ workspaceId }: { workspaceId: string }) {
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  const test = useQuery({
    queryKey: ['agent-connection', workspaceId],
    queryFn: async () => {
      const [connection, accounts] = await Promise.all([
        rpc('agents_connection'),
        rpc('accounts_list', { verify: true }),
      ])
      return { connection, accounts }
    },
    enabled: false,
    retry: false,
  })
  return (
    <details>
      <summary>Conectar CLI ou MCP</summary>
      <b>CLI e MCP local</b>
      <p>
        No terminal, entre com o CLI instalado junto com o OpenSocial. O MCP local usa o cofre do
        sistema.
      </p>
      <pre>{`opensocial login --url ${origin || 'http://localhost:3000'}`}</pre>
      <details>
        <summary>Configuração do MCP local no Codex</summary>
        <pre>{`[mcp_servers.opensocial]
command = "opensocial"
args = ["mcp"]

[mcp_servers.opensocial.env]
OPENSOCIAL_URL = "${origin || 'http://localhost:3000'}"
OPENSOCIAL_MEDIA_ROOT = "/caminho/Videos"`}</pre>
      </details>
      <p>
        MCP HTTP <code>{origin}/mcp</code>. Conecte pelo OAuth do seu cliente.
      </p>
      <p>
        Em uma sessão nova do agente, chame <code>agents_connection</code> ou rode{' '}
        <code>opensocial doctor --json</code>.
      </p>
      <button type="button" onClick={() => void test.refetch()} disabled={test.isFetching}>
        Testar conexão do painel
      </button>
      {test.error && <p role="alert">{test.error.message}</p>}
      {test.data && (
        <div>
          <p>
            OpenSocial {test.data.connection.installation.version} · API{' '}
            {test.data.connection.installation.apiVersion} · Lotes v
            {test.data.connection.installation.features.batches}
          </p>
          <ul>
            {test.data.accounts.map((account: Item) => (
              <li key={account.id}>
                {accountLabel(account.name, account.handle)} ·{' '}
                {account.diagnosis.blocked?.message ||
                  (account.diagnosis.confirmation
                    ? 'Agendamento com confirmação por vídeo'
                    : 'Apta a agendar')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  )
}

function ReviewVideo({ row }: { row: Item }) {
  const [open, setOpen] = useState(false)
  const preview = useQuery({
    queryKey: ['media-preview', row.mediaId],
    queryFn: () => rpc('media_preview', { id: row.mediaId }),
    enabled: open && Boolean(row.mediaId),
  })
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{row.mediaName || row.itemId}</summary>
      {open &&
        (preview.data ? (
          <Player asset={preview.data} url={preview.data.url} />
        ) : (
          <p>{preview.error?.message || 'Carregando vídeo…'}</p>
        ))}
    </details>
  )
}

function BatchTikTok({
  row,
  busy,
  submit,
}: {
  row: Item
  busy: boolean
  submit: (approve: boolean, tiktok?: Item) => void
}) {
  const [options, setOptions] = useState<Item>(row.payload.tiktok ?? {})
  const [approved, setApproved] = useState(false)
  const [open, setOpen] = useState(false)
  return (
    <details
      onToggle={(event) => {
        setOpen(event.currentTarget.open)
        if (!event.currentTarget.open) setApproved(false)
      }}
    >
      <summary>Revisar envio ao TikTok</summary>
      {open && (
        <TikTokReview
          accountId={row.accountId}
          mediaId={row.mediaId}
          caption={row.payload.caption}
          settings={options}
          change={(next) => {
            setOptions(next)
            setApproved(false)
          }}
          approved={approved}
          approve={setApproved}
        />
      )}
      <div className="row">
        <button type="button" disabled={busy} onClick={() => submit(false)}>
          Recusar este vídeo
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || !approved}
          onClick={() => submit(true, options)}
        >
          Aprovar este vídeo
        </button>
      </div>
    </details>
  )
}

export function AgentBatches({
  workspaceId,
  initialBatchId,
  done,
  problem,
}: {
  workspaceId: string
  initialBatchId: string
  done: (message: string) => void
  problem: (error: unknown) => void
}) {
  const [id, setId] = useState(initialBatchId)
  const [input, setInput] = useState(initialBatchId)
  const [reviewed, setReviewed] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useQuery({
    queryKey: ['agent-batches', workspaceId],
    queryFn: () => rpc('batches_pending'),
    retry: false,
  })
  const detail = useQuery({
    queryKey: ['agent-batch', workspaceId, id],
    queryFn: () => rpc('batches_status', { batchId: id }),
    enabled: Boolean(id),
    retry: false,
    refetchInterval: 5000,
  })
  const rows: Item[] = detail.data?.entries ?? []
  const awaiting = rows.filter((row) => row.state === 'awaiting_owner' && row.platform !== 'tiktok')
  const reviewKey = JSON.stringify([
    id,
    awaiting.map((row) => [row.itemId, row.accountId, row.at, row.payload]),
  ])
  async function resolve(selected: Item[], approve: boolean, tiktok?: Item) {
    setBusy(true)
    try {
      const result = await rpc('batches_approve', {
        batchId: id,
        targets: selected.map(({ itemId, accountId }) => ({ itemId, accountId })),
        approve,
        ...(tiktok && { tiktokConsent: true, tiktok }),
      })
      setReviewed('')
      await Promise.all([pending.refetch(), detail.refetch()])
      const changed = result.entries.filter((row: Item) =>
        selected.some(
          (target) => row.itemId === target.itemId && row.accountId === target.accountId,
        ),
      )
      if (changed.some((row: Item) => row.state === 'awaiting_owner'))
        done('Alguns destinos ainda precisam de revisão.')
      else done(approve ? 'Agendamentos aprovados.' : 'Destinos recusados.')
    } catch (error) {
      problem(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel" id="agent-batches">
      <h2>Lotes de publicação</h2>
      {pending.error && <p role="alert">{pending.error.message}</p>}
      {pending.data?.map((batch: Item) => (
        <div className="record" key={batch.batchId}>
          <span>
            {dateLabel(batch.createdAt)} · {batch.pending} aguardando aprovação
          </span>
          <button
            type="button"
            onClick={() => {
              setId(batch.batchId)
              setInput(batch.batchId)
            }}
          >
            Revisar lote
          </button>
        </div>
      ))}
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault()
          setReviewed('')
          setId(input.trim())
        }}
      >
        <label>
          Identificador do lote
          <input value={input} onChange={(event) => setInput(event.target.value)} required />
        </label>
        <button>Consultar lote</button>
      </form>
      {detail.isLoading && <p>Carregando lote…</p>}
      {detail.error && <p role="alert">{detail.error.message}</p>}
      {rows.map((row) => (
        <div className="preview" key={row.itemId + ':' + row.accountId}>
          <Network platform={row.platform} /> <b>{accountLabel(row.accountName, row.handle)}</b>{' '}
          <Badge state={row.state} />
          <p>
            {dateLabel(row.at, row.timezone)} · {row.timezone}
          </p>
          {row.payload.title && <b>{row.payload.title}</b>}
          {row.payload.visibility && (
            <p>
              Visibilidade no YouTube ·{' '}
              {
                ({ public: 'Público', unlisted: 'Não listado', private: 'Privado' } as Item)[
                  row.payload.visibility
                ]
              }
            </p>
          )}
          {row.payload.caption && <p>{row.payload.caption}</p>}
          {row.state === 'awaiting_owner' && row.platform === 'tiktok' ? (
            <BatchTikTok
              row={row}
              busy={busy}
              submit={(approve, opts) => void resolve([row], approve, opts)}
            />
          ) : (
            <ReviewVideo row={row} />
          )}
          {row.problems?.map((issue: Item) => (
            <p className="error" key={issue.code}>
              {issue.message} <code>{issue.code}</code>
            </p>
          ))}
          {row.publicationId && (
            <small>
              Publicação <code>{row.publicationId}</code>
              {row.remoteId ? ' · Rede ' + row.remoteId : ''}
            </small>
          )}
          {row.diagnosis?.canReconcile && row.publicationId && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void rpc('publications_reconcile', { id: row.publicationId })
                  .then(() => detail.refetch())
                  .catch(problem)
                  .finally(() => setBusy(false))
              }}
            >
              Reconciliar resultado
            </button>
          )}
        </div>
      ))}
      {awaiting.length > 0 && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed === reviewKey}
              onChange={(event) => setReviewed(event.target.checked ? reviewKey : '')}
            />
            Revisei os vídeos, as contas e os horários destes agendamentos.
          </label>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => void resolve(awaiting, false)}>
              Recusar destinos pendentes
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || reviewed !== reviewKey}
              onClick={() => void resolve(awaiting, true)}
            >
              Aprovar {awaiting.length === 1 ? '1 agendamento' : awaiting.length + ' agendamentos'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
