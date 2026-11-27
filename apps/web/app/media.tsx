'use client'
import type { Item } from './client'
export const acceptMedia = '.mp4,.mov,.mp3,.wav,.m4a,.png,.jpg,.jpeg,.webp'
export function Player({ asset, url }: { asset: Item; url: string }) {
  if (asset.metadata?.kind === 'audio')
    return <audio className="studio-player" controls preload="metadata" src={url} />
  if (asset.metadata?.kind === 'image')
    return <img className="studio-player" src={url} alt={asset.name} />
  return <video className="studio-player" controls playsInline preload="metadata" src={url} />
}
