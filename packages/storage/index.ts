import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, copyFile, open } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { dataDir, Fault } from '../core/config.ts'
import { displayedStream } from '../core/video-stream.ts'
const exec = promisify(execFile)
export const maxBytes = () => Number(process.env.MAX_UPLOAD_BYTES || 536870912)
const bucket = () => process.env.S3_BUCKET || 'opensocial'
let client: S3Client | undefined
function cloud() {
  if (!process.env.S3_ENDPOINT) return
  return (client ??= new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION || 'us-east-1',
    forcePathStyle: true,
  }))
}
const root = () => resolve(dataDir(), 'media')
export async function storageReady() {
  const s = cloud()
  if (s)
    await s.send(new HeadBucketCommand({ Bucket: bucket() }), {
      abortSignal: AbortSignal.timeout(5000),
    })
  else if (!(await stat(root())).isDirectory()) throw Error('storage_unavailable')
}
export async function probeMedia(key: string) {
  const { stream } = await openMedia(key, 'bytes=0-0')
  try {
    for await (const chunk of stream) if (chunk.length) return
  } finally {
    stream.destroy()
  }
  throw Error('empty_media')
}
export async function initStorage() {
  const s = cloud()
  if (!s) return mkdir(root(), { recursive: true })
  try {
    await s.send(new HeadBucketCommand({ Bucket: bucket() }))
  } catch (e: any) {
    if (![404, 400].includes(e.$metadata?.httpStatusCode)) throw e
    await s.send(new CreateBucketCommand({ Bucket: bucket() }))
  }
}
async function mediaFormat(path: string) {
  const file = await open(path, 'r'),
    bytes = Buffer.alloc(16)
  try {
    await file.read(bytes, 0, bytes.length, 0)
  } finally {
    await file.close()
  }
  const magic = bytes.toString('latin1')
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png_pipe'
  if (bytes.readUIntBE(0, 3) === 0xffd8ff) return 'jpeg_pipe'
  if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WEBP') return 'webp_pipe'
  if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WAVE') return 'wav'
  if (magic.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return 'mp3'
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(magic.slice(4, 8))) return 'mov'
  throw new Fault('invalid_media', 'Envie MP4, MOV, MP3, WAV, M4A, PNG, JPEG ou WebP.')
}
export async function ingest(
  stream: Readable,
  key: string,
  _name?: string,
  expectedSha256?: string,
) {
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-')),
    file = join(dir, 'video')
  let size = 0
  const digest = expectedSha256 ? createHash('sha256') : undefined
  try {
    const limiter = new Transform({
      transform(chunk, _, done) {
        size += chunk.length
        digest?.update(chunk)
        done(
          size > maxBytes()
            ? new Fault('too_large', 'O arquivo ultrapassa o limite de upload.', 413)
            : null,
          chunk,
        )
      },
    })
    await pipeline(stream, limiter, createWriteStream(file))
    if (digest && digest.digest('hex') !== expectedSha256)
      throw new Fault('media_hash_mismatch', 'O arquivo mudou desde a pré-validação do lote.', 409)
    const format = await mediaFormat(file)
    let info
    try {
      const probe = await exec(
        'ffprobe',
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'file',
          '-f',
          format,
          '-show_streams',
          '-show_format',
          '-of',
          'json',
          file,
        ],
        { timeout: 30_000, maxBuffer: 1024 * 1024 },
      )
      info = JSON.parse(probe.stdout)
    } catch {
      throw new Fault('invalid_media', 'A mídia está danificada ou seu formato é incompatível.')
    }
    const video = displayedStream(
      info.streams?.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic),
    )
    const audio = info.streams.find((s: any) => s.codec_type === 'audio')
    const kind = format.endsWith('_pipe') ? 'image' : video ? 'video' : 'audio'
    const duration = kind === 'image' ? 0 : Number(info.format?.duration)
    if (
      (kind !== 'image' && !(duration > 0)) ||
      (kind !== 'audio' && (!video?.width || !video.height)) ||
      (kind === 'audio' && !audio)
    )
      throw new Fault('invalid_media', 'O arquivo não contém uma faixa de mídia válida.')
    const mime =
      (
        {
          png_pipe: 'image/png',
          jpeg_pipe: 'image/jpeg',
          webp_pipe: 'image/webp',
          wav: 'audio/wav',
          mp3: 'audio/mpeg',
        } as Record<string, string>
      )[format] ??
      (kind === 'audio'
        ? 'audio/mp4'
        : info.format.tags?.major_brand?.trim() === 'qt'
          ? 'video/quicktime'
          : 'video/mp4')
    const s = cloud()
    if (s)
      await s.send(
        new PutObjectCommand({
          Bucket: bucket(),
          Key: key,
          Body: createReadStream(file),
          ContentLength: size,
          ContentType: mime,
        }),
      )
    else {
      await mkdir(root(), { recursive: true })
      const { copyFile } = await import('node:fs/promises')
      await copyFile(file, join(root(), key))
    }
    let thumbnail = false
    if (video)
      try {
        const thumb = join(dir, 'preview.jpg')
        await renderFrame(file, thumb, 0, 480, format)
        if (s)
          await s.send(
            new PutObjectCommand({
              Bucket: bucket(),
              Key: key + '.jpg',
              Body: await readFile(thumb),
              ContentType: 'image/jpeg',
            }),
          )
        else await copyFile(thumb, join(root(), key + '.jpg'))
        thumbnail = true
      } catch {
        /* The original video remains usable when the decoder cannot generate a preview. */
      }
    return {
      thumbnail,
      kind,
      mime,
      width: video?.width ?? 0,
      height: video?.height ?? 0,
      codec: (video || audio).codec_name,
      audioCodec: info.streams.find((s: any) => s.codec_type === 'audio')?.codec_name ?? null,
      duration,
      size,
      ...(expectedSha256 && { sha256: expectedSha256 }),
      ratio: video ? video.width / video.height : null,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
export async function openMedia(
  key: string,
  range?: string,
): Promise<{ stream: Readable; size: number; contentRange?: string }> {
  const s = cloud()
  if (s) {
    const obj = await s.send(new GetObjectCommand({ Bucket: bucket(), Key: key, Range: range }))
    return {
      stream: obj.Body as Readable,
      size: obj.ContentLength!,
      contentRange: obj.ContentRange,
    }
  }
  const path = join(root(), key),
    { size } = await stat(path)
  if (!range) return { stream: createReadStream(path), size }
  const match = /^bytes=(\d+)-(\d*)$/.exec(range)
  if (!match) throw new Fault('range', 'Intervalo inválido.', 416)
  const start = Number(match[1]),
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start > end || start >= size) throw new Fault('range', 'Intervalo inválido.', 416)
  return {
    stream: createReadStream(path, { start, end }),
    size: end - start + 1,
    contentRange: 'bytes ' + start + '-' + end + '/' + size,
  }
}
export async function deleteObject(key: string) {
  const s = cloud()
  for (const objectKey of [key, key + '.jpg']) {
    if (s) await s.send(new DeleteObjectCommand({ Bucket: bucket(), Key: objectKey }))
    else await rm(join(root(), objectKey), { force: true })
  }
}

async function renderFrame(
  input: string,
  output: string,
  ms: number,
  width: number,
  format = 'mov',
) {
  await exec(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-protocol_whitelist',
      'file',
      '-ss',
      String(ms / 1000),
      '-f',
      format,
      '-i',
      input,
      '-frames:v',
      '1',
      '-vf',
      'scale=' + width + ':-2',
      '-q:v',
      '3',
      output,
    ],
    { timeout: 30000 },
  )
}
export async function coverFrame(key: string, ms: number) {
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-cover-')),
    out = join(dir, 'cover.jpg')
  try {
    let file = join(root(), key)
    if (cloud()) {
      file = join(dir, 'video.mp4')
      const media = await openMedia(key)
      await pipeline(media.stream, createWriteStream(file))
    }
    await renderFrame(file, out, ms, 720)
    return await readFile(out)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
