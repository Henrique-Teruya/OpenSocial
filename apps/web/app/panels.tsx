'use client'
import { networkSetup } from './connections'
import { acceptMedia, Player } from './media'
import { useState, useEffect } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Film,
  Plus,
  Upload,
  KeyRound,
  Link2,
} from 'lucide-react'
import { deliveryLabels, RemoteReview } from './delivery'
import { useQuery } from '@tanstack/react-query'
import { Badge, Empty, Modal, Network, PostList } from './components'
import { accountLabel, rpc, request, type Item, dateLabel, localInstant, networks } from './client'
import { uploadFile } from './composer'
import { TikTokReview } from './tiktok-review'
type Actions = { done: (s: string) => void; problem: (e: unknown) => void }
const calendarPreviewSize = 3
const dayPageSize = 6
type OpenPublication = (item: Item, trigger: HTMLButtonElement) => void

export function Calendar({
  rows,
  open,
  zone,
}: {
  rows: Item[]
  open: OpenPublication
  zone: string
}) {
  const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' })
  const today = dayFormat.format(new Date())
  const todayAtNoon = new Date(today + 'T12:00:00Z')
  const [base, setBase] = useState(todayAtNoon)
  const [mode, setMode] = useState('month')
  const [selectedDay, setSelectedDay] = useState<{
    date: string
    trigger: HTMLButtonElement
  } | null>(null)
  const y = base.getUTCFullYear(),
    m = base.getUTCMonth() + 1,
    d = base.getUTCDate()
  const first = new Date(Date.UTC(y, m - 1, mode === 'month' ? 1 : d, 12)),
    start = new Date(+first - ((first.getUTCDay() + 6) % 7) * 86400000)
  const days =
    mode === 'day'
      ? [first]
      : Array.from(
          {
            length:
              mode === 'week'
                ? 7
                : Math.ceil(
                    (((first.getUTCDay() + 6) % 7) + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7,
                  ) * 7,
          },
          (_, i) => new Date(+start + i * 86400000),
        )
  const byDay = new Map<string, Item[]>()
  for (const post of [...rows].sort(
    (a, b) => Date.parse(a.due_at || a.created_at) - Date.parse(b.due_at || b.created_at),
  )) {
    const key = dayFormat.format(new Date(post.due_at || post.created_at))
    const items = byDay.get(key)
    if (items) items.push(post)
    else byDay.set(key, [post])
  }
  function move(n: number) {
    const next = new Date(base)
    if (mode === 'month') {
      next.setUTCDate(1)
      next.setUTCMonth(next.getUTCMonth() + n)
    } else next.setUTCDate(next.getUTCDate() + n * (mode === 'week' ? 7 : 1))
    setBase(next)
  }
  return (
    <section className="panel">
      <div className="section-top">
        <h2>{base.toLocaleString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
        <div className="row">
          <button className="icon" aria-label="Anterior" onClick={() => move(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button onClick={() => setBase(todayAtNoon)}>Hoje</button>
          <button className="icon" aria-label="Seguinte" onClick={() => move(1)}>
            <ChevronRight size={17} />
          </button>
          <select aria-label="Visualização" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="month">Mês</option>
            <option value="week">Semana</option>
            <option value="day">Dia</option>
          </select>
        </div>
      </div>
      <div className={'calendar ' + mode}>
        {days.map((day) => {
          const key = day.toISOString().slice(0, 10)
          const items = byDay.get(key) ?? []
          const remaining = items.length - calendarPreviewSize
          const moreLabel = remaining === 1 ? 'publicação no dia' : 'publicações no dia'
          return (
            <div className={'cal-day ' + (key === today ? 'today' : '')} key={key}>
              <small>
                {day.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })}
              </small>
              <b>{day.getUTCDate()}</b>
              {items.slice(0, calendarPreviewSize).map((p) => (
                <button key={p.id} onClick={(event) => open(p, event.currentTarget)}>
                  {p.payload.title || p.media_name}
                </button>
              ))}
              {remaining > 0 && (
                <button
                  className="cal-more"
                  aria-haspopup="dialog"
                  aria-label={`+ ${remaining} ${moreLabel}`}
                  onClick={(event) => setSelectedDay({ date: key, trigger: event.currentTarget })}
                >
                  + {remaining} <span>{moreLabel}</span>
                </button>
              )}
            </div>
          )
        })}
      </div>
      {selectedDay && (
        <DayPublications
          date={selectedDay.date}
          rows={byDay.get(selectedDay.date) ?? []}
          zone={zone}
          open={open}
          close={() => setSelectedDay(null)}
          returnFocus={selectedDay.trigger}
        />
      )}
    </section>
  )
}

function DayPublications({
  date,
  rows,
  zone,
  open,
  close,
  returnFocus,
}: {
  date: string
  rows: Item[]
  zone: string
  open: OpenPublication
  close: () => void
  returnFocus: HTMLButtonElement
}) {
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(rows.length / dayPageSize))
  const currentPage = Math.min(page, pageCount)
  const start = (currentPage - 1) * dayPageSize
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    timeZone: 'UTC',
    dateStyle: 'long',
  })
  return (
    <Modal title={`Publicações de ${label}`} close={close} returnFocus={returnFocus}>
      {rows.length ? (
        <>
          <div className="calendar-day-list">
            <PostList
              rows={rows.slice(start, start + dayPageSize)}
              zone={zone}
              open={open}
              timeOnly
            />
          </div>
          {pageCount > 1 ? (
            <footer className="calendar-pagination" aria-label="Paginação das publicações">
              <button
                className="icon"
                aria-label="Página anterior"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <span role="status">
                Página {currentPage} de {pageCount} · {rows.length} publicações
              </span>
              <button
                className="icon"
                aria-label="Próxima página"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </footer>
          ) : (
            <p>
              {rows.length} {rows.length === 1 ? 'publicação' : 'publicações'}
            </p>
          )}
        </>
      ) : (
        <p>Nenhuma publicação neste dia.</p>
      )}
    </Modal>
  )
}

export function Library({
  items,
  projects,
  done,
  problem,
}: Actions & { items: Item[]; projects: Item[] }) {
  const [project, setProject] = useState(''),
    [search, setSearch] = useState(''),
    [preview, setPreview] = useState<Item | null>(null),
    [busy, setBusy] = useState(false)
  const rows = items.filter(
    (m) =>
      (!project || m.project_id === project) && m.name.toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <>
      <div className="toolbar">
        <input
          aria-label="Pesquisar mídias"
          placeholder="Pesquisar mídias…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Projeto da biblioteca"
          value={project}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">Todos os projetos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="file-button primary">
          <Upload size={16} />
          {busy ? 'Enviando…' : 'Enviar mídia'}
          <input
            type="file"
            disabled={busy}
            accept={acceptMedia}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              setBusy(true)
              try {
                await uploadFile(file, project || projects[0].id)
                done('Mídia disponível na biblioteca.')
              } catch (e) {
                problem(e)
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
      </div>
      {rows.length ? (
        <div className="library-grid">
          {rows.map((m) => (
            <button
              key={m.id}
              className="media-card"
              onClick={() => rpc('media_preview', { id: m.id }).then(setPreview).catch(problem)}
            >
              <span className="media-art">
                {m.thumbnail ? <img src={m.thumbnail} alt="" loading="lazy" /> : <Film size={32} />}
                <b>
                  {m.metadata?.kind === 'image'
                    ? 'Imagem'
                    : Math.round(m.metadata?.duration || 0) + 's'}
                </b>
              </span>
              <b>{m.name}</b>
              <small>
                {m.metadata?.width ? m.metadata.width + ' × ' + m.metadata.height + ' · ' : ''}
                {m.metadata?.codec || m.status}
              </small>
            </button>
          ))}
        </div>
      ) : (
        <Empty
          title="Biblioteca vazia"
          detail="Envie vídeos, áudios e imagens para usar no chat."
        />
      )}
      {preview && (
        <Modal title={preview.name} close={() => setPreview(null)}>
          <Player asset={preview} url={preview.url} />
          <p>
            {preview.metadata.width
              ? preview.metadata.width + ' × ' + preview.metadata.height + ' · '
              : ''}{' '}
            {Math.round(preview.metadata.duration)} s
          </p>
          <footer>
            <button
              onClick={() => {
                if (confirm('Excluir esta mídia da biblioteca?'))
                  rpc('media_delete', { id: preview.id })
                    .then(() => {
                      setPreview(null)
                      done('Mídia excluída.')
                    })
                    .catch(problem)
              }}
            >
              Excluir mídia
            </button>
          </footer>
        </Modal>
      )}
    </>
  )
}
function AccountAvatar({ account, workspaceId }: { account: Item; workspaceId: string }) {
  const [failedUrl, setFailedUrl] = useState('')
  const { data } = useQuery<{ url: string | null }>({
    queryKey: ['accounts', workspaceId, 'avatar', account.id],
    queryFn: () => request('/api/social/accounts/' + encodeURIComponent(account.id) + '/avatar'),
    enabled: account.status === 'connected',
    staleTime: 5 * 60_000,
  })
  const url = account.status === 'connected' ? data?.url : null
  return (
    <span className="account-avatar" aria-hidden="true">
      {url && url !== failedUrl ? (
        <img
          src={url}
          alt=""
          width={44}
          height={44}
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        Array.from(String(account.name ?? '').trim())[0]?.toLocaleUpperCase('pt-BR') || '?'
      )}
    </span>
  )
}

export function Accounts({
  ws,
  rows,
  done,
  problem,
  settings,
}: Actions & { ws: Item; rows: Item[]; settings: () => void }) {
  const [sim, setSim] = useState(''),
    [opening, setOpening] = useState(''),
    [pair, setPair] = useState<Item | null>(null)
  async function connect(platform: string, accountId?: string) {
    setOpening(accountId || platform)
    try {
      const r = await rpc('accounts_connect', { platform, accountId, externalBrowser: true })
      if (r.userCode) {
        setPair(r)
        setOpening('')
      } else location.assign(r.url)
    } catch (e) {
      problem(e)
      setOpening('')
    }
  }
  function disconnect(account: Item) {
    if (confirm('Desconectar ' + account.name + ' e remover suas métricas locais?'))
      rpc('accounts_disconnect', { id: account.id })
        .then(() => done('Conta desconectada.'))
        .catch(problem)
  }
  const canManage = ws.role !== 'viewer'
  const otherAccounts = rows.filter((account) => !Object.hasOwn(networkSetup, account.platform))
  return (
    <>
      {pair && (
        <Modal title="Autorizar conta" close={() => setPair(null)}>
          <p>
            Abra a autorização no navegador e informe o código <strong>{pair.userCode}</strong>.
          </p>
          <a className="button" href={pair.url} target="_blank" rel="noreferrer">
            Autorizar na rede
          </a>
          <button
            onClick={async () => {
              try {
                await rpc('accounts_connection_finish', { id: pair.id })
                setPair(null)
                done('Conta conectada.')
              } catch (e) {
                problem(e)
              }
            }}
          >
            Concluí a autorização
          </button>
        </Modal>
      )}
      <div className="section-top">
        <h2>Redes sociais</h2>
        {!ws.managed &&
          ws.role === 'owner' &&
          ws.platforms.some((p: Item) => networkSetup[p.platform] && !p.ready) && (
            <button className="text-button" onClick={settings}>
              Configurar aplicativo próprio
            </button>
          )}
      </div>
      <div className="integration-grid">
        {ws.platforms.map((p: Item) => {
          const network = networkSetup[p.platform]
          const accounts = network ? rows.filter((account) => account.platform === p.platform) : []
          const connected = accounts.some((account) => account.status === 'connected')
          return (
            <section className="integration" key={p.platform}>
              <Network platform={p.platform} />
              {p.platform === 'simulated' && p.configured ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    try {
                      await rpc('accounts_simulate', { name: sim })
                      setSim('')
                      done('Destino de testes conectado.')
                    } catch (e) {
                      problem(e)
                    }
                  }}
                >
                  <input
                    required
                    placeholder="Nome do destino de teste"
                    aria-label="Nome do destino de teste"
                    value={sim}
                    onChange={(e) => setSim(e.target.value)}
                  />
                  <button>Adicionar</button>
                </form>
              ) : network ? (
                <>
                  {accounts.length > 0 && (
                    <ul className="integration-accounts">
                      {accounts.map((account) => (
                        <li className="integration-account" key={account.id}>
                          <AccountAvatar account={account} workspaceId={ws.id} />
                          <div className="account-identity">
                            <b>{accountLabel(account.name, account.handle)}</b>
                            <Badge state={account.status} />
                            {account.status === 'connected' && account.diagnosis?.blocked && (
                              <small>{account.diagnosis.blocked.message}</small>
                            )}
                            {canManage &&
                              p.ready &&
                              account.status === 'connected' &&
                              p.platform === 'instagram' &&
                              !account.capabilities?.analytics && (
                                <button
                                  className="text-button"
                                  aria-label={'Renovar acesso de ' + account.name}
                                  disabled={Boolean(opening)}
                                  onClick={() => void connect(p.platform, account.id)}
                                >
                                  {opening === account.id
                                    ? 'Abrindo…'
                                    : 'Renovar acesso a métricas'}
                                </button>
                              )}
                          </div>
                          {canManage &&
                            p.platform === 'tiktok' &&
                            p.posting &&
                            account.status === 'connected' &&
                            !account.capabilities?.publish && (
                              <button
                                className="text-button"
                                disabled={Boolean(opening)}
                                onClick={() => void connect('tiktok', account.id)}
                              >
                                Autorizar publicação
                              </button>
                            )}
                          {canManage &&
                            (account.status === 'connected' ? (
                              <button
                                className="text-button"
                                aria-label={'Desconectar ' + account.name}
                                onClick={() => disconnect(account)}
                              >
                                Desconectar
                              </button>
                            ) : (
                              <button
                                className="text-button"
                                aria-label={'Reconectar ' + account.name}
                                disabled={!p.ready || Boolean(opening)}
                                onClick={() => void connect(p.platform, account.id)}
                              >
                                {opening === account.id ? 'Abrindo…' : 'Reconectar'}
                              </button>
                            ))}
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.platform === 'tiktok' &&
                    connected &&
                    (!accounts.some((a) => a.capabilities?.publish) || p.posting === 'private') && (
                      <small>
                        {p.posting === 'private' && 'Direct Post em teste com perfis privados. '}
                        <a
                          href="https://www.tiktok.com/tiktokstudio/upload"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Publicar ou agendar no TikTok Studio
                        </a>
                      </small>
                    )}
                  {!connected && (!p.ready || !accounts.length) && (
                    <p>
                      {p.ready
                        ? network.detail
                        : p.callbackAllowed === false
                          ? p.configured
                            ? 'Falta um endereço público HTTPS para conectar.'
                            : 'A conexão oficial está em preparação.'
                          : 'Aguardando ativação pelo administrador.'}
                    </p>
                  )}
                  {!accounts.length && (
                    <button
                      disabled={!p.ready || Boolean(opening) || !canManage}
                      onClick={() => void connect(p.platform)}
                    >
                      <Link2 size={15} />
                      {opening === p.platform ? 'Abrindo…' : 'Conectar com ' + network.login}
                    </button>
                  )}
                  {accounts.length > 0 && p.ready && canManage && (
                    <details className="integration-manage">
                      <summary>Adicionar outra conta</summary>
                      <button disabled={Boolean(opening)} onClick={() => void connect(p.platform)}>
                        {opening === p.platform ? 'Abrindo…' : 'Autorizar com ' + network.login}
                      </button>
                    </details>
                  )}
                </>
              ) : (
                <small>Indisponível nesta instalação</small>
              )}
            </section>
          )
        })}
      </div>
      {otherAccounts.length > 0 && (
        <section>
          <h2>Outros destinos</h2>
          {otherAccounts.map((account) => (
            <div className="record" key={account.id}>
              <Network platform={account.platform} />
              <b>{account.name}</b>
              <Badge state={account.status} />
              {canManage && account.status === 'connected' && (
                <button onClick={() => disconnect(account)}>Desconectar</button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  )
}
const publicationMetricLabels = {
  views: 'Visualizações',
  likes: 'Curtidas',
  comments: 'Comentários',
}
const countFormat = new Intl.NumberFormat('pt-BR')

function PublicationMetrics({ id, zone }: { id: string; zone: string }) {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ['publication-counts', id],
    queryFn: () => rpc('analytics_publication_counts', { publicationId: id }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  })
  return (
    <section
      className="publication-metrics"
      aria-label="Métricas da publicação"
      aria-busy={isFetching}
    >
      <dl>
        {Object.entries(publicationMetricLabels).map(([metric, label]) => (
          <div key={metric}>
            <dt>{label}</dt>
            <dd>
              {typeof data?.[metric] === 'number' ? (
                countFormat.format(data[metric])
              ) : (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">{isPending ? 'Consultando' : 'Indisponível'}</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {isPending && <p role="status">Consultando métricas…</p>}
      {data?.savedAt && <p>Inclui dados da última coleta · {dateLabel(data.savedAt, zone)}</p>}
      {isError && (
        <div className="row">
          <p role="status">A rede não retornou as métricas.</p>
          <button className="text-button" disabled={isFetching} onClick={() => void refetch()}>
            Tentar novamente
          </button>
        </div>
      )}
      {data?.state === 'authorization_required' && (
        <p>O acesso às métricas precisa ser autorizado na rede.</p>
      )}
      {data?.state === 'unavailable' && (
        <p>A rede ainda não disponibilizou métricas para este vídeo.</p>
      )}
    </section>
  )
}

export function Detail({
  id,
  zone,
  owner,
  close,
  done,
  problem,
  returnFocus,
}: Actions & {
  id: string
  owner: boolean
  zone: string
  close: () => void
  returnFocus?: HTMLButtonElement
}) {
  const { data: p, error } = useQuery({
      queryKey: ['detail', id],
      queryFn: () => rpc('publications_get', { id }),
      refetchInterval: 3500,
    }),
    [at, setAt] = useState(() => {
      const params = new URLSearchParams(location.search)
      const reviewed = params.get('reviewAt')
      if (params.get('publication') !== id || !reviewed || !Number.isFinite(Date.parse(reviewed)))
        return ''
      return new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .format(new Date(reviewed))
        .replace(' ', 'T')
    }),
    [edit, setEdit] = useState(false),
    [caption, setCaption] = useState(''),
    [tiktok, setTikTok] = useState<Item | null>(null),
    [tiktokApproval, setTikTokApproval] = useState('')
  const isTikTok = p?.platform === 'tiktok'
  const settings = tiktok ?? p?.payload?.tiktok ?? {}
  const reviewKey = JSON.stringify([id, p?.version, at, zone, settings])
  async function change(op: string, values: Item) {
    try {
      await rpc(op, { id, ...values })
      close()
      done('Publicação atualizada.')
    } catch (e) {
      problem(e)
    }
  }
  return (
    <Modal title="Detalhe da publicação" close={close} returnFocus={returnFocus}>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : p ? (
        <>
          <Network platform={p.platform} />
          <h3>{p.payload.title || p.media_name}</h3>
          <p>{accountLabel(p.account_name, p.account_handle)}</p>
          <Badge state={p.status} />
          {p.status === 'confirmed' && <PublicationMetrics id={id} zone={zone} />}
          <blockquote>{p.payload.caption || 'Sem legenda'}</blockquote>
          {p.error && (
            <p className="error">
              {p.error} {p.error_code && <code>{p.error_code}</code>}
            </p>
          )}
          {p.remote_id && (
            <p>
              {p.remote_id_kind === 'submission' ? 'Referência de envio' : 'ID remoto'} ·{' '}
              {p.remote_id}
            </p>
          )}
          {p.verified_visibility && <p>Visibilidade confirmada · {p.verified_visibility}</p>}
          {p.remote_url && (
            <a href={p.remote_url} target="_blank" rel="noreferrer">
              Ver publicação na rede
            </a>
          )}
          {p.diagnosis.originalDueAt && (
            <p>
              Horário original · {dateLabel(p.diagnosis.originalDueAt, zone)}
              <br />
              Horário previsto · {dateLabel(p.diagnosis.nextAt || p.due_at, zone)}
            </p>
          )}
          {p.sent_at && (
            <p>
              Primeira tentativa · {dateLabel(p.sent_at, zone)} · Atraso de{' '}
              {Math.ceil((p.diagnosis.delaySeconds ?? 0) / 60)} min
            </p>
          )}
          {p.diagnosis.stage && (
            <p>Etapa · {deliveryLabels[p.diagnosis.stage] ?? p.diagnosis.stage}</p>
          )}
          {p.diagnosis.nextAt && <p>Próxima execução · {dateLabel(p.diagnosis.nextAt, zone)}</p>}
          {p.diagnosis.needsReview && (
            <RemoteReview post={p} zone={zone} owner={owner} change={change} />
          )}
          {owner && p.diagnosis.canRevise && (
            <button
              onClick={() =>
                void change('publications_review', {
                  version: p.version,
                  timezone: zone,
                  decision: 'revise',
                  confirm: true,
                })
              }
            >
              Reabrir rascunho para corrigir a rejeição
            </button>
          )}
          <h3>Histórico</h3>
          {p.attempts.map((a: Item, i: number) => (
            <div className="record" key={i}>
              {deliveryLabels[a.state] ?? <Badge state={a.state} />}
              <small>{dateLabel(a.created_at, zone)}</small>
              {a.detail} {a.code && <code>{a.code}</code>}{' '}
              {a.http_status && 'HTTP ' + a.http_status} {a.support_id && ' · ' + a.support_id}{' '}
              {a.next_at && dateLabel(a.next_at, zone)}
            </div>
          ))}
          {(['draft', 'scheduled'].includes(p.status) ||
            p.diagnosis.canRetry ||
            (owner && (p.diagnosis.needsReview || p.error_code === 'resume_required'))) && (
            <>
              {isTikTok && (
                <TikTokReview
                  accountId={p.account_id}
                  mediaId={p.media_id}
                  caption={p.payload.caption}
                  settings={settings}
                  change={setTikTok}
                  approved={tiktokApproval === reviewKey}
                  approve={(approved) => setTikTokApproval(approved ? reviewKey : '')}
                />
              )}
              <label>
                Agendar em {zone}
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              <footer>
                {['draft', 'scheduled'].includes(p.status) && (
                  <button
                    onClick={() => {
                      if (confirm('Cancelar esta publicação?'))
                        void change('publications_cancel', { version: p.version })
                    }}
                  >
                    Cancelar publicação
                  </button>
                )}
                <button
                  className="primary"
                  disabled={isTikTok && tiktokApproval !== reviewKey}
                  onClick={() => {
                    try {
                      const review = p.diagnosis.needsReview || p.error_code === 'resume_required'
                      if (
                        review &&
                        !confirm(
                          p.error_code === 'resume_required'
                            ? 'Continuar o envio pela referência existente?'
                            : 'Você conferiu a ausência deste vídeo na conta? Se ele já foi publicado, repetir pode duplicá-lo.',
                        )
                      )
                        return
                      void change(review ? 'publications_review' : 'publications_schedule', {
                        ...(review && {
                          decision: p.error_code === 'resume_required' ? 'resume' : 'retry_absent',
                          confirm: true,
                        }),
                        version: p.version,
                        timezone: zone,
                        ...(at ? { at: localInstant(at, zone) } : {}),
                        ...(isTikTok && { tiktokConsent: true, tiktok: settings }),
                      })
                    } catch (e) {
                      problem(e)
                    }
                  }}
                >
                  {p.error_code === 'resume_required'
                    ? 'Continuar tentativa'
                    : p.diagnosis.needsReview
                      ? 'Confirmei a ausência e quero repetir'
                      : at
                        ? 'Agendar'
                        : 'Publicar agora'}
                </button>
              </footer>
            </>
          )}
          {p.status === 'draft' && (
            <>
              <button
                onClick={() => {
                  setCaption(p.payload.caption)
                  setEdit(!edit)
                }}
              >
                Editar legenda
              </button>
              {edit && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void change('publications_edit', { version: p.version, caption })
                  }}
                >
                  <textarea
                    aria-label="Legenda do rascunho"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                  />
                  <button>Salvar legenda</button>
                </form>
              )}
            </>
          )}
          {p.diagnosis.canReconcile && p.error_code !== 'resume_required' && (
            <button onClick={() => void change('publications_reconcile', {})}>
              Reconciliar resultado
            </button>
          )}
        </>
      ) : (
        <p>Carregando…</p>
      )}
    </Modal>
  )
}
