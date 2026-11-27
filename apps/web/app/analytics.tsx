'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { accountLabel, networks, rpc, type Item } from './client'

const platforms = ['youtube', 'instagram', 'tiktok']
const metrics = [
  { key: 'views', label: 'Visualizações', color: '#3984ce' },
  { key: 'likes', label: 'Curtidas', color: '#cf576b' },
  { key: 'comments', label: 'Comentários', color: '#359485' },
] as const
const followerColor = '#9462cb'
type Point = {
  day: string
  views: number | null
  likes: number | null
  comments: number | null
  followers?: number | null
}
type Overview = {
  overview: Point[]
  accounts: { accountId: string; points: Point[] }[]
  ranking: { platform: string; views: number }[]
}

const integers = new Intl.NumberFormat('pt-BR')
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact' })
const date = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
})
const formatDay = (day: string) => date.format(new Date(day + 'T12:00:00Z'))
const formatCount = (value: number | null | undefined) =>
  value == null ? '—' : integers.format(value)

function chartLimit(max: number) {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, max)))
  return [2, 4, 10].find((n) => n * magnitude >= max)! * magnitude
}

function HistoryChart({ points, audienceLabel }: { points: Point[]; audienceLabel?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const plotRef = useRef<HTMLDivElement>(null)
  const [selectedDay, setSelectedDay] = useState('')
  const first = points[0]
  const last = points.at(-1)
  const current = points.find((point) => point.day === selectedDay) ?? last
  const singleDay = points.length === 1
  const hasAudience = Boolean(audienceLabel && points.some((point) => point.followers != null))
  const max = chartLimit(
    points.reduce((max, p) => Math.max(max, p.views ?? 0, p.likes ?? 0, p.comments ?? 0), 0),
  )
  const audienceMax = chartLimit(points.reduce((max, p) => Math.max(max, p.followers ?? 0), 0))

  useEffect(() => {
    const canvas = canvasRef.current
    const plot = plotRef.current
    if (!canvas || !plot || !first || !last || !current) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const start = Date.parse(first.day)
    const span = Date.parse(last.day) - start
    const draw = () => {
      const { width, height } = plot.getBoundingClientRect()
      if (!width || !height) return
      const ratio = window.devicePixelRatio || 1
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      ctx.scale(ratio, ratio)
      const x = (day: string) =>
        span ? 8 + ((Date.parse(day) - start) / span) * (width - 16) : width / 2
      const y = (value: number, top: number) => height - 8 - (value / top) * (height - 16)
      const style = getComputedStyle(canvas)
      ctx.strokeStyle = style.getPropertyValue('--line')
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const tick of [0, max / 2, max]) {
        ctx.moveTo(0, y(tick, max))
        ctx.lineTo(width, y(tick, max))
      }
      ctx.stroke()
      ctx.strokeStyle = style.getPropertyValue('--muted')
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(x(current.day), 8)
      ctx.lineTo(x(current.day), height - 8)
      ctx.stroke()
      const lines = hasAudience
        ? [...metrics, { key: 'followers' as const, color: followerColor }]
        : metrics
      for (const { key, color } of lines) {
        const top = key === 'followers' ? audienceMax : max
        const values = points.filter((point) => point[key] != null)
        ctx.strokeStyle = color
        ctx.fillStyle = color
        ctx.lineWidth = 2.5
        ctx.setLineDash(key === 'followers' ? [5, 4] : [])
        ctx.lineJoin = 'round'
        ctx.beginPath()
        values.forEach((point, i) => {
          const px = x(point.day),
            py = y(point[key]!, top)
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        })
        ctx.stroke()
        for (const point of values) {
          const highlighted = singleDay || point.day === current.day || values.length === 1
          ctx.beginPath()
          ctx.arc(x(point.day), y(point[key]!, top), highlighted ? 5 : 2, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    draw()
    const resize = new ResizeObserver(draw)
    resize.observe(plot)
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => {
      resize.disconnect()
      theme.disconnect()
    }
  }, [points, first, last, current, max, hasAudience, audienceMax, singleDay])

  if (!first || !last || !current)
    return <p className="chart-empty">Ainda não há medições neste período.</p>
  const series = audienceLabel
    ? [...metrics, { key: 'followers' as const, label: audienceLabel, color: followerColor }]
    : metrics
  return (
    <figure className="analytics-figure">
      <dl className="analytics-legend" aria-label={`Métricas de ${formatDay(current.day)}`}>
        {series.map(({ key, label, color }) => (
          <div key={key}>
            <dt>
              <i style={{ backgroundColor: color }} />
              {label}
            </dt>
            <dd>{formatCount(current[key])}</dd>
          </div>
        ))}
      </dl>
      <div className="analytics-plot">
        <div className="analytics-scale" aria-hidden="true">
          {[max, max / 2, 0].map((tick) => (
            <span key={tick}>{compact.format(tick)}</span>
          ))}
        </div>
        <div className="analytics-plot-track" ref={plotRef}>
          <canvas ref={canvasRef} aria-hidden="true" />
        </div>
        {hasAudience && (
          <div className="analytics-scale audience" aria-hidden="true">
            {[audienceMax, audienceMax / 2, 0].map((tick) => (
              <span key={tick}>{compact.format(tick)}</span>
            ))}
          </div>
        )}
      </div>
      {singleDay ? (
        <figcaption className="analytics-single-day">
          <strong>{formatDay(current.day)}</strong>
          <span>
            Primeiro dia com dados no período. A linha aparece a partir da segunda coleta diária.
          </span>
        </figcaption>
      ) : (
        <figcaption>
          <span>{formatDay(first.day)}</span>
          <label className="chart-scrubber">
            <span className="sr-only">Data no gráfico</span>
            <input
              type="range"
              min={0}
              max={points.length - 1}
              value={points.indexOf(current)}
              aria-valuetext={formatDay(current.day)}
              onChange={(event) => setSelectedDay(points[Number(event.target.value)].day)}
            />
            <span>{formatDay(current.day)}</span>
          </label>
          <span>{formatDay(last.day)}</span>
        </figcaption>
      )}
    </figure>
  )
}

function NetworkHistory({
  platform,
  accounts,
  data,
}: {
  platform: string
  accounts: Item[]
  data: Overview['accounts']
}) {
  const [selected, setSelected] = useState('')
  const account = accounts.find((a) => a.id === selected) ?? accounts[0]
  const points = data.find((row) => row.accountId === account.id)?.points ?? []
  const name = networks[platform]
  return (
    <section className="panel analytics-network" aria-label={`Evolução no ${name}`}>
      <div className="section-top">
        <h2>{name}</h2>
        {accounts.length > 1 ? (
          <select
            aria-label={`Conta do ${name}`}
            value={account.id}
            onChange={(event) => setSelected(event.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a.name, a.handle)}
              </option>
            ))}
          </select>
        ) : (
          <small>{accountLabel(account.name, account.handle)}</small>
        )}
      </div>
      <HistoryChart
        key={account.id}
        points={points}
        audienceLabel={platform === 'youtube' ? 'Inscritos' : 'Seguidores'}
      />
      {!points.some((point) => point.followers != null) && (
        <small className="analytics-note">
          O histórico de {platform === 'youtube' ? 'inscritos' : 'seguidores'} começa na primeira
          coleta autorizada.
        </small>
      )}
    </section>
  )
}

export function Analytics({ accounts, zone }: { accounts: Item[]; zone: string }) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: zone })
  const [from, setFrom] = useState(() => {
    const start = new Date(today + 'T12:00:00Z')
    start.setUTCDate(start.getUTCDate() - 29)
    return start.toISOString().slice(0, 10)
  })
  const [to, setTo] = useState(today)
  const [platform, setPlatform] = useState('')
  const [accountId, setAccountId] = useState('')
  const valid = Boolean(from && to && from <= to)
  const accountOptions = accounts.filter(
    (a) =>
      platforms.includes(a.platform) &&
      a.status === 'connected' &&
      (!platform || a.platform === platform),
  )
  const filteredAccounts = accountOptions.filter((a) => !accountId || a.id === accountId)
  const args = {
    timezone: zone,
    from,
    to,
    platform: platform || undefined,
    accountId: accountId || undefined,
  }
  const { data, isPending, error } = useQuery<Overview>({
    queryKey: ['analytics-overview', args],
    queryFn: () => rpc('analytics_overview', args),
    enabled: valid,
  })
  const ranked = data?.ranking ?? []
  const rankedPlatforms = new Set(ranked.map((row) => row.platform))
  const withoutViews = platforms.filter(
    (p) => !rankedPlatforms.has(p) && filteredAccounts.some((a) => a.platform === p),
  )
  return (
    <>
      <div className="toolbar analytics-filters">
        <label>
          Rede
          <select
            aria-label="Rede"
            value={platform}
            onChange={(event) => {
              setPlatform(event.target.value)
              setAccountId('')
            }}
          >
            <option value="">Todas as redes</option>
            {platforms.map((p) => (
              <option key={p} value={p}>
                {networks[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Conta
          <select
            aria-label="Conta"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">Todas as contas</option>
            {accountOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a.name, a.handle)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Data inicial
          <input
            aria-label="Data inicial"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label>
          Data final
          <input
            aria-label="Data final"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
      </div>
      {!valid && (
        <p role="alert">Informe um período com a data final igual ou posterior à inicial.</p>
      )}
      {valid && isPending && <p role="status">Carregando métricas…</p>}
      {error && <p role="alert">{error.message}</p>}
      {valid && data && (
        <>
          <section className="panel analytics-summary" aria-label="Evolução de todos os vídeos">
            <h2>Evolução de todos os vídeos</h2>
            <p className="analytics-note">
              Soma das últimas contagens por vídeo medidas até cada data no período.
            </p>
            <HistoryChart points={data.overview} />
          </section>
          {filteredAccounts.length > 0 && (
            <div className="analytics-networks">
              {platforms.map((p) => {
                const choices = filteredAccounts.filter((a) => a.platform === p)
                return choices.length ? (
                  <NetworkHistory key={p} platform={p} accounts={choices} data={data.accounts} />
                ) : null
              })}
            </div>
          )}
          <section className="panel" aria-label="Visualizações por rede">
            <h2>Visualizações por rede</h2>
            <p className="analytics-note">
              Última contagem medida de cada vídeo no período, somada por rede.
            </p>
            {ranked.length + withoutViews.length > 0 ? (
              <ol className="analytics-ranking">
                {ranked.map(({ platform, views }) => (
                  <li key={platform}>
                    <span>{networks[platform]}</span>
                    <div aria-hidden="true">
                      <i style={{ width: (views / Math.max(1, ranked[0].views)) * 100 + '%' }} />
                    </div>
                    <b>{formatCount(views)}</b>
                  </li>
                ))}
                {withoutViews.map((platform) => (
                  <li key={platform}>
                    <span>{networks[platform]}</span>
                    <div aria-hidden="true" />
                    <small>Sem medição</small>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="chart-empty">Ainda não há medições neste período.</p>
            )}
          </section>
        </>
      )}
    </>
  )
}
