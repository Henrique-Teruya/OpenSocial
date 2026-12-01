import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as pause } from 'node:timers/promises'
import { Fault } from '../../packages/core/config.ts'
import {
  batchManifest,
  localBatchManifest,
  plannedVideo,
  type BatchManifest,
} from '../../packages/core/publication-input.ts'
import { displayedStream } from '../../packages/core/video-stream.ts'
import { mediaFile, StudioClient } from './client.ts'

const exec = promisify(execFile)
type Entry = {
  itemId: string
  accountId: string | null
  mediaId: string | null
  publicationId: string | null
  state: string
  mediaStatus: string | null
  at: string
  timezone: string
  problems: { code: string; message: string; operation: string; action: string }[]
}
type Snapshot = { batchId: string; canApply: boolean; entries: Entry[] }
function recoverable(error: unknown) {
  return (
    error instanceof Fault && ['server_unavailable', 'timeout', 'not_found'].includes(error.code)
  )
}

async function digest(path: string) {
  const sum = createHash('sha256')
  for await (const bytes of createReadStream(path)) sum.update(bytes)
  return sum.digest('hex')
}

export async function prepareManifest(
  path: string,
  mediaRoot: string | undefined,
  maxBytes: number,
) {
  const manifestFile = resolve(path)
  const files = new Map<string, string>()
  const cached = new Map<
    string,
    { name: string; sha256: string; metadata: ReturnType<typeof plannedVideo.parse> }
  >()
  let input: unknown
  try {
    input = JSON.parse(await readFile(manifestFile, 'utf8'))
  } catch {
    throw new Fault('invalid_manifest', 'O manifesto precisa ser um arquivo JSON legível.')
  }
  const manifest = localBatchManifest.parse(input)
  const root = mediaRoot ? resolve(mediaRoot) : dirname(manifestFile)
  const items = []
  for (const item of manifest.items) {
    if ('mediaId' in item.source) {
      items.push(item)
      continue
    }
    let path: string
    try {
      path = await mediaFile(root, resolve(dirname(manifestFile), item.source.file))
    } catch (error) {
      if (error instanceof Fault) throw error
      throw new Fault('file_not_found', 'Arquivo indisponível para o item ' + item.itemId + '.')
    }
    files.set(item.itemId, path)
    let info = cached.get(path)
    if (!info) {
      const before = await stat(path)
      if (before.size > maxBytes)
        throw new Fault(
          'too_large',
          'O arquivo do item ' + item.itemId + ' excede o limite da instalação.',
        )
      try {
        const [sha256, probe] = await Promise.all([
          digest(path),
          exec(
            'ffprobe',
            [
              '-v',
              'error',
              '-protocol_whitelist',
              'file',
              '-f',
              'mov',
              '-show_streams',
              '-show_format',
              '-of',
              'json',
              path,
            ],
            { timeout: 30_000, maxBuffer: 1024 * 1024 },
          ),
        ])
        const properties = JSON.parse(probe.stdout)
        const video = displayedStream(
          properties.streams?.find(
            (s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic,
          ),
        )
        const audio = properties.streams?.find((s: any) => s.codec_type === 'audio')
        const metadata = plannedVideo.parse({
          mime:
            properties.format.tags?.major_brand?.trim() === 'qt' ? 'video/quicktime' : 'video/mp4',
          width: video?.width,
          height: video?.height,
          duration: Number(properties.format.duration),
          size: before.size,
          codec: video?.codec_name,
          audioCodec: audio?.codec_name ?? null,
        })
        const after = await stat(path)
        if (
          before.size !== after.size ||
          before.mtimeMs !== after.mtimeMs ||
          before.ino !== after.ino
        )
          throw new Fault(
            'media_hash_mismatch',
            'O vídeo mudou durante a pré-validação do item ' + item.itemId + '.',
          )
        info = { name: basename(path), sha256, metadata }
        cached.set(path, info)
      } catch (e) {
        if (e instanceof Fault) throw e
        if ((e as NodeJS.ErrnoException)?.code === 'ENOENT')
          throw new Fault(
            'ffprobe_missing',
            'Instale FFmpeg/FFprobe para validar os vídeos do manifesto.',
          )
        throw new Fault(
          'invalid_media',
          'O item ' + item.itemId + ' precisa de um vídeo MP4 ou MOV válido.',
        )
      }
    }
    items.push({ ...item, source: { upload: info } })
  }
  return { manifest: batchManifest.parse({ ...manifest, items }), files }
}

function status(client: StudioClient, batchId: string): Promise<Snapshot> {
  return client.call('batches_status', { batchId })
}

export async function ensureUpload(
  client: StudioClient,
  batchId: string,
  itemId: string,
  path: string,
) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const slot = await client.call('batches_upload', { batchId, itemId }, randomUUID())
    if (slot.state === 'ready') return { mediaId: slot.mediaId, state: 'ready' }
    if (slot.uploadUrl) {
      try {
        await client.upload(slot.uploadUrl, slot.mediaId, path)
        return { mediaId: slot.mediaId, state: 'ready' }
      } catch (error) {
        const current = (await status(client, batchId)).entries.find(
          (entry) => entry.itemId === itemId,
        )
        if (current?.mediaStatus === 'ready') return { mediaId: current.mediaId, state: 'ready' }
        if (!recoverable(error) && current?.mediaStatus !== 'uploading') throw error
      }
    }
    await pause(500)
  }
  throw new Fault(
    'upload_in_progress',
    'O envio deste vídeo ainda está em andamento. Consulte o lote para retomar.',
    409,
  )
}

export async function applyBatch(
  client: StudioClient,
  manifest: BatchManifest,
  files: Map<string, string>,
  emit: (event: unknown) => void,
) {
  const args = { manifest }
  const plan: Snapshot = await client.call('batches_plan', args)
  if (!plan.canApply) return { ...plan, valid: false, incomplete: true }
  try {
    await client.call('batches_register', args, 'batch-register:' + manifest.batchId)
  } catch (error) {
    if (!recoverable(error)) throw error
    // A timeout may have happened after the transaction committed.
    await status(client, manifest.batchId)
  }
  const stored = await status(client, manifest.batchId)
  const byItem = new Map<string, Entry[]>()
  for (const entry of stored.entries) {
    const entries = byItem.get(entry.itemId) ?? []
    entries.push(entry)
    byItem.set(entry.itemId, entries)
  }
  const aborts: { itemId: string; accountId: string | null; code: string }[] = []
  for (const [itemId, entries] of byItem) {
    const pending = entries.filter(
      (entry) => !entry.publicationId && ['planned', 'blocked'].includes(entry.state),
    )
    const file = files.get(itemId)
    if (pending.length && file && pending[0].mediaStatus !== 'ready') {
      try {
        await ensureUpload(client, stored.batchId, itemId, file)
      } catch (e) {
        const error =
          e instanceof Fault ? e : new Fault('upload_failed', 'O envio do vídeo falhou.')
        for (const entry of pending) {
          aborts.push({ itemId, accountId: entry.accountId, code: error.code })
          emit({
            type: 'destination',
            ...entry,
            state: 'upload_error',
            problems: [
              {
                code: error.code,
                message: error.message,
                operation: 'batches_upload',
                action: 'retry',
              },
            ],
          })
        }
        for (const entry of entries.filter((entry) => !pending.includes(entry)))
          emit({ type: 'destination', ...entry })
        continue
      }
    }
    for (const entry of entries) {
      if (!pending.includes(entry)) {
        emit({ type: 'destination', ...entry })
        continue
      }
      const params = { batchId: stored.batchId, itemId, accountId: entry.accountId }
      try {
        const result = await client.call('batches_apply', params, randomUUID())
        emit({ type: 'destination', ...result })
      } catch (e) {
        const current = recoverable(e)
          ? (await status(client, stored.batchId)).entries.find(
              (row) => row.itemId === itemId && row.accountId === entry.accountId,
            )
          : undefined
        if (current && (current.publicationId || current.state === 'awaiting_owner')) {
          emit({ type: 'destination', ...current })
          continue
        }
        const error =
          e instanceof Fault ? e : new Fault('operation_failed', 'O agendamento falhou.')
        aborts.push({ itemId, accountId: entry.accountId, code: error.code })
        emit({
          type: 'destination',
          ...entry,
          state: 'apply_error',
          problems: [
            {
              code: error.code,
              message: error.message,
              operation: 'batches_apply',
              action: 'consult_status',
            },
          ],
        })
      }
    }
  }
  const final = await status(client, stored.batchId)
  const scheduled = final.entries.filter((entry) =>
    ['scheduled', 'sending', 'processing', 'confirmed'].includes(entry.state),
  ).length
  return {
    ...final,
    valid: true,
    incomplete: scheduled !== final.entries.length || !!aborts.length,
    scheduled,
    pendingApproval: final.entries.filter((entry) => entry.state === 'awaiting_owner').length,
    aborts,
    approvalUrl: client.origin + '/estudio?view=settings&batch=' + final.batchId + '#agent-batches',
  }
}
