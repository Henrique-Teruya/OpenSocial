'use client'
import { useState, useRef } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Check, Upload, Film, Eye } from 'lucide-react'
import { Modal, Network } from './components'
import { accountLabel, dateLabel, rpc, localInstant, statusNames, type Item } from './client'
import { TikTokReview } from './tiktok-review'
export async function uploadFile(file: File, projectId: string, progress?: (n: number) => void) {
  const begin = await rpc('media_begin', { name: file.name, projectId })
  return new Promise<Item>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', begin.uploadUrl)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress?.(Math.round((e.loaded / e.total) * 99))
    }
    xhr.onerror = () => reject(Error('O envio foi interrompido. Tente novamente.'))
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve(xhr.response)
        : reject(Error(xhr.response?.message || 'Falha no envio da mídia.'))
    xhr.send(file)
  })
}
export type PublicationProposal = {
  mediaId: string
  caption: string
  hashtags: string[]
  targets: {
    accountId: string
    title?: string
    visibility?: 'private' | 'unlisted' | 'public'
    madeForKids?: boolean
  }[]
  mode: 'best' | 'schedule' | 'now'
  localTime?: string
  timezone?: string
}
export function Composer({
  media,
  accounts,
  projects,
  zone,
  initialMedia,
  initialProposal,
  intentId,
  workspace,
  close,
  finish,
}: {
  media: Item[]
  accounts: Item[]
  projects: Item[]
  workspace: string
  initialMedia?: string
  intentId?: string
  initialProposal?: PublicationProposal
  zone: string
  close: () => void
  finish: (s: string) => void
}) {
  const [uploaded, setUploaded] = useState<Item[]>([]),
    [mediaId, setMedia] = useState(initialProposal?.mediaId || initialMedia || ''),
    [caption, setCaption] = useState(initialProposal?.caption || ''),
    [tags, setTags] = useState(initialProposal?.hashtags.join(' ') || ''),
    [selected, setSelected] = useState<string[]>(
      initialProposal?.targets.map((t) => t.accountId) ?? [],
    ),
    [over, setOver] = useState<Record<string, Item>>(
      Object.fromEntries(
        (initialProposal?.targets ?? []).map(({ accountId, ...options }) => [accountId, options]),
      ),
    ),
    [tiktokApprovals, setTikTokApprovals] = useState<Record<string, string>>({}),
    [mode, setMode] = useState<string>(initialProposal?.mode ?? 'best'),
    [at, setAt] = useState(initialProposal?.localTime ?? ''),
    [timezone, setZone] = useState(initialProposal?.timezone || zone),
    [preview, setPreview] = useState<any>(null),
    [outcomes, setOutcomes] = useState<Item[] | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [project, setProject] = useState(projects[0]?.id || '')
  const queryClient = useQueryClient()
  const suggestions = useQueries({
    queries: selected.map((accountId) => ({
      queryKey: ['suggest-time', workspace, accountId, timezone],
      queryFn: () => rpc('publications_suggest_time', { accountId, timezone }),
      enabled: mode === 'best',
      staleTime: 30_000,
      retry: false,
    })),
  })
  const suggestedTimes: Record<string, string> = Object.fromEntries(
    suggestions.filter((q) => q.data).map((q) => [q.data.accountId, q.data.at]),
  )
  const missingSuggestion = mode === 'best' && selected.some((id) => !suggestedTimes[id])
  const draftIntent = useRef({ fingerprint: '', key: '' })
  const resumeSlot = 'opensocial:pending-draft:' + workspace
  function complete(message: string) {
    try {
      if (JSON.parse(sessionStorage.getItem(resumeSlot) || 'null')?.key === draftIntent.current.key)
        sessionStorage.removeItem(resumeSlot)
    } catch {}
    finish(message)
  }
  const items = [
    ...new Map(
      [
        ...media.filter((m) => m.status === 'ready' && (m.metadata?.kind ?? 'video') === 'video'),
        ...uploaded,
      ].map((m) => [m.id, m]),
    ).values(),
  ]
  const patch = (id: string, k: string, v: any) => {
    setOver({ ...over, [id]: { ...over[id], [k]: v } })
    setPreview(null)
  }
  const prepare = () => ({
    mediaId,
    caption,
    hashtags: tags.split(/[\s,]+/).filter(Boolean),
    targets: selected.map((id) => ({ accountId: id, ...over[id] })),
  })
  const tiktokTargets = accounts.filter((a) => a.platform === 'tiktok' && selected.includes(a.id))
  const tiktokReviewKey = JSON.stringify([
    prepare(),
    mode,
    mode === 'best' ? suggestedTimes : at,
    timezone,
  ])
  const tiktokApproved = (id: string) => tiktokApprovals[id] === tiktokReviewKey
  const action = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function submit() {
    if (mode !== 'draft' && tiktokTargets.some((a) => !tiktokApproved(a.id)))
      throw Error('Revise o vídeo e autorize o envio para cada perfil do TikTok.')
    if (missingSuggestion) throw Error('Aguarde as sugestões de horário ou escolha uma data.')
    const input = prepare(),
      p = await rpc('publications_preview', input)
    setPreview(p)
    if (mode !== 'draft' && p.targets.some((t: any) => t.errors.length))
      throw Error('Revise os avisos por destino.')
    const instant = mode === 'schedule' ? localInstant(at, timezone) : undefined
    if (instant && +new Date(instant) < Date.now()) throw Error('Escolha uma data futura.')
    const bytes = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify([input, mode, instant, timezone])),
    )
    const fingerprint = Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    let recovering = draftIntent.current.fingerprint === fingerprint
    if (!recovering) {
      draftIntent.current = {
        fingerprint,
        key: intentId
          ? 'chat-' + intentId.slice(0, 64) + '-' + fingerprint.slice(0, 20)
          : crypto.randomUUID(),
      }
      recovering = Boolean(intentId)
      try {
        const previous = JSON.parse(sessionStorage.getItem(resumeSlot) || 'null')
        if (
          previous?.fingerprint === fingerprint &&
          typeof previous.key === 'string' &&
          (!intentId || previous.key === draftIntent.current.key)
        ) {
          draftIntent.current = previous
          recovering = true
        }
        sessionStorage.setItem(resumeSlot, JSON.stringify(draftIntent.current))
      } catch {}
    }
    const draft = await rpc('publications_draft', input, draftIntent.current.key)
    const results = []
    if (mode !== 'draft') {
      for (const dest of draft.publications) {
        try {
          const previous = outcomes?.find((r) => r.id === dest.id)
          if (previous || recovering) {
            const current = await rpc('publications_get', { id: dest.id })
            if (current.status !== 'draft') {
              results.push({
                ...dest,
                state: current.status,
                message: current.error,
                code: current.error_code,
              })
              continue
            }
          }
          await rpc(
            'publications_schedule',
            {
              id: dest.id,
              version: 1,
              at: mode === 'best' ? suggestedTimes[dest.accountId] : instant,
              mode,
              timezone,
              ...(tiktokApproved(dest.accountId) && { tiktokConsent: true }),
            },
            draftIntent.current.key +
              '-' +
              dest.id +
              (mode === 'best' ? '-' + suggestedTimes[dest.accountId] : ''),
          )
          results.push({ ...dest, state: 'scheduled' })
        } catch (error: any) {
          const saved = await rpc('publications_get', { id: dest.id }).catch(() => null)
          results.push({
            ...dest,
            state: saved?.status ?? 'unknown',
            message: error.message,
            code: error.code,
          })
        }
      }
    }
    if (mode !== 'draft')
      await queryClient.invalidateQueries({ queryKey: ['suggest-time', workspace] })
    if (
      results.some(
        (destination) =>
          !['scheduled', 'sending', 'processing', 'confirmed'].includes(destination.state),
      )
    ) {
      setOutcomes(results)
      return
    }
    complete(
      mode === 'draft'
        ? 'Rascunho salvo.'
        : mode === 'now'
          ? 'Publicação enviada para a fila.'
          : 'Publicação agendada.',
    )
  }
  if (outcomes)
    return (
      <Modal title="Resultado por destino" close={() => complete('Publicações atualizadas.')}>
        {outcomes.map((destination) => {
          const account = accounts.find((row) => row.id === destination.accountId)
          return (
            <div className="preview" key={destination.id}>
              <b>{account ? accountLabel(account.name, account.handle) : destination.accountId}</b>
              <p>
                {destination.state === 'unknown'
                  ? 'Consulte o resultado antes de repetir'
                  : (statusNames[destination.state] ?? destination.state)}{' '}
                · <code>{destination.id}</code>
              </p>
              {destination.message && (
                <p className="error">
                  {destination.message} {destination.code && <code>{destination.code}</code>}
                </p>
              )}
            </div>
          )
        })}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={() => void action(submit)}>
            Conferir e retomar rascunhos
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => complete('Publicações atualizadas.')}
          >
            Concluir
          </button>
        </footer>
      </Modal>
    )
  return (
    <Modal title="Nova publicação" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void action(submit)
        }}
      >
        <div className="form-block">
          <h3>
            <Film size={18} /> Vídeo
          </h3>
          <label>
            Projeto de upload
            <select value={project} onChange={(e) => setProject(e.target.value)}>
              {projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Vídeo da biblioteca
            <select
              required
              value={mediaId}
              onChange={(e) => {
                setMedia(e.target.value)
                setPreview(null)
              }}
            >
              <option value="">Escolha um vídeo</option>
              {items.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="file-button">
            <Upload size={15} /> Enviar do computador
            <input
              type="file"
              accept="video/mp4,video/quicktime"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file)
                  void action(async () => {
                    const m = await uploadFile(file, project)
                    setUploaded((old) => [...old, m])
                    setMedia(m.id)
                    setPreview(null)
                  })
              }}
            />
          </label>
        </div>
        <div className="form-block">
          <h3>Contas de destino</h3>
          <a href="/docs/pt-BR/publish.html" target="_blank" rel="noreferrer">
            Guia de publicação
          </a>
          {!accounts.some((a) => a.status === 'connected' && a.capabilities?.publish) && (
            <p>Conecte uma conta na página Contas para criar uma publicação.</p>
          )}
          {accounts
            .filter((a) => a.status === 'connected' && a.capabilities?.publish)
            .map((a) => (
              <div key={a.id} className="target">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(a.id)}
                    onChange={(e) => {
                      setSelected(
                        e.target.checked
                          ? [...selected, a.id]
                          : selected.filter((id) => id !== a.id),
                      )
                      setPreview(null)
                    }}
                  />
                  {accountLabel(a.name, a.handle)}
                  <Network platform={a.platform} />
                </label>
                {selected.includes(a.id) && (
                  <details open={a.platform === 'youtube' || a.platform === 'tiktok'}>
                    <summary>Personalizar para esta conta</summary>
                    <label>
                      Legenda específica
                      <textarea
                        value={over[a.id]?.caption ?? caption}
                        onChange={(e) => patch(a.id, 'caption', e.target.value)}
                      />
                    </label>
                    {['youtube', 'instagram'].includes(a.platform) && (
                      <label>
                        Quadro da capa em segundos
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          onChange={(e) =>
                            patch(
                              a.id,
                              'coverMs',
                              e.target.value === ''
                                ? undefined
                                : Math.round(Number(e.target.value) * 1000),
                            )
                          }
                        />
                      </label>
                    )}
                    <label>
                      Hashtags desta conta
                      <input
                        placeholder={tags}
                        value={over[a.id]?.hashtags?.join(' ') ?? tags}
                        onChange={(e) =>
                          patch(a.id, 'hashtags', e.target.value.split(/[\s,]+/).filter(Boolean))
                        }
                      />
                    </label>
                    {a.platform === 'youtube' && (
                      <>
                        <label>
                          Título
                          <input
                            value={over[a.id]?.title || ''}
                            onChange={(e) => patch(a.id, 'title', e.target.value)}
                          />
                        </label>
                        <label>
                          Visibilidade
                          <select
                            value={over[a.id]?.visibility || ''}
                            onChange={(e) => patch(a.id, 'visibility', e.target.value)}
                          >
                            <option value="">Escolha</option>
                            <option value="private">Privado</option>
                            <option value="unlisted">Não listado</option>
                            <option value="public">Público</option>
                          </select>
                        </label>
                        <label>
                          Dirigido a crianças
                          <select
                            value={String(over[a.id]?.madeForKids ?? '')}
                            onChange={(e) =>
                              patch(
                                a.id,
                                'madeForKids',
                                e.target.value === '' ? undefined : e.target.value === 'true',
                              )
                            }
                          >
                            <option value="">Escolha</option>
                            <option value="true">Sim</option>
                            <option value="false">Não</option>
                          </select>
                        </label>
                      </>
                    )}
                    {a.platform === 'tiktok' && (
                      <TikTokReview
                        accountId={a.id}
                        mediaId={mediaId}
                        caption={[
                          over[a.id]?.caption ?? caption,
                          (over[a.id]?.hashtags ?? tags.split(/[\s,]+/).filter(Boolean))
                            .map((tag: string) => '#' + tag.replace(/^#+/, ''))
                            .join(' '),
                        ]
                          .filter(Boolean)
                          .join('\n\n')}
                        settings={over[a.id]?.tiktok ?? {}}
                        change={(settings) => patch(a.id, 'tiktok', settings)}
                        approved={tiktokApproved(a.id)}
                        approve={
                          mode === 'draft'
                            ? undefined
                            : (approved) =>
                                setTikTokApprovals((previous) => ({
                                  ...previous,
                                  [a.id]: approved ? tiktokReviewKey : '',
                                }))
                        }
                      />
                    )}
                  </details>
                )}
              </div>
            ))}
        </div>
        <label>
          Legenda principal
          <textarea
            rows={3}
            value={caption}
            onChange={(e) => {
              setCaption(e.target.value)
              setPreview(null)
            }}
          />
        </label>
        <label>
          Hashtags
          <input
            value={tags}
            onChange={(e) => {
              setTags(e.target.value)
              setPreview(null)
            }}
            placeholder="#lançamento"
          />
        </label>
        <label>
          Entrega
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="best">Agendar no melhor horário</option>
            <option value="draft">Salvar rascunho</option>
            <option value="schedule">Escolher data e hora</option>
            <option value="now">Publicar agora</option>
          </select>
        </label>
        {mode === 'best' && (
          <>
            <label>
              Fuso IANA
              <input required value={timezone} onChange={(e) => setZone(e.target.value)} />
            </label>
            {selected.map((id, i) => {
              const suggestion = suggestions[i].data
              const account = accounts.find((a) => a.id === id)
              return (
                <div className="preview" key={id}>
                  <b>{account ? accountLabel(account.name, account.handle) : id}</b>
                  {suggestions[i].error ? (
                    <p role="alert">{suggestions[i].error.message}</p>
                  ) : suggestion ? (
                    <>
                      <p>
                        {dateLabel(suggestion.at, timezone)} · {timezone}
                      </p>
                      <small>
                        {suggestion.source === 'history'
                          ? 'Histórico de ' + suggestion.sampleSize + ' vídeos desta conta'
                          : suggestion.source === 'preferences'
                            ? 'Horário preferido da conta'
                            : 'Estimativa inicial · 18h locais'}
                      </small>
                    </>
                  ) : (
                    <p>Consultando o calendário…</p>
                  )}
                  <details>
                    <summary>Horários preferidos desta conta</summary>
                    <label>
                      Horários diários separados por vírgula
                      <input
                        key={JSON.stringify(suggestion?.windows)}
                        id={'windows-' + id}
                        defaultValue={suggestion?.windows.join(', ') ?? ''}
                        placeholder="12:00, 18:00"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          const field = document.getElementById('windows-' + id) as HTMLInputElement
                          await rpc('accounts_set_publishing_windows', {
                            accountId: id,
                            windows: field.value
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean),
                          })
                          await queryClient.invalidateQueries({
                            queryKey: ['suggest-time', workspace, id],
                          })
                        })
                      }
                    >
                      Salvar horários
                    </button>
                  </details>
                </div>
              )
            })}
          </>
        )}
        {mode === 'schedule' && (
          <div className="split">
            <label>
              Data e hora
              <input
                type="datetime-local"
                required
                value={at}
                onChange={(e) => setAt(e.target.value)}
              />
            </label>
            <label>
              Fuso IANA
              <input value={timezone} onChange={(e) => setZone(e.target.value)} required />
            </label>
          </div>
        )}
        {mode === 'schedule' && at && (
          <p aria-live="polite">
            Horário escolhido ·{' '}
            {(() => {
              try {
                return (
                  new Intl.DateTimeFormat('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                    timeZone: timezone,
                  }).format(new Date(localInstant(at, timezone))) +
                  ' · ' +
                  timezone
                )
              } catch {
                return 'Confira a data e o fuso.'
              }
            })()}
          </p>
        )}
        {preview?.targets.map((t: any) => (
          <div className="preview" key={t.accountId}>
            <Network platform={t.platform} />
            <b>{t.payload.title}</b>
            <p>{t.payload.caption || 'Sem legenda'}</p>
            {t.errors.map((s: string) => (
              <small key={s}>{s}</small>
            ))}
          </div>
        ))}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            disabled={busy || !selected.length || !mediaId}
            onClick={() =>
              void action(async () => setPreview(await rpc('publications_preview', prepare())))
            }
          >
            <Eye size={16} /> Prévia
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              !selected.length ||
              missingSuggestion ||
              !mediaId ||
              (mode !== 'draft' && tiktokTargets.some((a) => !tiktokApproved(a.id)))
            }
          >
            <Check size={16} />
            {busy
              ? 'Processando…'
              : mode === 'draft'
                ? 'Salvar rascunho'
                : mode === 'now'
                  ? 'Publicar agora'
                  : 'Agendar'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
