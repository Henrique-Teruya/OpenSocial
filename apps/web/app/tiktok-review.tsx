'use client'

import { useQuery } from '@tanstack/react-query'
import { request, rpc, type Item } from './client'
import { Player } from './media'

const privacyLabels: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Todos',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos',
  SELF_ONLY: 'Somente eu',
}
const interactions = [
  { key: 'comment', blocked: 'commentDisabled', label: 'Permitir comentários' },
  { key: 'duet', blocked: 'duetDisabled', label: 'Permitir dueto' },
  { key: 'stitch', blocked: 'stitchDisabled', label: 'Permitir costura' },
]

export function TikTokReview({
  accountId,
  mediaId,
  caption,
  settings,
  change,
  approved,
  approve,
}: {
  accountId: string
  mediaId: string
  caption: string
  settings: Item
  change: (settings: Item) => void
  approved?: boolean
  approve?: (approved: boolean) => void
}) {
  const creator = useQuery({
    queryKey: ['tiktok-creator', accountId],
    queryFn: () =>
      request('/api/social/accounts/' + encodeURIComponent(accountId) + '/tiktok-creator'),
    refetchOnMount: 'always',
    retry: false,
  })
  const media = useQuery({
    queryKey: ['media-preview', mediaId],
    queryFn: () => rpc('media_preview', { id: mediaId }),
    enabled: Boolean(mediaId && approve),
  })
  if (creator.error) return <p role="alert">{creator.error.message}</p>
  if (!creator.data) return <p>Carregando opções do TikTok…</p>

  const info = creator.data
  const privacy: string[] = info.privacy.filter(
    (level: string) =>
      !settings.brandedContent || ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(level),
  )
  const update = (key: string, value: boolean | string | undefined) =>
    change({ ...settings, [key]: value })
  const long = media.data?.metadata?.duration > info.maxDuration
  const valid =
    Boolean(media.data) &&
    !long &&
    !creator.isFetching &&
    privacy.includes(settings.privacy) &&
    caption.length <= 2200 &&
    (!settings.commercial || settings.ownBrand || settings.brandedContent) &&
    interactions.every(({ key, blocked }) => !settings[key] || !info[blocked])

  return (
    <div className="form-block">
      <p>
        <b>{info.nickname}</b> {info.username && `@${info.username}`}
      </p>
      <label>
        Quem pode ver no TikTok
        <select
          value={privacy.includes(settings.privacy) ? settings.privacy : ''}
          onChange={(e) => update('privacy', e.target.value || undefined)}
        >
          <option value="">Escolha</option>
          {privacy.map((level) => (
            <option key={level} value={level}>
              {privacyLabels[level]}
            </option>
          ))}
        </select>
      </label>
      {interactions.map(({ key, blocked, label }) => (
        <label className="check" key={key}>
          <input
            type="checkbox"
            disabled={info[blocked]}
            checked={!info[blocked] && Boolean(settings[key])}
            onChange={(e) => update(key, e.target.checked)}
          />
          {label}
        </label>
      ))}
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(settings.commercial)}
          onChange={(e) =>
            change({
              ...settings,
              commercial: e.target.checked,
              ownBrand: false,
              brandedContent: false,
            })
          }
        />
        Declarar conteúdo comercial
      </label>
      {settings.commercial && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(settings.ownBrand)}
              onChange={(e) => update('ownBrand', e.target.checked)}
            />{' '}
            Minha marca
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(settings.brandedContent)}
              disabled={
                !info.privacy.some((level: string) =>
                  ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(level),
                )
              }
              onChange={(e) =>
                change({
                  ...settings,
                  brandedContent: e.target.checked,
                  privacy:
                    e.target.checked &&
                    !['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(settings.privacy)
                      ? undefined
                      : settings.privacy,
                })
              }
            />{' '}
            Parceria paga
          </label>
          <small>
            {settings.brandedContent
              ? 'Rótulo: parceria paga.'
              : settings.ownBrand
                ? 'Rótulo: conteúdo promocional.'
                : 'Selecione sua marca ou uma parceria.'}
          </small>
        </>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(settings.aiGenerated)}
          onChange={(e) => update('aiGenerated', e.target.checked)}
        />
        Identificar conteúdo gerado por IA
      </label>
      {approve && (
        <>
          {media.data && <Player asset={media.data} url={media.data.url} />}
          {media.error && <p role="alert">{media.error.message}</p>}
          {caption && <p>{caption}</p>}
          {long && (
            <p role="alert">Este perfil aceita vídeos de até {info.maxDuration} segundos.</p>
          )}
          <small>O vídeo pode levar alguns minutos para aparecer no perfil após o envio.</small>
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(approved && valid)}
              disabled={!valid}
              onChange={(e) => approve(e.target.checked)}
            />
            Autorizo o envio deste vídeo ao TikTok com as opções selecionadas.
          </label>
          <small>
            Ao publicar, você concorda com a{' '}
            <a
              href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
              target="_blank"
              rel="noreferrer"
            >
              Política de Uso de Músicas do TikTok
            </a>
            {settings.brandedContent && (
              <>
                {' '}
                e com a{' '}
                <a
                  href="https://www.tiktok.com/legal/page/global/bc-policy/en"
                  target="_blank"
                  rel="noreferrer"
                >
                  Política de Conteúdo de Marca
                </a>
              </>
            )}
            .
          </small>
        </>
      )}
    </div>
  )
}
