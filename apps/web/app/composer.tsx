'use client'
import { useState } from 'react'
import { Check, Upload, Film, Eye } from 'lucide-react'
import { Modal, Network } from './components'
import { rpc, localInstant, type Item } from './client'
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
export function Composer({
  media,
  accounts,
  projects,
  zone,
  initialMedia,
  close,
  finish,
}: {
  media: Item[]
  accounts: Item[]
  projects: Item[]
  initialMedia?: string
  zone: string
  close: () => void
  finish: (s: string) => void
}) {
  const [uploaded, setUploaded] = useState<Item[]>([]),
    [mediaId, setMedia] = useState(initialMedia || ''),
    [caption, setCaption] = useState(''),
    [tags, setTags] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [over, setOver] = useState<Record<string, Item>>({}),
    [mode, setMode] = useState('draft'),
    [at, setAt] = useState(''),
    [timezone, setZone] = useState(zone),
    [preview, setPreview] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [project, setProject] = useState(projects[0]?.id || '')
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
    const input = prepare(),
      p = await rpc('publications_preview', input)
    setPreview(p)
    if (mode !== 'draft' && p.targets.some((t: any) => t.errors.length))
      throw Error('Revise os avisos por destino.')
    const instant = mode === 'schedule' ? localInstant(at, timezone) : undefined
    if (instant && +new Date(instant) < Date.now()) throw Error('Escolha uma data futura.')
    const draft = await rpc('publications_draft', input)
    let failures = 0
    if (mode !== 'draft') {
      for (const dest of draft.publications) {
        try {
          await rpc('publications_schedule', { id: dest.id, version: 1, at: instant, timezone })
        } catch {
          failures++
        }
      }
    }
    finish(
      failures
        ? 'Rascunhos salvos. ' + failures + ' destino(s) precisam de revisão.'
        : mode === 'draft'
          ? 'Rascunho salvo.'
          : mode === 'now'
            ? 'Publicação enviada para a fila.'
            : 'Publicação agendada.',
    )
  }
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
                  {a.name}
                  <Network platform={a.platform} />
                </label>
                {selected.includes(a.id) && (
                  <details open={a.platform === 'youtube'}>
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
                            onChange={(e) => patch(a.id, 'madeForKids', e.target.value === 'true')}
                          >
                            <option value="">Escolha</option>
                            <option value="true">Sim</option>
                            <option value="false">Não</option>
                          </select>
                        </label>
                      </>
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
            <option value="draft">Salvar rascunho</option>
            <option value="schedule">Agendar</option>
            <option value="now">Publicar agora</option>
          </select>
        </label>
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
          <button className="primary" disabled={busy || !selected.length || !mediaId}>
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
