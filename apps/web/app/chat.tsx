'use client'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUp,
  AudioLines,
  Check,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Paperclip,
  Plus,
  ScanLine,
  SlidersHorizontal,
  Square,
  Type,
  X,
} from 'lucide-react'
import { aiNames } from './connections'
import { Modal } from './components'
import { rpc, type Item } from './client'
import { uploadFile } from './composer'
import { acceptMedia, ResultMedia, Player } from './media'
const providers = aiNames
const states: Record<string, string> = {
  queued: 'Na fila',
  running: 'Editando',
  completed: 'Edição pronta',
  clarification: 'O agente tem uma pergunta',
  answered: 'Resposta',
  cancelled: 'Edição cancelada',
  interrupted: 'A conexão foi interrompida',
  failed: 'A edição precisa de atenção',
}
type Attachment = {
  key: string
  name: string
  media?: Item
  progress?: number
  error?: string
  url?: string
  kind?: string
}
const kindIcon = (kind: string) =>
  kind === 'image' ? ImageIcon : kind === 'audio' ? AudioLines : Film
function ToolIcon({ id }: { id: string }) {
  const Icon = id === 'dublagem' ? AudioLines : id === 'kinetic-typography' ? Type : FileText
  return <Icon size={17} />
}
export function Chat({
  id,
  ws,
  assets,
  project,
  open,
  publish,
  settings,
}: {
  id: string
  ws: Item
  assets: Item[]
  project: string
  open: (id: string) => void
  publish: (id: string) => void
  settings: () => void
}) {
  const qc = useQueryClient()
  const [prompt, setPrompt] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [attachments, setAttachments] = useState<Attachment[]>([]),
    [selection, setSelection] = useState(''),
    [drag, setDrag] = useState(false),
    [picker, setPicker] = useState(''),
    [inspected, inspect] = useState<Item | null>(null),
    [error, setError] = useState(''),
    [sending, setSending] = useState(false),
    [preview, setPreview] = useState<Item | null>(null),
    [mention, setMention] = useState<{ start: number; end: number; term: string } | null>(null)
  const file = useRef<HTMLInputElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    tail = useRef<HTMLDivElement>(null),
    urls = useRef(new Set<string>()),
    requestKey = useRef(''),
    inFlight = useRef(false)
  const lib = useQuery({
    queryKey: ['edit-tools', ws.id],
    queryFn: () => rpc('edit_tools_list'),
    refetchInterval: 20000,
  })
  const links = useQuery({
    queryKey: ['ai-connections', ws.id],
    queryFn: () => rpc('studio_connections'),
    refetchInterval: 9000,
  })
  const choices: Item[] = (links.data || []).flatMap((a: Item) =>
    a.models.map((m: Item) => ({
      ...m,
      provider: a.provider,
      online: a.online,
      key: a.provider + '|' + m.id,
    })),
  )
  const choice = choices.find((c) => c.key === selection) || choices[0],
    agent = choice?.provider || 'codex'
  const presence = useQuery({
    queryKey: ['studio-presence', ws.id],
    queryFn: () => rpc('studio_status'),
    refetchInterval: 9000,
  })
  const detail = useQuery({
    queryKey: ['chat', ws.id, id],
    queryFn: () => rpc('chats_get', { id }),
    enabled: Boolean(id),
    refetchInterval: (q) =>
      ['queued', 'running'].includes(q.state.data?.runs?.at(-1)?.status) ? 2200 : 12000,
  })
  const tools: Item[] = lib.data || [],
    runs: Item[] = detail.data?.runs || [],
    last = runs.at(-1),
    busy = ['queued', 'running'].includes(last?.status),
    online = presence.data?.some((p: Item) => p.provider === agent),
    writable = ws.role !== 'viewer'
  useEffect(() => {
    const saved = localStorage.getItem('os-editor-' + ws.id)
    if (saved) setSelection(saved)
    const held = urls.current
    return () => {
      held.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [ws.id])
  useEffect(() => {
    if (runs.length) tail.current?.scrollIntoView({ block: 'nearest' })
  }, [runs.length, last?.status])
  useEffect(() => {
    requestKey.current = ''
  }, [prompt, selected, attachments, choice?.key])
  function choose(id: string, fromMention = false) {
    if (fromMention && mention) {
      setPrompt(prompt.slice(0, mention.start) + prompt.slice(mention.end))
      setMention(null)
      input.current?.focus()
    }
    setSelected((old) =>
      old.includes(id) ? (fromMention ? old : old.filter((k) => k !== id)) : [...old, id],
    )
  }
  async function addFiles(files: File[]) {
    if (!writable || !files.length) return
    if (files.length + attachments.length > 16) {
      setError('Anexe até 16 mídias por mensagem.')
      return
    }
    const pending = files.map((f) => {
      const url = URL.createObjectURL(f)
      urls.current.add(url)
      return {
        key: crypto.randomUUID(),
        name: f.name,
        url,
        kind: f.type.split('/')[0],
        progress: 0,
      }
    })
    setAttachments((old) => [...old, ...pending])
    await Promise.all(
      pending.map(async (a, i) => {
        const update = (patch: Partial<Attachment>) =>
          setAttachments((old) => old.map((it) => (it.key === a.key ? { ...it, ...patch } : it)))
        try {
          const media = await uploadFile(files[i], detail.data?.project_id || project, (n) =>
            update({ progress: n }),
          )
          update({ media, progress: 100 })
          void qc.invalidateQueries({ queryKey: ['media'] })
        } catch (e) {
          update({ error: (e as Error).message })
        }
      }),
    )
  }
  async function act(fn: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setSending(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
      inFlight.current = false
    }
  }
  const ready =
    Boolean(choice) &&
    writable &&
    prompt.trim() &&
    !busy &&
    !sending &&
    !attachments.some((a) => !a.media) &&
    (!id || detail.isSuccess)
  async function send() {
    if (!ready) return
    await act(async () => {
      requestKey.current ||= crypto.randomUUID()
      const r = await rpc(
        'chats_send',
        {
          ...(id ? { chatId: id } : { projectId: project }),
          provider: agent,
          model: choice?.id,
          prompt,
          toolIds: selected,
          mediaIds: attachments.map((a) => a.media!.id),
        },
        requestKey.current,
      )
      setPrompt('')
      setSelected([])
      setAttachments([])
      setMention(null)
      await qc.invalidateQueries({ queryKey: ['chats', ws.id] })
      if (id) await detail.refetch()
      else open(r.chatId)
    })
  }
  const updateMention = (value: string, at: number) => {
    const m = /(?:^|\s)@([^@\n]*)$/.exec(value.slice(0, at))
    setMention(m ? { start: at - m[1].length - 1, end: at, term: m[1].trim().toLowerCase() } : null)
  }
  const matches = mention
    ? tools.filter((t) => (t.title + ' ' + t.id).toLowerCase().includes(mention.term))
    : []
  function chooseFile(a: Item) {
    if (attachments.some((x) => x.media?.id === a.id)) return
    if (attachments.length >= 16) {
      setError('Anexe até 16 mídias por mensagem.')
      return
    }
    setAttachments((old) => [
      ...old,
      { key: a.id, name: a.name, media: a, kind: a.metadata?.kind || 'video' },
    ])
  }
  const networkError =
    error ||
    detail.error?.message ||
    lib.error?.message ||
    presence.error?.message ||
    links.error?.message
  return (
    <section
      className={'chat-studio ' + (id ? 'has-history' : 'fresh')}
      onDragOver={(e) => {
        if (writable && e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDrag(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        void addFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="conversation">
        {!id ? (
          <div className="chat-intro">
            <h1>
              Como você quer
              <br />
              <em>editar suas mídias?</em>
            </h1>
            <p>Envie seus arquivos e descreva o que você quer criar.</p>
          </div>
        ) : (
          <>
            <h1 className="thread-title">{detail.data?.title || 'Conversa'}</h1>
            {runs.map((r: Item) => (
              <article className="chat-turn" key={r.id}>
                <div className="human-turn">
                  <small>Você</small>
                  <p>{r.prompt}</p>
                  <div className="chip-list">
                    {r.tools.map((t: Item) => (
                      <button key={t.id} onClick={() => inspect(t)}>
                        <FileText size={13} />
                        {t.title}
                      </button>
                    ))}
                    {r.assets
                      .filter((m: Item) => m.direction === 'input')
                      .map((m: Item) => (
                        <button
                          key={m.id}
                          onClick={() =>
                            void act(async () =>
                              setPreview(await rpc('media_preview', { id: m.id })),
                            )
                          }
                        >
                          <Paperclip size={13} />
                          {m.name}
                        </button>
                      ))}
                  </div>
                </div>
                <div className="agent-turn">
                  <div className="turn-name">
                    <span className="agent-mark">
                      <ScanLine size={16} />
                    </span>
                    <b>
                      {providers[r.provider]}
                      {r.model && r.model !== 'default' ? ' · ' + r.model : ''}
                    </b>
                    <small role="status">{states[r.status]}</small>
                  </div>
                  {r.reply && <p>{r.reply}</p>}
                  {r.status === 'queued' && (
                    <p>
                      {presence.data?.some((p: Item) => p.provider === r.provider)
                        ? 'Aguardando a ponte iniciar a edição.'
                        : 'O pedido está salvo. Conecte a IA para começar.'}
                    </p>
                  )}
                  {r.assets
                    .filter((m: Item) => m.direction === 'output')
                    .map((m: Item) => (
                      <ResultMedia key={m.id} asset={m} publish={publish} />
                    ))}
                  {writable &&
                    r.id === last?.id &&
                    ['queued', 'running', 'interrupted', 'cancelled', 'failed'].includes(
                      r.status,
                    ) && (
                      <button
                        className="run-action"
                        disabled={sending}
                        onClick={() =>
                          void act(async () => {
                            await rpc(busy ? 'chats_cancel' : 'chats_retry', { id: r.id })
                            await detail.refetch()
                          })
                        }
                      >
                        {busy ? <Square size={12} /> : <Plus size={13} />}{' '}
                        {busy ? 'Cancelar edição' : 'Retomar edição'}
                      </button>
                    )}
                </div>
              </article>
            ))}
            <div ref={tail} />
          </>
        )}
        <form
          className={'chat-compose ' + (drag ? 'dropping' : '')}
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          {(!id || drag) && (
            <button
              type="button"
              className="drop-target"
              disabled={!writable || !project}
              onClick={() => file.current?.click()}
            >
              <span className="media-stack" aria-hidden="true">
                <ImageIcon />
                <AudioLines />
                <Film />
              </span>
              <span>
                <b>{drag ? 'Solte para anexar' : 'Arraste suas mídias para cá'}</b>
                <small>Vídeos, áudios e imagens</small>
              </span>
              <Plus className="drop-plus" size={20} />
            </button>
          )}
          <input
            className="visually-hidden"
            tabIndex={-1}
            ref={file}
            aria-label="Enviar mídias"
            type="file"
            multiple
            accept={acceptMedia}
            onChange={(e) => {
              void addFiles(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
          {attachments.length > 0 && (
            <div className="attached-list">
              {attachments.map((a) => {
                const Icon = kindIcon(a.kind || 'video')
                return (
                  <div key={a.key} className="attached">
                    <button
                      type="button"
                      disabled={!a.media}
                      onClick={() =>
                        void act(async () =>
                          setPreview(
                            a.url
                              ? { ...a.media, url: a.url }
                              : await rpc('media_preview', { id: a.media!.id }),
                          ),
                        )
                      }
                    >
                      {a.kind === 'image' && a.url ? (
                        <img src={a.url} alt="" />
                      ) : (
                        <Icon size={18} />
                      )}
                      <span>
                        {a.name}
                        <small>
                          {a.error ||
                            (!a.media
                              ? a.progress === 99
                                ? 'Verificando…'
                                : a.progress + '%'
                              : '')}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={'Remover ' + a.name}
                      onClick={() => setAttachments((old) => old.filter((x) => x.key !== a.key))}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          <div className="prompt-body">
            <textarea
              ref={input}
              aria-label="Mensagem para o agente"
              placeholder={
                id
                  ? 'Peça um ajuste ou responda ao agente…'
                  : 'Descreva sua edição ou digite @ para escolher uma ferramenta…'
              }
              value={prompt}
              disabled={!writable}
              maxLength={16000}
              rows={3}
              onChange={(e) => {
                setPrompt(e.target.value)
                updateMention(e.target.value, e.target.selectionStart)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setMention(null)
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (matches.length) choose(matches[0].id, true)
                  else void send()
                }
              }}
            />
            {mention && matches.length > 0 && (
              <div className="mention-menu" aria-label="Ferramentas sugeridas">
                {matches.map((t) => (
                  <button type="button" key={t.id} onClick={() => choose(t.id, true)}>
                    <ToolIcon id={t.id} />
                    {t.title}
                  </button>
                ))}
              </div>
            )}
            {selected.length > 0 && (
              <div className="chip-list selected-tools">
                {selected.map((k) => (
                  <span key={k}>
                    <button
                      type="button"
                      onClick={() =>
                        inspect(
                          tools.find((t) => t.id === k) || {
                            title: k,
                            body: 'Documento indisponível.',
                          },
                        )
                      }
                    >
                      @{tools.find((t) => t.id === k)?.title || k}
                    </button>
                    <button
                      type="button"
                      aria-label={'Remover ferramenta ' + k}
                      onClick={() => choose(k)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="compose-actions">
            <div className="compose-tools">
              <button
                type="button"
                aria-label="Anexar arquivos"
                title="Anexar arquivos"
                onClick={() => file.current?.click()}
                disabled={!writable || !project}
              >
                <Paperclip size={18} />
              </button>
              <button type="button" onClick={() => setPicker('library')}>
                <FolderOpen size={17} />
                <span>Biblioteca</span>
              </button>
              <button type="button" onClick={() => setPicker('tools')}>
                <SlidersHorizontal size={17} />
                <span>Ferramentas</span>
              </button>
            </div>
            <div className="compose-model">
              <div className="agent-control">
                <i data-online={online ? 'yes' : 'no'} />
                {choices.length ? (
                  <select
                    aria-label="Modelo de IA"
                    value={choice?.key}
                    onChange={(e) => {
                      setSelection(e.target.value)
                      localStorage.setItem('os-editor-' + ws.id, e.target.value)
                    }}
                  >
                    {Object.entries(providers).map(
                      ([k, n]) =>
                        choices.some((c) => c.provider === k) && (
                          <optgroup key={k} label={n}>
                            {choices
                              .filter((c) => c.provider === k)
                              .map((c) => (
                                <option value={c.key} key={c.key}>
                                  {c.name}
                                </option>
                              ))}
                          </optgroup>
                        ),
                    )}
                  </select>
                ) : (
                  <span>Sem modelo conectado</span>
                )}
                <button type="button" onClick={settings}>
                  {choices.length ? 'Gerenciar IAs' : 'Conectar IA'}
                </button>
              </div>
              <button
                className="send-btn"
                aria-label="Enviar mensagem"
                disabled={!ready}
                type="submit"
              >
                <ArrowUp size={21} />
              </button>
            </div>
          </div>
        </form>
        {!id && Boolean(tools.length) && (
          <div className="tool-shortcuts">
            <span>Adicionar ao prompt</span>
            {tools.slice(0, 3).map((t) => (
              <button
                aria-pressed={selected.includes(t.id)}
                key={t.id}
                onClick={() => choose(t.id)}
              >
                <ToolIcon id={t.id} />
                {t.title}
                {selected.includes(t.id) ? <Check size={13} /> : <Plus size={13} />}
              </button>
            ))}
          </div>
        )}
        {!writable && <p>Seu acesso permite consultar as conversas deste workspace.</p>}
        {networkError && (
          <p role="alert" className="error">
            {networkError}
          </p>
        )}
      </div>
      {picker === 'tools' && (
        <Modal title="Ferramentas de edição" close={() => setPicker('')}>
          <p>Escolha os documentos que entram no prompt, na ordem em que devem ser lidos.</p>
          <div className="catalog-list">
            {tools.map((t) => (
              <div key={t.id}>
                <button aria-pressed={selected.includes(t.id)} onClick={() => choose(t.id)}>
                  <ToolIcon id={t.id} />
                  <b>{t.title}</b>
                  {selected.includes(t.id) ? <Check size={16} /> : <Plus size={16} />}
                </button>
                <button aria-label={'Ler ' + t.title} onClick={() => inspect(t)}>
                  <FileText size={17} />
                </button>
              </div>
            ))}
          </div>
          <footer>
            <button className="primary" onClick={() => setPicker('')}>
              Concluir seleção
            </button>
          </footer>
        </Modal>
      )}
      {picker === 'library' && (
        <Modal title="Mídias da biblioteca" close={() => setPicker('')}>
          <div className="catalog-list">
            {assets
              .filter((a) => a.status === 'ready')
              .map((a) => (
                <button
                  key={a.id}
                  onClick={() => chooseFile(a)}
                  disabled={attachments.some((x) => x.media?.id === a.id)}
                >
                  <Paperclip size={15} />
                  {a.name}
                  {attachments.some((x) => x.media?.id === a.id) ? (
                    <Check size={15} />
                  ) : (
                    <Plus size={15} />
                  )}
                </button>
              ))}
          </div>
          {!assets.some((a) => a.status === 'ready') && (
            <p>Envie o primeiro arquivo pelo campo de mensagem.</p>
          )}
          <footer>
            <button onClick={() => setPicker('')}>Voltar ao chat</button>
          </footer>
        </Modal>
      )}
      {inspected && (
        <Modal title={inspected.title} close={() => inspect(null)}>
          <pre className="tool-source">{inspected.body}</pre>
        </Modal>
      )}
      {preview && (
        <Modal title={preview.name} close={() => setPreview(null)}>
          <Player asset={preview} url={preview.url} />
        </Modal>
      )}
    </section>
  )
}
