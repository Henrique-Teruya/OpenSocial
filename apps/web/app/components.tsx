'use client'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowUpRight,
  X,
  Film,
  CalendarDays,
  Radio,
  Instagram,
  Youtube,
  AudioLines,
  Layers2,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import logo from '../public/opensocial-ai-dois-picos-barras-120.png'
import { accountLabel, networks, statusNames, dateLabel, type Item } from './client'
export function Brand() {
  return (
    <div className="brand">
      <img className="brand-icon" src={logo.src} alt="" width={35} height={35} />
      Open<span className="brand-light">Social</span>
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  returnFocus,
}: {
  title: string
  close: () => void
  children: ReactNode
  returnFocus?: HTMLElement
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="modal"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (returnFocus?.isConnected) {
              event.preventDefault()
              returnFocus.focus()
            }
          }}
        >
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button className="icon" aria-label="Fechar">
                <X size={20} />
              </button>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Badge({ state }: { state: string }) {
  return (
    <span className={'badge ' + state}>
      <i />
      {statusNames[state] || state}
    </span>
  )
}
export function Network({ platform }: { platform: string }) {
  const Icon = platform === 'youtube' ? Youtube : platform === 'instagram' ? Instagram : Radio
  return (
    <span className="network">
      <Icon size={15} />
      {networks[platform] || platform}
    </span>
  )
}
export function Empty({
  title,
  detail,
  action,
  run,
}: {
  title: string
  detail?: string
  action?: string
  run?: () => void
}) {
  return (
    <div className="empty">
      <div className="empty-mark">
        <Layers2 size={24} />
      </div>
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {action && (
        <button className="text-button" onClick={run}>
          {action} <ArrowUpRight size={15} />
        </button>
      )}
    </div>
  )
}
export function PostList({
  rows,
  open,
  zone,
  timeOnly = false,
}: {
  rows: Item[]
  open: (i: Item, trigger: HTMLButtonElement) => void
  zone: string
  timeOnly?: boolean
}) {
  const clock = timeOnly
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
    : null
  return (
    <div className="post-list">
      {rows.map((p) => (
        <button className="post" key={p.id} onClick={(event) => open(p, event.currentTarget)}>
          <span className="film-icon">
            <Film size={19} />
          </span>
          <span className="post-main">
            <b>{p.payload.title || p.media_name}</b>
            <small>
              {accountLabel(p.account_name, p.account_handle)} · {networks[p.platform]}
            </small>
          </span>
          <span className="when">
            {clock
              ? clock.format(new Date(p.due_at || p.created_at))
              : dateLabel(p.due_at || p.created_at, zone)}
          </span>
          <Badge state={p.status} />
          <ArrowUpRight size={16} />
        </button>
      ))}
    </div>
  )
}
export function Timeline({
  rows,
  zone,
  open,
}: {
  rows: Item[]
  zone: string
  open: (i: Item) => void
}) {
  const [active, setActive] = useState(0),
    [now, setNow] = useState<Date | null>(null)
  useEffect(() => setNow(new Date()), [])
  if (!now) return null
  const dayKey = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: zone })
  const days = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() + i * 86400000))
  const selected = rows.filter(
    (p) => p.due_at && dayKey(new Date(p.due_at)) === dayKey(days[active]),
  )
  return (
    <section className="timeline">
      <div className="section-top">
        <h2>Esta semana</h2>
        <span className="timezone">
          <CalendarDays size={14} />
          {now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: zone })}
        </span>
      </div>
      <div className="days">
        {days.map((d, i) => {
          const count = rows.filter(
            (p) => p.due_at && dayKey(new Date(p.due_at)) === dayKey(d),
          ).length
          return (
            <button
              key={i}
              className={i === active ? 'selected' : ''}
              aria-pressed={active === i}
              onClick={() => setActive(i)}
            >
              <small>
                {i === 0
                  ? 'Hoje'
                  : d
                      .toLocaleDateString('pt-BR', { weekday: 'short', timeZone: zone })
                      .replace('.', '')}
              </small>
              <strong>{d.toLocaleDateString('pt-BR', { day: '2-digit', timeZone: zone })}</strong>
              <span className={count ? 'has-events' : ''} aria-label={count + ' publicações'} />
            </button>
          )
        })}
      </div>
      <div className="day-posts">
        {selected.length ? (
          <PostList rows={selected} zone={zone} open={open} />
        ) : (
          <span>
            <AudioLines size={16} /> Nenhuma publicação programada para este dia.
          </span>
        )}
      </div>
    </section>
  )
}
