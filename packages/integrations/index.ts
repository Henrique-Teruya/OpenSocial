import { createHash } from 'node:crypto'
import { Fault, origin, previewUrl, seal, unseal } from '../core/config.ts'
import { openMedia, coverFrame } from '../storage/index.ts'
import type { Database, Row, Sql } from '../database/index.ts'

import { billingMode } from '../core/subscriptions.ts'
export type SocialPlatform = 'youtube' | 'instagram' | 'tiktok'
export type Platform = SocialPlatform | 'simulated'
export type AppKeys = { clientId: string; clientSecret: string }
export async function appKeys(q: Sql, w: string, p: SocialPlatform): Promise<AppKeys> {
  if (billingMode() !== 'local') return environmentKeys(p)
  const [row] = await q.query(
    'SELECT config FROM social_apps WHERE workspace_id=$1 AND platform=$2',
    [w, p],
  )
  return row ? unseal(row.config) : environmentKeys(p)
}
function environmentKeys(p: string) {
  return {
    clientId: process.env[p.toUpperCase() + '_CLIENT_ID'] || '',
    clientSecret: process.env[p.toUpperCase() + '_CLIENT_SECRET'] || '',
  }
}
const google = 'https://www.googleapis.com/auth/'
export const needed = {
  youtube: ['youtube.upload', 'youtube.readonly', 'yt-analytics.readonly'].map((s) => google + s),
  instagram: [
    'instagram_business_basic',
    'instagram_business_content_publish',
    'instagram_business_manage_insights',
  ],
  tiktok: ['user.info.basic'],
  simulated: [] as string[],
}
const graph = () => 'https://graph.instagram.com/' + (process.env.META_VERSION || 'v27.0')
export const socialCallback = (p: string) => origin() + '/api/social/' + p + '/callback'
export function callbackAllowed(platform: string) {
  const url = new URL(origin())
  return (
    url.protocol === 'https:' ||
    (platform === 'youtube' &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
}
export function configured(p: string) {
  if (p === 'simulated') return process.env.ENABLE_SIMULATED === 'true'
  return (
    ['youtube', 'instagram', 'tiktok'].includes(p) &&
    Boolean(
      process.env[p.toUpperCase() + '_CLIENT_ID'] &&
      process.env[p.toUpperCase() + '_CLIENT_SECRET'],
    )
  )
}
export function consentUrl(
  p: SocialPlatform,
  state: string,
  verifier: string,
  keys = environmentKeys(p),
) {
  if (!keys.clientId || !keys.clientSecret)
    throw new Fault('configuration_required', 'Esta rede aguarda ativação pelo administrador.')
  if (!callbackAllowed(p))
    throw new Fault('https_required', 'Esta rede aguarda a ativação do HTTPS pelo administrador.')
  const url = new URL(
    p === 'youtube'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : p === 'tiktok'
        ? 'https://www.tiktok.com/v2/auth/authorize/'
        : 'https://www.instagram.com/oauth/authorize',
  )
  url.search = new URLSearchParams({
    [p === 'tiktok' ? 'client_key' : 'client_id']: keys.clientId,
    redirect_uri: socialCallback(p),
    response_type: 'code',
    state,
    scope: needed[p].join(p === 'youtube' ? ' ' : ','),
  }).toString()
  if (p === 'youtube') {
    url.searchParams.set('access_type', 'offline')
    url.searchParams.set('prompt', 'select_account consent')
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(verifier).digest('base64url'),
    )
  } else if (p === 'instagram') url.searchParams.set('enable_fb_login', '0')
  return url.toString()
}
export class ProviderError extends Error {
  constructor(
    public status: number,
    public delay = 0,
  ) {
    super('A API da rede respondeu com HTTP ' + status + '.')
  }
}
async function checked(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(90_000) })
  if (!res.ok) {
    const header = res.headers.get('retry-after')
    const delay = header
      ? /^\d+$/.test(header)
        ? Number(header) * 1000
        : Math.max(0, Date.parse(header) - Date.now())
      : 0
    const reason = await res.json().catch(() => null)
    const status =
      reason?.error === 'invalid_grant' || reason?.error?.code === 190 ? 401 : res.status
    throw new ProviderError(status, Number.isFinite(delay) ? delay : 0)
  }
  return res
}
const json = async (url: string, init: RequestInit = {}) =>
  (await checked(url, init)).json() as Promise<any>
const auth = (access: string) => ({ Authorization: 'Bearer ' + access })
const form = (data: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(data) })
export async function exchange(
  p: SocialPlatform,
  code: string,
  verifier: string,
  keys = environmentKeys(p),
) {
  const creds = {
    client_id: keys.clientId,
    client_secret: keys.clientSecret,
    redirect_uri: socialCallback(p),
    code,
    grant_type: 'authorization_code',
  }
  if (p === 'youtube') {
    const t = await json(
      'https://oauth2.googleapis.com/token',
      form({ ...creds, code_verifier: verifier }),
    )
    const me = await json('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      headers: auth(t.access_token),
    })
    const c = me.items?.[0]
    if (!c)
      throw new Fault('channel_required', 'A conta autorizada precisa ter um canal do YouTube.')
    return {
      id: c.id,
      name: c.snippet.title,
      scopes: String(t.scope || '').split(' '),
      credentials: { ...t, app: keys, expires: Date.now() + 1000 * t.expires_in },
    }
  }
  if (p === 'tiktok') {
    const { client_id, ...rest } = creds
    const t = await json(
      'https://open.tiktokapis.com/v2/oauth/token/',
      form({ ...rest, client_key: client_id }),
    )
    if (!t.access_token || !t.open_id)
      throw new Fault('connection_failed', 'O TikTok recusou a conexão.')
    const profile = await json(
      'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',
      { headers: auth(t.access_token) },
    )
    if (!profile.data?.user || profile.data.user.open_id !== t.open_id)
      throw new Fault('connection_failed', 'O TikTok não confirmou a identidade.')
    return {
      id: t.open_id as string,
      name: profile.data.user.display_name as string,
      scopes: String(t.scope || '').split(','),
      credentials: { ...t, app: keys, expires: Date.now() + t.expires_in * 1000 },
    }
  }
  const body = new FormData()
  for (const [key, value] of Object.entries(creds)) body.append(key, value)
  const exchanged = await json('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body,
  })
  const temp = exchanged.data?.[0] || exchanged
  if (!temp.access_token)
    throw new Fault('connection_failed', 'O Instagram não concedeu acesso a esta conta.')
  const long = await json(
    'https://graph.instagram.com/access_token?' +
      new URLSearchParams({
        grant_type: 'ig_exchange_token',
        client_secret: creds.client_secret,
        access_token: temp.access_token,
      }),
  )
  const me = await json(graph() + '/me?fields=user_id,username', {
    headers: auth(long.access_token),
  })
  return {
    id: String(me.user_id || me.id),
    name: me.username,
    scopes: Array.isArray(temp.permissions)
      ? temp.permissions
      : String(temp.permissions || '').split(','),
    credentials: { ...long, expires: Date.now() + 1000 * long.expires_in },
  }
}
export async function accessToken(db: Database, a: Row) {
  return db.tx(async (tx) => {
    const row = (
      await tx.query('SELECT sealed FROM credentials WHERE account_id=$1 FOR UPDATE', [a.id])
    )[0]
    if (!row) throw new ProviderError(401)
    const t = unseal(row.sealed)
    if (t.expires > Date.now() + (a.platform === 'instagram' ? 7 * 86400000 : 120000))
      return t.access_token as string
    const next =
      a.platform === 'youtube'
        ? await json(
            'https://oauth2.googleapis.com/token',
            form({
              client_id: t.app?.clientId || process.env.YOUTUBE_CLIENT_ID!,
              client_secret: t.app?.clientSecret || process.env.YOUTUBE_CLIENT_SECRET!,
              grant_type: 'refresh_token',
              refresh_token: t.refresh_token,
            }),
          )
        : a.platform === 'tiktok'
          ? await json(
              'https://open.tiktokapis.com/v2/oauth/token/',
              form({
                client_key: t.app?.clientId || process.env.TIKTOK_CLIENT_ID!,
                client_secret: t.app?.clientSecret || process.env.TIKTOK_CLIENT_SECRET!,
                grant_type: 'refresh_token',
                refresh_token: t.refresh_token,
              }),
            )
          : await json(
              'https://graph.instagram.com/refresh_access_token?' +
                new URLSearchParams({
                  grant_type: 'ig_refresh_token',
                  access_token: t.access_token,
                }),
            )
    await tx.query('UPDATE credentials SET sealed=$2 WHERE account_id=$1', [
      a.id,
      seal({ ...t, ...next, expires: Date.now() + next.expires_in * 1000 }),
    ])
    return next.access_token as string
  })
}
export function issues(platform: string, meta: Row, payload: Row): string[] {
  const result: string[] = []
  if (payload.coverMs !== undefined && payload.coverMs >= meta.duration * 1000)
    result.push('Escolha um quadro dentro da duração do vídeo.')
  if (platform === 'youtube') {
    if (!payload.title?.trim() || payload.title.length > 100)
      result.push('Informe um título de até 100 caracteres para o YouTube.')
    if ((payload.caption || '').length > 5000) result.push('A descrição excede 5.000 caracteres.')
    if (!['public', 'unlisted', 'private'].includes(payload.visibility))
      result.push('Escolha a visibilidade no YouTube.')
    if (typeof payload.madeForKids !== 'boolean')
      result.push('Informe se o vídeo é dirigido a crianças.')
  }
  if (platform === 'instagram') {
    if (meta.codec !== 'h264' && meta.codec !== 'hevc')
      result.push('O Reel precisa usar H.264 ou HEVC.')
    if (meta.duration < 3 || meta.duration > 900)
      result.push('Use um Reel entre 3 segundos e 15 minutos.')
    if (meta.audioCodec && meta.audioCodec !== 'aac') result.push('Use áudio AAC no Reel.')
    if ((payload.caption || '').length > 2200) result.push('A legenda excede 2.200 caracteres.')
    if (!origin().startsWith('https://'))
      result.push('Configure uma URL pública HTTPS para a Meta buscar o vídeo.')
  }
  return result
}
export function capabilities(a: Row) {
  const granted = (a.scopes || []) as string[]
  const has = (s: string) => granted.includes(s)
  const connected =
    a.status === 'connected' && (a.platform !== 'simulated' || configured('simulated'))
  return {
    connected,
    publish:
      connected &&
      a.platform !== 'tiktok' &&
      (a.platform === 'simulated' ||
        has(
          a.platform === 'youtube'
            ? google + 'youtube.upload'
            : 'instagram_business_content_publish',
        )),
    analytics:
      connected &&
      a.platform !== 'tiktok' &&
      (a.platform === 'simulated' ||
        has(
          a.platform === 'youtube'
            ? google + 'yt-analytics.readonly'
            : 'instagram_business_manage_insights',
        )),
    nativeSchedule: a.platform === 'youtube',
    simulation: a.platform === 'simulated',
  }
}
export type Step = {
  status: 'processing' | 'confirmed'
  checkpoint?: Record<string, string>
  remoteId?: string
  url?: string
  warning?: string
}
export async function advance(
  a: Row,
  p: Row,
  m: Row,
  access: string,
  save: (check: Record<string, string>) => Promise<void>,
): Promise<Step> {
  let cp: Record<string, string> = p.checkpoint ? unseal(p.checkpoint) : {}
  if (a.platform === 'simulated')
    return cp.id
      ? { status: 'confirmed', remoteId: cp.id }
      : { status: 'processing', checkpoint: { id: 'sim-' + p.id } }
  if (a.platform === 'youtube') {
    if (cp.id) {
      const data = await json(
        'https://www.googleapis.com/youtube/v3/videos?' +
          new URLSearchParams({ part: 'status,processingDetails', id: cp.id }),
        { headers: auth(access) },
      )
      const video = data.items?.[0]
      if (
        ['failed', 'rejected', 'deleted'].includes(video?.status?.uploadStatus) ||
        ['failed', 'terminated'].includes(video?.processingDetails?.processingStatus)
      )
        throw new Fault('rejected', 'O YouTube rejeitou o vídeo.')
      if (
        video?.status?.uploadStatus === 'processed' &&
        video.status.privacyStatus === p.payload.visibility
      ) {
        let warning: string | undefined
        if (p.payload.coverMs !== undefined) {
          if (video.processingDetails?.processingStatus !== 'succeeded')
            return { status: 'processing' }
          try {
            const cover = await coverFrame(m.object_key, p.payload.coverMs)
            await checked(
              'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=' +
                encodeURIComponent(cp.id),
              {
                method: 'POST',
                headers: { ...auth(access), 'content-type': 'image/jpeg' },
                body: new Uint8Array(cover),
              },
            )
          } catch {
            warning = 'Vídeo confirmado. A capa personalizada precisa de revisão no YouTube.'
          }
        }
        return {
          status: 'confirmed',
          remoteId: cp.id,
          url: 'https://www.youtube.com/watch?v=' + cp.id,
          warning,
        }
      }
      return { status: 'processing' }
    }
    let offset = 0
    if (cp.session) {
      const res = await fetch(cp.session, {
        method: 'PUT',
        redirect: 'manual',
        headers: {
          ...auth(access),
          'Content-Range': 'bytes */' + m.metadata.size,
          'Content-Length': '0',
        },
        signal: AbortSignal.timeout(30_000),
      })
      if (res.status === 308) {
        const range = res.headers.get('range')
        offset = range ? Number(range.split('-')[1]) + 1 : 0
      } else if (res.ok) {
        const data = await res.json()
        if (!data.id) throw Error('Resultado remoto desconhecido')
        return { status: 'processing', checkpoint: { id: data.id } }
      } else throw new ProviderError(res.status)
    } else {
      const response = await checked(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          method: 'POST',
          headers: {
            ...auth(access),
            'Content-Type': 'application/json',
            'X-Upload-Content-Length': String(m.metadata.size),
            'X-Upload-Content-Type': 'video/mp4',
          },
          body: JSON.stringify({
            snippet: { title: p.payload.title, description: p.payload.caption, categoryId: '22' },
            status: {
              privacyStatus: p.payload.visibility,
              selfDeclaredMadeForKids: p.payload.madeForKids,
            },
          }),
        },
      )
      const session = response.headers.get('location')
      if (
        !session ||
        !new URL(session).hostname.endsWith('.googleapis.com') ||
        new URL(session).protocol !== 'https:'
      )
        throw Error('Sessão inválida')
      cp = { session }
      await save(cp)
    }
    const file = await openMedia(m.object_key, offset ? 'bytes=' + offset + '-' : undefined)
    const out = await json(cp.session, {
      method: 'PUT',
      headers: {
        ...auth(access),
        'Content-Length': String(file.size),
        'Content-Type': 'video/mp4',
        'Content-Range': 'bytes ' + offset + '-' + (m.metadata.size - 1) + '/' + m.metadata.size,
      },
      body: file.stream as any,
      duplex: 'half',
    } as RequestInit)
    if (!out.id) throw Error('Resultado remoto desconhecido')
    return { status: 'processing', checkpoint: { id: out.id } }
  }
  if (cp.id) {
    const post = await json(graph() + '/' + encodeURIComponent(cp.id) + '?fields=id,permalink', {
      headers: auth(access),
    })
    return { status: 'confirmed', remoteId: post.id, url: post.permalink }
  }
  if (!cp.container) {
    const container = await json(graph() + '/' + encodeURIComponent(a.remote_id) + '/media', {
      ...form({
        media_type: 'REELS',
        video_url: previewUrl(m.id, 86400000),
        caption: p.payload.caption,
        ...(p.payload.coverMs !== undefined ? { thumb_offset: String(p.payload.coverMs) } : {}),
      }),
      headers: auth(access),
    })
    return { status: 'processing', checkpoint: { container: container.id } }
  }
  const container = await json(
    graph() + '/' + encodeURIComponent(cp.container) + '?fields=status_code',
    { headers: auth(access) },
  )
  if (['ERROR', 'EXPIRED'].includes(container.status_code))
    throw new Fault('rejected', 'O contêiner do Instagram expirou ou foi rejeitado.')
  if (cp.submitted)
    throw new Fault(
      'unknown',
      'A Meta pode ter publicado. Confira o resultado antes de outra tentativa.',
    )
  if (container.status_code !== 'FINISHED') return { status: 'processing' }
  await save({ ...cp, submitted: 'yes' })
  const post = await json(graph() + '/' + encodeURIComponent(a.remote_id) + '/media_publish', {
    ...form({ creation_id: cp.container }),
    headers: auth(access),
  })
  return { status: 'processing', checkpoint: { id: post.id } }
}
export async function insights(
  a: Row,
  p: Row,
  access: string,
): Promise<{ values: Record<string, number>; period: string }> {
  if (a.platform === 'simulated') return { values: {}, period: 'simulação' }
  if (a.platform === 'instagram') {
    const data = await json(
      graph() +
        '/' +
        encodeURIComponent(p.remote_id) +
        '/insights?metric=views,reach,likes,comments,shares,saved',
      { headers: auth(access) },
    )
    return {
      values: Object.fromEntries(
        (data.data || []).flatMap((x: any) =>
          typeof x.values?.[0]?.value === 'number' ? [[x.name, x.values[0].value]] : [],
        ),
      ),
      period: 'lifetime',
    }
  }
  const end = new Date().toISOString().slice(0, 10),
    start = new Date(p.confirmed_at).toISOString().slice(0, 10)
  const data = await json(
    'https://youtubeanalytics.googleapis.com/v2/reports?' +
      new URLSearchParams({
        ids: 'channel==MINE',
        startDate: start,
        endDate: end,
        metrics: 'views,likes,comments,shares,estimatedMinutesWatched',
        filters: 'video==' + p.remote_id,
      }),
    { headers: auth(access) },
  )
  return {
    values: Object.fromEntries(
      (data.columnHeaders || []).flatMap((x: any, i: number) =>
        typeof data.rows?.[0]?.[i] === 'number' ? [[x.name, data.rows[0][i]]] : [],
      ),
    ),
    period: start + '/' + end,
  }
}

export async function youtubeVideoExists(a: Row, p: Row, access: string) {
  const data = await json(
    'https://www.googleapis.com/youtube/v3/videos?' +
      new URLSearchParams({ part: 'snippet', id: p.remote_id }),
    { headers: auth(access) },
  )
  return (
    data.items?.some((v: any) => v.id === p.remote_id && v.snippet?.channelId === a.remote_id) ===
    true
  )
}
