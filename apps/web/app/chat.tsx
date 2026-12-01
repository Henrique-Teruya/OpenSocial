'use client'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, CalendarDays, Paperclip, ScanLine } from 'lucide-react'
import { rpc, type Item } from './client'
import { aiNames } from './connections'
import { ChatReview } from './chat-review'
import { uploadFile, type PublicationProposal } from './composer'

const states: Record<string, string> = {
  queued: 'Na fila',
  running: 'Consultando',
  answered: 'Resposta',
  failed: 'Requer atenção',
  cancelled: 'Pedido cancelado',
  interrupted: 'Conexão interrompida',
  archived: 'Histórico',
  completed: 'Histórico',
  clarification: 'Resposta',
}
export function Chat({
  id,
  ws,
  assets,
  accounts,
  project,
  open,
  publish,
  settings,
}: {
  id: string
  ws: Item
  assets: Item[]
  accounts: Item[]
  project: string
  open: (id: string) => void
  publish: (p: PublicationProposal, intentId: string) => void
  settings: () => void
}) {
  const qc = useQueryClient()
  const [review, setReview] = useState<Item | null>(null)
  const [prompt, setPrompt] = useState(''),
    [selection, setSelection] = useState(''),
    [attachment, setAttachment] = useState<Item | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const requestKey = useRef(''),
    locked = useRef(false),
    tail = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null)
  const links = useQuery({
    queryKey: ['ai-connections', ws.id],
    queryFn: () => rpc('studio_connections'),
    refetchInterval: 10000,
  })
  const models: Item[] = (links.data || []).flatMap((link: Item) =>
    link.models.map((m: Item) => ({
      ...m,
      provider: link.provider,
      online: link.online,
      key: JSON.stringify([link.provider, m.id]),
    })),
  )
  const model = models.find((m) => m.key === selection) || models.find((m) => m.online) || models[0]
  const detail = useQuery({
    queryKey: ['chat', ws.id, id],
    queryFn: () => rpc('chats_get', { id }),
    enabled: !!id,
    refetchInterval: (q) =>
      ['queued', 'running'].includes(q.state.data?.runs?.at(-1)?.status) ? 1500 : false,
  })
  const runs: Item[] = detail.data?.runs || [],
    last = runs.at(-1),
    working = ['queued', 'running'].includes(last?.status)
  useEffect(() => {
    tail.current?.scrollIntoView({ block: 'nearest' })
  }, [last?.status, runs.length])
  useEffect(() => {
    requestKey.current = ''
  }, [prompt, attachment, model?.key])
  async function act(fn: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  async function attach(f: File) {
    await act(async () => {
      if (!(f.type.startsWith('video/') || /\.(mp4|mov)$/i.test(f.name)))
        throw Error('Escolha um vídeo pronto para publicar.')
      const uploaded = await uploadFile(f, detail.data?.project_id || project)
      setAttachment({ id: uploaded.id, name: f.name })
      await qc.invalidateQueries({ queryKey: ['media'] })
    })
  }
  async function send() {
    if (!prompt.trim() || !model || working) return
    await act(async () => {
      requestKey.current ||= crypto.randomUUID()
      const message = attachment
        ? prompt + '\n\nVídeo da biblioteca: ' + attachment.name + ' (ID ' + attachment.id + ')'
        : prompt
      const r = await rpc(
        'chats_send',
        {
          ...(id ? { chatId: id } : { projectId: project }),
          provider: model.provider,
          model: model.id,
          prompt: message,
        },
        requestKey.current,
      )
      setPrompt('')
      setAttachment(null)
      await qc.invalidateQueries({ queryKey: ['chats', ws.id] })
      if (id) await detail.refetch()
      else open(r.chatId)
    })
  }
  return (
    <section
      className={'chat-studio ' + (id ? 'has-history' : 'fresh')}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (f && ws.role !== 'viewer') void attach(f)
      }}
    >
      <div className="conversation">
        {id ? (
          <>
            <h1 className="thread-title">{detail.data?.title || 'Conversa'}</h1>
            {runs.map((r) => (
              <article key={r.id} className="chat-turn">
                <div className="human-turn">
                  <small>Você</small>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{r.prompt}</p>
                </div>
                <div className="agent-turn">
                  <div className="turn-name">
                    <span className="agent-mark">
                      <ScanLine size={16} />
                    </span>
                    <b>{aiNames[r.provider] || r.provider}</b>
                    <small role="status">{states[r.status] || r.status}</small>
                  </div>
                  {r.reply && <p style={{ whiteSpace: 'pre-wrap' }}>{r.reply}</p>}
                  {r.confirmed_posts?.length > 0 && (
                    <p>
                      {r.confirmed_posts.length} destino(s) registrado(s). Acompanhe em Publicações.
                    </p>
                  )}
                  {ws.role !== 'viewer' &&
                    !r.confirmed_posts &&
                    r.proposals?.some((p: PublicationProposal) =>
                      p.targets.some(
                        (t) => accounts.find((a) => a.id === t.accountId)?.platform !== 'tiktok',
                      ),
                    ) && (
                      <button onClick={() => setReview(r)}>
                        <CalendarDays size={16} />
                        Revisar publicações
                      </button>
                    )}
                  {ws.role !== 'viewer' &&
                    r.proposals?.map((p: PublicationProposal, index: number) => {
                      const targets = p.targets.filter(
                        (t) => accounts.find((a) => a.id === t.accountId)?.platform === 'tiktok',
                      )
                      if (!targets.length) return null
                      return (
                        <div className="preview" key={index}>
                          <b>{assets.find((m) => m.id === p.mediaId)?.name || 'Vídeo'}</b>
                          <button
                            onClick={() => publish({ ...p, targets }, 'chat-' + r.id + '-' + index)}
                          >
                            Revisar para TikTok
                          </button>
                        </div>
                      )
                    })}
                  {r.id === last?.id &&
                    (working || ['failed', 'cancelled', 'interrupted'].includes(r.status)) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await rpc(working ? 'chats_cancel' : 'chats_retry', { id: r.id })
                            await detail.refetch()
                          })
                        }
                      >
                        {working ? 'Cancelar pedido' : 'Retomar pedido'}
                      </button>
                    )}
                </div>
              </article>
            ))}
          </>
        ) : (
          <div className="chat-intro">
            <h1>
              O que vamos
              <br />
              <em>publicar hoje?</em>
            </h1>
            <p>Consulte resultados, prepare uma legenda ou agende um vídeo.</p>
          </div>
        )}
        <div ref={tail} />
      </div>
      {review && (
        <ChatReview
          run={review}
          accounts={accounts}
          timezone={ws.timezone}
          close={() => setReview(null)}
          done={() => {
            setReview(null)
            void detail.refetch()
          }}
        />
      )}
      <form
        className="chat-compose"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        {attachment && (
          <div className="chip-list">
            <button
              type="button"
              onClick={() => setAttachment(null)}
              aria-label={'Remover ' + attachment.name}
            >
              {attachment.name} ×
            </button>
          </div>
        )}
        <textarea
          aria-label="Mensagem para o agente"
          placeholder="Pergunte sobre seus resultados ou peça para agendar um vídeo…"
          value={prompt}
          maxLength={attachment ? 15500 : 16000}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="compose-actions">
          {ws.role !== 'viewer' && (
            <>
              <input
                ref={file}
                type="file"
                hidden
                accept="video/mp4,video/quicktime,.mp4,.mov"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void attach(f)
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                aria-label="Anexar vídeo"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                <Paperclip size={16} />
              </button>
            </>
          )}
          {models.length ? (
            <select
              className="compose-model"
              aria-label="Modelo de IA"
              value={model?.key}
              onChange={(e) => setSelection(e.target.value)}
            >
              {models.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" onClick={settings}>
              Conectar IA
            </button>
          )}
          {model && !model.online && <small>Conexão offline</small>}
          <button
            className="send-btn"
            type="submit"
            aria-label="Enviar mensagem"
            disabled={working || busy || !prompt.trim() || !model}
          >
            <ArrowUp size={18} />
          </button>
        </div>
        {(error || detail.error || links.error) && (
          <p className="error" role="alert">
            {error || detail.error?.message || links.error?.message}
          </p>
        )}
      </form>
    </section>
  )
}
