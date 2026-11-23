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
  Download,
  KeyRound,
  Link2,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Badge, Empty, Modal, Network, PostList } from './components'
import { rpc, type Item, dateLabel, localInstant, networks } from './client'
import { uploadFile } from './composer'
type Actions = { done: (s: string) => void; problem: (e: unknown) => void }
export function Calendar({
  rows,
  open,
  zone,
}: {
  rows: Item[]
  open: (i: Item) => void
  zone: string
}) {
  const [base, setBase] = useState(() => new Date()),
    [mode, setMode] = useState('month')
  const today = base.toLocaleDateString('sv-SE', { timeZone: zone }),
    [y, m, d] = today.split('-').map(Number)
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
  function move(n: number) {
    const next = new Date(base)
    if (mode === 'month') {
      next.setDate(1)
      next.setMonth(next.getMonth() + n)
    } else next.setDate(next.getDate() + n * (mode === 'week' ? 7 : 1))
    setBase(next)
  }
  return (
    <section className="panel">
      <div className="section-top">
        <h2>{base.toLocaleString('pt-BR', { month: 'long', year: 'numeric', timeZone: zone })}</h2>
        <div className="row">
          <button className="icon" aria-label="Anterior" onClick={() => move(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button onClick={() => setBase(new Date())}>Hoje</button>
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
          const key = day.toISOString().slice(0, 10),
            items = rows.filter(
              (p) =>
                new Date(p.due_at || p.created_at).toLocaleDateString('sv-SE', {
                  timeZone: zone,
                }) === key,
            )
          return (
            <div className={'cal-day ' + (key === today ? 'today' : '')} key={key}>
              <small>
                {day.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })}
              </small>
              <b>{day.getUTCDate()}</b>
              {items.map((p) => (
                <button key={p.id} onClick={() => open(p)}>
                  {p.payload.title || p.media_name}
                </button>
              ))}
            </div>
          )
        })}
      </div>
    </section>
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
export function Accounts({
  ws,
  rows,
  done,
  problem,
  settings,
}: Actions & { ws: Item; rows: Item[]; settings: () => void }) {
  const [sim, setSim] = useState(''),
    [opening, setOpening] = useState('')
  async function connect(platform: string, accountId?: string) {
    setOpening(accountId || platform)
    try {
      const r = await rpc('accounts_connect', { platform, accountId })
      location.assign(r.url)
    } catch (e) {
      problem(e)
      setOpening('')
    }
  }
  return (
    <>
      <div className="section-top">
        <h2>Conectar uma rede</h2>
        {!ws.managed &&
          ws.role === 'owner' &&
          ws.platforms.some((p: Item) => networkSetup[p.platform] && !p.ready) && (
            <button className="text-button" onClick={settings}>
              Ativar redes em Configurações
            </button>
          )}
      </div>
      <div className="integration-grid">
        {ws.platforms.map((p: Item) => (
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
            ) : networkSetup[p.platform] ? (
              <>
                <p>
                  {p.ready
                    ? networkSetup[p.platform].detail
                    : 'Aguardando ativação pelo administrador.'}
                </p>
                <button
                  disabled={!p.ready || Boolean(opening) || ws.role === 'viewer'}
                  onClick={() => void connect(p.platform)}
                >
                  <Link2 size={15} />{' '}
                  {opening === p.platform
                    ? 'Abrindo…'
                    : 'Conectar com ' + networkSetup[p.platform].login}
                </button>
              </>
            ) : (
              <small>Indisponível nesta instalação</small>
            )}
          </section>
        ))}
      </div>
      <div className="section-top">
        <h2>Contas do workspace</h2>
      </div>
      {rows.length ? (
        rows.map((a) => (
          <div className="record" key={a.id}>
            <Network platform={a.platform} />
            <b>{a.name}</b>
            <Badge state={a.status} />
            {a.status === 'connected' ? (
              <button
                onClick={() => {
                  if (confirm('Desconectar ' + a.name + ' e remover suas métricas locais?'))
                    rpc('accounts_disconnect', { id: a.id })
                      .then(() => done('Conta desconectada.'))
                      .catch(problem)
                }}
              >
                Desconectar
              </button>
            ) : (
              a.platform !== 'simulated' && (
                <button
                  disabled={
                    Boolean(opening) ||
                    ws.role === 'viewer' ||
                    !ws.platforms.some((p: Item) => p.platform === a.platform && p.ready)
                  }
                  onClick={() => void connect(a.platform, a.id)}
                >
                  {opening === a.id ? 'Abrindo…' : 'Reconectar'}
                </button>
              )
            )}
          </div>
        ))
      ) : (
        <Empty title="Nenhuma conta conectada" detail="As contas autorizadas aparecem aqui." />
      )}
    </>
  )
}
export function Detail({
  id,
  zone,
  close,
  done,
  problem,
}: Actions & { id: string; zone: string; close: () => void }) {
  const { data: p, error } = useQuery({
      queryKey: ['detail', id],
      queryFn: () => rpc('publications_get', { id }),
      refetchInterval: 3500,
    }),
    [at, setAt] = useState(''),
    [edit, setEdit] = useState(false),
    [caption, setCaption] = useState('')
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
    <Modal title="Detalhe da publicação" close={close}>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : p ? (
        <>
          <Network platform={p.platform} />
          <h3>{p.payload.title || p.media_name}</h3>
          <p>{p.account_name}</p>
          <Badge state={p.status} />
          <blockquote>{p.payload.caption || 'Sem legenda'}</blockquote>
          {p.error && <p className="error">{p.error}</p>}
          {p.remote_id && <p>ID remoto · {p.remote_id}</p>}
          {p.remote_url && (
            <a href={p.remote_url} target="_blank" rel="noreferrer">
              Ver publicação na rede
            </a>
          )}
          <h3>Histórico</h3>
          {p.attempts.map((a: Item, i: number) => (
            <div className="record" key={i}>
              <Badge state={a.state} />
              <small>{dateLabel(a.created_at, zone)}</small>
              {a.detail}
            </div>
          ))}
          {['draft', 'scheduled'].includes(p.status) && (
            <>
              <label>
                Agendar em {zone}
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              <footer>
                <button
                  onClick={() => {
                    if (confirm('Cancelar esta publicação?'))
                      void change('publications_cancel', { version: p.version })
                  }}
                >
                  Cancelar publicação
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    try {
                      void change('publications_schedule', {
                        version: p.version,
                        timezone: zone,
                        ...(at ? { at: localInstant(at, zone) } : {}),
                      })
                    } catch (e) {
                      problem(e)
                    }
                  }}
                >
                  {at ? 'Agendar' : 'Publicar agora'}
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
          {['unknown', 'failed', 'action_required'].includes(p.status) && (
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
export function Analytics({
  accounts,
  projects,
  problem,
}: Pick<Actions, 'problem'> & { accounts: Item[]; projects: Item[] }) {
  const [acct, setAcct] = useState(''),
    [project, setProject] = useState(''),
    [platform, setPlatform] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const args = {
    accountId: acct || undefined,
    projectId: project || undefined,
    platform: platform || undefined,
    from: from ? new Date(from + 'T00:00:00').toISOString() : undefined,
    to: to ? new Date(+new Date(to + 'T00:00:00') + 86400000).toISOString() : undefined,
  }
  const [mediaId, setMediaId] = useState(''),
    [metric, setMetric] = useState('views')
  const { data: records = [], error } = useQuery({
    queryKey: ['metrics', args],
    queryFn: async () => {
      const all: Item[] = []
      for (let offset = 0; ; offset += 200) {
        const batch = await rpc('analytics_list', { ...args, limit: 200, offset })
        all.push(...batch)
        if (batch.length < 200) return all
      }
    },
  })
  const mediaChoices = new Map(records.map((r: Item) => [r.media_id, r.media_name]))
  const rows = records.filter((r: Item) => !mediaId || r.media_id === mediaId)
  const series = new Map<string, Item[]>()
  for (const r of rows)
    if (r.metric === metric && typeof r.value === 'number') {
      const values = series.get(r.publication_id) || []
      values.push(r)
      series.set(r.publication_id, values)
    }
  const latest = new Map<string, Item>()
  for (const r of rows as Item[])
    if (r.metric === 'views' && r.value != null && !latest.has(r.publication_id))
      latest.set(r.publication_id, r)
  async function download() {
    try {
      let lines = '',
        offset = 0
      for (;;) {
        const p = await rpc('analytics_csv', {
          ...args,
          mediaId: mediaId || undefined,
          offset,
          limit: 200,
        })
        lines += offset ? '\r\n' + p.csv.split('\r\n').slice(1).join('\r\n') : p.csv
        if (p.count < 200) break
        offset += 200
      }
      const href = URL.createObjectURL(
        new Blob(['\uFEFF', lines], { type: 'text/csv;charset=utf-8' }),
      )
      const a = document.createElement('a')
      a.href = href
      a.download = 'opensocial-metricas.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch (e) {
      problem(e)
    }
  }
  return (
    <>
      <div className="toolbar">
        <select
          aria-label="Plataforma"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        >
          <option value="">Todas as redes</option>
          {['youtube', 'instagram', 'simulated'].map((p) => (
            <option key={p} value={p}>
              {networks[p]}
            </option>
          ))}
        </select>
        <select aria-label="Conta" value={acct} onChange={(e) => setAcct(e.target.value)}>
          <option value="">Todas as contas</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select aria-label="Projeto" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">Todos os projetos</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Início"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <input aria-label="Fim" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select
          value={mediaId}
          aria-label="Comparar vídeo"
          onChange={(e) => setMediaId(e.target.value)}
        >
          <option value="">Todos os vídeos</option>
          {[...mediaChoices].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button onClick={download}>
          <Download size={15} /> CSV
        </button>
      </div>
      {error && <p role="alert">{error.message}</p>}
      {rows.length ? (
        <>
          <section className="panel">
            <div className="section-top">
              <h2>Evolução por destino</h2>
              <select
                aria-label="Métrica da evolução"
                value={metric}
                onChange={(e) => setMetric(e.target.value)}
              >
                {[...new Set(['views', ...rows.map((r: Item) => r.metric).filter(Boolean)])].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </div>
            {[...series].map(([id, values]) => {
              const points = [...values].sort(
                  (a, b) => +new Date(a.observed_at) - +new Date(b.observed_at),
                ),
                max = Math.max(1, ...points.map((p) => p.value))
              return (
                <figure className="metric-series" key={id}>
                  <figcaption>
                    <b>{points[0].account_name}</b> · {points[0].media_name} · {points[0].unit}
                  </figcaption>
                  <div>
                    {points.map((p, i) => (
                      <span key={i}>
                        <meter value={p.value} max={max} min={0} />
                        <small>
                          {p.slot} · {p.value}
                        </small>
                      </span>
                    ))}
                  </div>
                </figure>
              )
            })}
            {series.size === 0 && <p>Aguardando valores medidos para esta métrica.</p>}
          </section>
          <h2>Snapshots por publicação</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {['Vídeo', 'Conta', 'Métrica', 'Valor', 'Coleta'].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r: Item, i: number) => (
                  <tr key={i}>
                    <td>{r.media_name}</td>
                    <td>{r.account_name}</td>
                    <td>{r.metric || '—'}</td>
                    <td>
                      {r.value ??
                        (r.availability === 'unavailable' ? 'Indisponível' : 'Aguardando')}
                    </td>
                    <td>{r.slot || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {Object.keys(networks).map((n) => {
            const rank = [...latest.values()]
              .filter((r) => r.platform === n)
              .sort((a, b) => b.value - a.value)
            return rank.length ? (
              <section key={n}>
                <h2>Visualizações · {networks[n]}</h2>
                {rank.map((r) => (
                  <div className="rank" key={r.publication_id}>
                    <span>{r.media_name}</span>
                    <meter min={0} max={Math.max(1, rank[0].value)} value={r.value} />
                    <b>{r.value}</b>
                  </div>
                ))}
              </section>
            ) : null
          })}
        </>
      ) : (
        <Empty
          title="As métricas aparecem após a publicação"
          detail="As coletas são feitas por destino em 1 hora, 24 horas, 7 dias e 30 dias."
        />
      )}
    </>
  )
}
