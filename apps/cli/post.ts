import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { id, iso, zone } from '../../packages/core/catalog.ts'
import { Fault } from '../../packages/core/config.ts'
import { publicationOptions } from '../../packages/core/publication-input.ts'
import type { StudioClient } from './client.ts'

const post = z.strictObject({
  mediaId: id,
  caption: z.string().max(12000).default(''),
  hashtags: z.array(z.string().max(100)).max(100).default([]),
  target: publicationOptions.extend({ accountId: id }),
  timezone: zone,
  mode: z.enum(['best', 'schedule', 'now']).default('best'),
  at: iso.optional(),
})

// A preview returns a stable key and instant; repeat the confirmation with both after an interruption.
export async function postOne(
  client: StudioClient,
  path: string,
  confirm: boolean,
  key?: string,
  reviewedAt?: string,
) {
  const input = post.parse(JSON.parse(await readFile(path, 'utf8')))
  const { mediaId, caption, hashtags, target, timezone, mode } = input
  if (key !== undefined && (!key.trim() || key.length > 140))
    throw new Fault('invalid_input', 'Use uma chave de até 140 caracteres.')
  if (confirm && !key) throw new Fault('invalid_input', 'Use --key com a chave da prévia.')
  const requestKey = key ?? randomUUID()
  let at = reviewedAt ?? input.at
  if (at) iso.parse(at)
  if ((mode === 'now' && at) || (mode === 'schedule' && !at) || (mode === 'best' && confirm && !at))
    throw new Fault(
      'invalid_input',
      'Revise a data com --at para agendar ou omita a data em modo now.',
    )
  const suggestion =
    mode === 'best' && !at
      ? await client.call('publications_suggest_time', { accountId: target.accountId, timezone })
      : undefined
  at ??= suggestion?.at
  const compose = { mediaId, caption, hashtags, targets: [target] }
  const preview = await client.call('publications_preview', compose)
  const dest = preview.targets[0]
  if (!confirm) return { state: 'preview', requestKey, at, mode, timezone, suggestion, ...preview }
  if (dest.platform !== 'tiktok' && dest.errors.length)
    throw new Fault('incompatible', dest.errors.join(' '))
  const draft = await client.call('publications_draft', compose, requestKey + '-draft')
  const id = draft.publications[0].id
  const connection = await client.call('agents_connection')
  if (
    dest.platform === 'tiktok' ||
    (at && connection.expiresAt && Date.parse(at) >= Date.parse(connection.expiresAt))
  ) {
    const url = new URL('/estudio', client.origin)
    url.searchParams.set('view', 'publications')
    url.searchParams.set('publication', id)
    if (at) url.searchParams.set('reviewAt', at)
    return { state: 'action_required', id, at, timezone, reviewUrl: url.href }
  }
  return await client.call(
    'publications_schedule',
    { id, version: 1, at, timezone, mode },
    requestKey + '-schedule',
  )
}
