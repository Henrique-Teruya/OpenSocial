'use client'
import { useQuery } from '@tanstack/react-query'
import { rpc, type Item } from './client'
export const acceptMedia = '.mp4,.mov,.mp3,.wav,.m4a,.png,.jpg,.jpeg,.webp'
export function Player({ asset, url }: { asset: Item; url: string }) {
  if (asset.metadata?.kind === 'audio')
    return <audio className="studio-player" controls preload="metadata" src={url} />
  if (asset.metadata?.kind === 'image')
    return <img className="studio-player" src={url} alt={asset.name} />
  return <video className="studio-player" controls playsInline preload="metadata" src={url} />
}
export function ResultMedia({ asset, publish }: { asset: Item; publish: (id: string) => void }) {
  const data = useQuery({
    queryKey: ['media-preview', asset.id],
    queryFn: () => rpc('media_preview', { id: asset.id }),
    refetchInterval: 480000,
  })
  return (
    <figure className="result-file">
      {data.data ? (
        <Player asset={asset} url={data.data.url} />
      ) : (
        <p>{data.error?.message || 'Carregando mídia…'}</p>
      )}
      <figcaption>
        <b>{asset.name}</b>
        <div>
          {data.data && (
            <a className="button" download={asset.name} href={data.data.url}>
              Baixar
            </a>
          )}
          {(asset.metadata?.kind || 'video') === 'video' && (
            <button onClick={() => publish(asset.id)}>Criar publicação</button>
          )}
        </div>
      </figcaption>
    </figure>
  )
}
