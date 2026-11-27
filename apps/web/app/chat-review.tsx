'use client'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './components'
import { rpc, localInstant, dateLabel, accountLabel, type Item } from './client'
import type { PublicationProposal } from './composer'

type Target = PublicationProposal['targets'][number]
type Row = {
  index: number
  mediaId: string
  target: Target
  platform: string
  account: string
  caption: string
  tags: string
  mode: PublicationProposal['mode']
  timezone: string
  localTime: string
  slot: Item
}
function Video({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ['chat-video-preview', id],
    queryFn: () => rpc('media_preview', { id }),
  })
  return q.data ? (
    <details>
      <summary>{q.data.name}</summary>
      <video controls playsInline preload="none" className="studio-player" src={q.data.url} />
    </details>
  ) : (
    <p>{q.error?.message || 'Carregando vídeo…'}</p>
  )
}
export function ChatReview({
  run,
  accounts,
  timezone,
  close,
  done,
}: {
  run: Item
  accounts: Item[]
  timezone: string
  close: () => void
  done: () => void
}) {
  const qc = useQueryClient()
  const [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const preview = useQuery({
    queryKey: ['chat-review', run.id, timezone],
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const result: Row[] = [],
        last = new Map<string, string>()
      for (const [index, p] of (run.proposals as PublicationProposal[]).entries()) {
        for (const target of p.targets) {
          const a = accounts.find((a) => a.id === target.accountId)
          if (!a) throw Error('Uma conta desta proposta está indisponível.')
          if (a.platform === 'tiktok') continue
          const tz = p.timezone || timezone
          const slot = await rpc('publications_suggest_time', {
            accountId: a.id,
            timezone: tz,
            after: last.get(a.id),
          }).catch((e: Error) => ({ error: e.message }))
          if (p.mode === 'best' && slot.at) last.set(a.id, slot.at)
          result.push({
            index,
            mediaId: p.mediaId,
            target: { ...target },
            platform: a.platform,
            account: accountLabel(a.name, a.handle),
            caption: p.caption,
            tags: p.hashtags.join(' '),
            mode: p.mode,
            timezone: tz,
            localTime: p.localTime || '',
            slot,
          })
        }
      }
      return result
    },
  })
  useEffect(() => {
    if (preview.data) setRows(preview.data)
  }, [preview.data])
  function patch(index: number, changes: Partial<Row>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...changes } : r)))
  }
  async function confirm() {
    setBusy(true)
    setError('')
    try {
      const posts = rows.map((row) => {
        if (row.mode === 'best' && !row.slot.at)
          throw Error(row.slot.error || 'Escolha outro horário para esta conta.')
        const { accountId, ...options } = row.target
        return {
          index: row.index,
          accountId,
          options,
          caption: row.caption,
          hashtags: row.tags.split(/[\s,]+/).filter(Boolean),
          mode: row.mode,
          timezone: row.timezone,
          at:
            row.mode === 'best'
              ? row.slot.at
              : row.mode === 'schedule'
                ? localInstant(row.localTime, row.timezone)
                : undefined,
        }
      })
      await rpc('chats_confirm', { id: run.id, posts })
      await qc.invalidateQueries()
      done()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Revisar publicações" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void confirm()
        }}
      >
        {preview.isLoading && <p role="status">Conferindo vídeos e horários…</p>}
        {rows.map((row, i) => (
          <fieldset key={row.index + '-' + row.target.accountId} disabled={busy}>
            <legend>{row.account}</legend>
            <Video id={row.mediaId} />
            <label>
              Legenda
              <textarea
                value={row.caption}
                onChange={(e) => patch(i, { caption: e.target.value })}
              />
            </label>
            <label>
              Hashtags
              <input value={row.tags} onChange={(e) => patch(i, { tags: e.target.value })} />
            </label>
            {row.platform === 'youtube' && (
              <>
                <label>
                  Título
                  <input
                    required
                    maxLength={100}
                    value={row.target.title || ''}
                    onChange={(e) => patch(i, { target: { ...row.target, title: e.target.value } })}
                  />
                </label>
                <label>
                  Visibilidade
                  <select
                    required
                    value={row.target.visibility || ''}
                    onChange={(e) =>
                      patch(i, {
                        target: {
                          ...row.target,
                          visibility: e.target.value as Target['visibility'],
                        },
                      })
                    }
                  >
                    <option value="">Escolha…</option>
                    <option value="private">Privado</option>
                    <option value="unlisted">Não listado</option>
                    <option value="public">Público</option>
                  </select>
                </label>
                <label>
                  Conteúdo para crianças
                  <select
                    required
                    value={
                      row.target.madeForKids === undefined ? '' : String(row.target.madeForKids)
                    }
                    onChange={(e) =>
                      patch(i, {
                        target: {
                          ...row.target,
                          madeForKids:
                            e.target.value === '' ? undefined : e.target.value === 'true',
                        },
                      })
                    }
                  >
                    <option value="">Escolha…</option>
                    <option value="true">Sim</option>
                    <option value="false">Não</option>
                  </select>
                </label>
              </>
            )}
            <label>
              Quando publicar
              <select
                value={row.mode}
                onChange={(e) => patch(i, { mode: e.target.value as Row['mode'] })}
              >
                <option value="best">Melhor horário</option>
                <option value="schedule">Escolher horário</option>
                <option value="now">Publicar agora</option>
              </select>
            </label>
            {row.mode === 'best' && !row.slot.at && <p role="alert">{row.slot.error}</p>}
            {row.mode === 'best' && row.slot.at && (
              <p>
                {dateLabel(row.slot.at, row.timezone)} · {row.timezone} ·{' '}
                {row.slot.source === 'history'
                  ? 'Histórico da conta (' + row.slot.sampleSize + ' observações)'
                  : row.slot.source === 'preferences'
                    ? 'Preferência da conta'
                    : 'Estimativa'}
              </p>
            )}
            {row.mode === 'schedule' && (
              <label>
                Data e hora · {row.timezone}
                <input
                  required
                  type="datetime-local"
                  value={row.localTime}
                  onChange={(e) => patch(i, { localTime: e.target.value })}
                />
              </label>
            )}
          </fieldset>
        ))}
        {(error || preview.error) && (
          <p role="alert" className="error">
            {error || preview.error?.message}
          </p>
        )}
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Voltar
          </button>
          <button
            className="primary"
            disabled={busy || !rows.length || preview.isFetching}
            type="submit"
          >
            {busy ? 'Registrando…' : 'Confirmar ' + rows.length + ' destino(s)'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
