import { brokerRequest, brokerOrigin, brokerEnabled } from './broker-client.ts'
import { createHash } from 'node:crypto'
import { Fault, origin, previewUrl, seal, unseal } from '../core/config.ts'
import { openMedia, coverFrame } from '../storage/index.ts'
import type { Database, Row, Sql } from '../database/index.ts'

import { billingMode } from '../core/subscriptions.ts'
import { tiktokPrivacyLevels } from '../core/publication-input.ts'
export type SocialPlatform = 'youtube' | 'instagram' | 'tiktok'
export type Platform = SocialPlatform | 'simulated'
export type AppKeys = { clientId: string; clientSecret: string; configId?: string }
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
    ...(p === 'instagram' && { configId: process.env.INSTAGRAM_CONFIG_ID?.trim() }),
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
const metaVersion = () => process.env.META_VERSION || 'v27.0'
const graph = () => 'https://graph.instagram.com/' + metaVersion()
const metaGraph = () => 'https://graph.facebook.com/' + metaVersion()
const unifiedInstagram = (a: Row) =>
  a.platform === 'instagram' && a.scopes?.includes('instagram_basic')
const instagramGraph = (a: Row) => (unifiedInstagram(a) ? metaGraph() : graph())
export function postReadScope(a: Row) {
  switch (a.platform) {
    case 'youtube':
      return google + 'youtube.readonly'
    case 'instagram':
      return unifiedInstagram(a) ? 'instagram_basic' : 'instagram_business_basic'
    case 'tiktok':
      return 'video.list'
  }
}
export function canReadPublicationCounts(a: Row, p: Row) {
  const scope = postReadScope(a)
  return Boolean(
    scope &&
    a.scopes?.includes(scope) &&
    p.remote_id &&
    p.remote_id_kind !== 'submission' &&
    (a.platform !== 'tiktok' || /^\d+$/.test(p.remote_id)),
  )
}
const isLoopback = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
export function tiktokPosting() {
  const url = new URL(origin())
  if (
    process.env.TIKTOK_POSTING === 'private' &&
    (isLoopback(url.hostname) || url.protocol === 'https:')
  )
    return 'private'
  if (
    process.env.TIKTOK_POSTING === 'production' &&
    ((url.protocol === 'https:' && !isLoopback(url.hostname)) || brokerEnabled('tiktok'))
  )
    return 'production'
  return null
}
export function socialCallback(platform: string) {
  if (platform === 'instagram' || platform === 'tiktok') {
    const local = new URL(origin())
    const relay = URL.parse(process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN || '')
    if (
      local.protocol === 'http:' &&
      isLoopback(local.hostname) &&
      relay?.protocol === 'https:' &&
      !relay.username &&
      !relay.password &&
      relay.pathname === '/' &&
      !relay.search &&
      !relay.hash
    ) {
      return relay.origin + '/oauth/retorno/' + platform
    }
  }
  return origin() + '/api/social/' + platform + '/callback'
}
export function callbackAllowed(platform: string) {
  const url = new URL(socialCallback(platform))
  return (
    url.protocol === 'https:' ||
    (platform === 'youtube' && url.protocol === 'http:' && isLoopback(url.hostname))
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
  redirect = socialCallback(p),
) {
  if (!keys.clientId || !keys.clientSecret)
    throw new Fault('configuration_required', 'Esta rede aguarda ativação pelo administrador.')
  if (redirect === socialCallback(p) && !callbackAllowed(p))
    throw new Fault('https_required', 'Esta rede aguarda a ativação do HTTPS pelo administrador.')
  const unified = p === 'instagram' && keys.configId
  const url = new URL(
    p === 'youtube'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : p === 'tiktok'
        ? 'https://www.tiktok.com/v2/auth/authorize/'
        : unified
          ? 'https://www.facebook.com/dialog/oauth'
          : 'https://www.instagram.com/oauth/authorize',
  )
  url.search = new URLSearchParams({
    [p === 'tiktok' ? 'client_key' : 'client_id']: keys.clientId,
    redirect_uri: redirect,
    response_type: 'code',
    state,
    ...(unified
      ? {
          config_id: unified,
          display: 'popup',
          override_default_response_type: 'true',
          prompt: 'login',
        }
      : {
          scope: (p === 'tiktok'
            ? [
                ...needed.tiktok,
                ...(tiktokPosting() ? ['video.publish'] : []),
                ...(process.env.TIKTOK_VIDEO_LIST === 'true' ? ['video.list'] : []),
                ...(process.env.TIKTOK_USER_STATS === 'true' ? ['user.info.stats'] : []),
              ]
            : needed[p]
          ).join(p === 'youtube' ? ' ' : ','),
        }),
  }).toString()
  if (p === 'youtube') {
    url.searchParams.set('access_type', 'offline')
    url.searchParams.set('prompt', 'select_account consent')
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(verifier).digest('base64url'),
    )
  } else if (p === 'instagram' && !unified) url.searchParams.set('enable_fb_login', '0')
  return url.toString()
}
export class ProviderError extends Error {
  constructor(
    public status: number,
    public delay = 0,
    public reason?: string,
    public supportId?: string,
  ) {
    super('A API da rede respondeu com HTTP ' + status + '.')
  }
}
const safeProviderReason = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z0-9_]{1,50}$/.test(value) ? value : undefined
async function checked(url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: init.signal ?? AbortSignal.timeout(90_000),
  })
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
    const providerReason = typeof reason?.error === 'string' ? reason.error : reason?.error?.code
    throw new ProviderError(
      status,
      Number.isFinite(delay) ? delay : 0,
      safeProviderReason(
        reason?.error?.errors?.[0]?.reason ??
          (typeof providerReason === 'number' ? String(providerReason) : providerReason),
      ),
      [reason?.error?.fbtrace_id, reason?.error?.log_id, res.headers.get('x-request-id')].find(
        (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value),
      ),
    )
  }
  return res
}
const json = async (url: string, init: RequestInit = {}) =>
  (await checked(url, init)).json() as Promise<any>
const auth = (access: string) => ({ Authorization: 'Bearer ' + access })
const form = (data: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(data) })
async function tiktokToken(data: Record<string, string>, signal?: AbortSignal) {
  const result = await json('https://open.tiktokapis.com/v2/oauth/token/', {
    ...form(data),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    signal,
  })
  if (!result.access_token)
    throw new ProviderError(
      result.error === 'invalid_grant' ? 401 : 400,
      0,
      safeProviderReason(result.error),
    )
  return result
}
const youtubeProfile = (access: string, signal?: AbortSignal) =>
  json('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: auth(access),
    signal,
  })
const tiktokProfile = (access: string, fields: string, signal?: AbortSignal) =>
  json('https://open.tiktokapis.com/v2/user/info/?fields=' + fields, {
    headers: auth(access),
    signal,
  })
const instagramProfile = (access: string, fields: string, signal?: AbortSignal) =>
  json(graph() + '/me?fields=' + fields, { headers: auth(access), signal })

type SocialProfile = {
  id: string
  name: string
  handle?: string
  scopes: string[]
  credentials: Row
}

function youtubeHandle(channel: Row) {
  const handle = channel.snippet?.customUrl
  return typeof handle === 'string' && /^@[^\s/]+$/u.test(handle) ? handle : undefined
}
export async function verifyPublisherProfile(tx: Sql, account: Row, signal: AbortSignal) {
  const access = await accountAccessToken(tx, account, signal)
  if (account.platform === 'youtube') {
    const me = await youtubeProfile(access, signal)
    const channel = (me.items as Row[] | undefined)?.find((item) => item.id === account.remote_id)
    if (channel) return youtubeHandle(channel)
  } else {
    const me = unifiedInstagram(account)
      ? await json(
          metaGraph() + '/' + encodeURIComponent(account.remote_id) + '?fields=id,username',
          {
            headers: auth(access),
            signal,
          },
        )
      : await instagramProfile(access, 'user_id,username', signal)
    if (String(me.user_id || me.id) === account.remote_id)
      return typeof me.username === 'string' ? '@' + me.username : undefined
  }
  throw new Fault(
    'provider_account_mismatch',
    'A rede não confirmou a identidade da conta conectada.',
    409,
  )
}

async function exchangeUnifiedInstagram(keys: AppKeys, fields: Record<string, string>) {
  const { grant_type, ...params } = fields
  const { access_token: access } = await json(
    metaGraph() + '/oauth/access_token?' + new URLSearchParams(params),
  )
  if (typeof access !== 'string' || !access) throw new ProviderError(401)
  const [{ data: token }, business] = await Promise.all([
    json(metaGraph() + '/debug_token?' + new URLSearchParams({ input_token: access }), {
      headers: auth(keys.clientId + '|' + keys.clientSecret),
    }),
    json(metaGraph() + '/me?fields=client_business_id', { headers: auth(access) }),
  ])
  if (!token?.is_valid || String(token.app_id) !== keys.clientId) throw new ProviderError(401)
  const scopes = Array.isArray(token.scopes)
    ? (token.scopes.filter((scope: unknown) => typeof scope === 'string') as string[])
    : []
  if (!scopes.includes('instagram_basic') || !business.client_business_id)
    throw new Fault(
      'instagram_account_required',
      'Compartilhe uma conta profissional do Instagram.',
    )

  const expiry = [Number(token.expires_at), Number(token.data_access_expires_at)].filter(
    (value) => Number.isFinite(value) && value > 0,
  )
  const credentials = {
    mode: 'instagram_unified',
    access_token: access,
    expires: expiry.length ? Math.min(...expiry) * 1000 : null,
    businessId: String(business.client_business_id),
    configId: keys.configId,
  }
  const profiles = new Map<string, SocialProfile>()
  const cursors = new Set<string>()
  const query = new URLSearchParams({ fields: 'id,username', limit: '100' })
  while (true) {
    const page = await json(metaGraph() + '/me/assigned_instagram_accounts?' + query, {
      headers: auth(access),
    })
    for (const account of page.data ?? []) {
      if (
        typeof account.id === 'string' &&
        typeof account.username === 'string' &&
        account.username
      )
        profiles.set(account.id, {
          id: account.id,
          name: account.username,
          handle: '@' + account.username,
          scopes,
          credentials,
        })
    }
    const next = page.paging?.next && page.paging?.cursors?.after
    if (typeof next !== 'string' || !next) break
    if (cursors.has(next)) throw new ProviderError(502)
    cursors.add(next)
    query.set('after', next)
  }
  if (!profiles.size)
    throw new Fault(
      'instagram_account_required',
      'Compartilhe uma conta profissional do Instagram.',
    )
  return [...profiles.values()]
}

export async function exchange(
  p: SocialPlatform,
  code: string,
  verifier: string,
  keys = environmentKeys(p),
  redirect = socialCallback(p),
): Promise<SocialProfile[]> {
  const creds = {
    client_id: keys.clientId,
    client_secret: keys.clientSecret,
    redirect_uri: redirect,
    code,
    grant_type: 'authorization_code',
  }
  if (p === 'youtube') {
    const t = await json(
      'https://oauth2.googleapis.com/token',
      form({ ...creds, code_verifier: verifier }),
    )
    const me = await youtubeProfile(t.access_token)
    const c = me.items?.[0]
    if (!c)
      throw new Fault('channel_required', 'A conta autorizada precisa ter um canal do YouTube.')
    return [
      {
        id: c.id,
        name: c.snippet.title,
        handle: youtubeHandle(c),
        scopes: String(t.scope || '').split(' '),
        credentials: { ...t, app: keys, expires: Date.now() + 1000 * t.expires_in },
      },
    ]
  }
  if (p === 'tiktok') {
    const { client_id, ...rest } = creds
    const t = await tiktokToken({ ...rest, client_key: client_id })
    if (!t.open_id) throw new Fault('tiktok_token_missing', 'O TikTok recusou a conexão.')
    const profile = await tiktokProfile(t.access_token, 'open_id,display_name')
    if (!profile.data?.user || profile.data.user.open_id !== t.open_id)
      throw new Fault('tiktok_identity_missing', 'O TikTok não confirmou a identidade.')
    return [
      {
        id: t.open_id as string,
        name: profile.data.user.display_name as string,
        scopes: String(t.scope || '').split(','),
        credentials: { ...t, app: keys, expires: Date.now() + t.expires_in * 1000 },
      },
    ]
  }
  if (keys.configId) return exchangeUnifiedInstagram(keys, creds)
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
  const me = await instagramProfile(long.access_token, 'user_id,username')
  return [
    {
      id: String(me.user_id || me.id),
      name: me.username,
      handle: '@' + me.username,
      scopes: Array.isArray(temp.permissions)
        ? temp.permissions
        : String(temp.permissions || '').split(','),
      credentials: { ...long, expires: Date.now() + 1000 * long.expires_in },
    },
  ]
}
export async function refreshCredentials(platform: SocialPlatform, t: Row, signal?: AbortSignal) {
  return platform === 'youtube'
    ? await json('https://oauth2.googleapis.com/token', {
        ...form({
          client_id: t.app?.clientId || process.env.YOUTUBE_CLIENT_ID!,
          client_secret: t.app?.clientSecret || process.env.YOUTUBE_CLIENT_SECRET!,
          grant_type: 'refresh_token',
          refresh_token: t.refresh_token,
        }),
        signal,
      })
    : platform === 'tiktok'
      ? await tiktokToken(
          {
            client_key: t.app?.clientId || process.env.TIKTOK_CLIENT_ID!,
            client_secret: t.app?.clientSecret || process.env.TIKTOK_CLIENT_SECRET!,
            grant_type: 'refresh_token',
            refresh_token: t.refresh_token,
          },
          signal,
        )
      : await json(
          'https://graph.instagram.com/refresh_access_token?' +
            new URLSearchParams({
              grant_type: 'ig_refresh_token',
              access_token: t.access_token,
            }),
          { signal },
        )
}
export async function accessToken(db: Database, a: Row, signal?: AbortSignal) {
  return db.tx((tx) => accountAccessToken(tx, a, signal))
}
export async function accountAccessToken(tx: Sql, a: Row, signal?: AbortSignal) {
  const row = (
    await tx.query('SELECT sealed FROM credentials WHERE account_id=$1 FOR UPDATE', [a.id])
  )[0]
  if (!row) throw new ProviderError(401)
  const t = unseal(row.sealed)
  if (
    (a.platform === 'instagram' && t.mode === 'instagram_unified') ||
    (t.brokerGrant && t.expires === null)
  ) {
    if (!t.access_token || (t.expires !== null && t.expires <= Date.now()))
      throw new ProviderError(401)
    return t.access_token as string
  }
  if (t.expires > Date.now() + (a.platform === 'instagram' ? 7 * 86400000 : 120000))
    return t.access_token as string
  let next
  if (t.brokerGrant) {
    if (t.brokerOrigin !== brokerOrigin()) throw new ProviderError(401)
    try {
      next = await brokerRequest('refresh', { grant: t.brokerGrant }, signal)
    } catch (error) {
      if (error instanceof Fault && error.status === 401) throw new ProviderError(401)
      throw error
    }
    if (
      typeof next.access_token !== 'string' ||
      !Number.isFinite(next.expires) ||
      typeof next.brokerGrant !== 'string'
    )
      throw new ProviderError(502)
    await tx.query('UPDATE credentials SET sealed=$2 WHERE account_id=$1', [
      a.id,
      seal({ ...next, brokerOrigin: t.brokerOrigin }),
    ])
    return next.access_token as string
  }
  next = await refreshCredentials(a.platform, t, signal)
  await tx.query('UPDATE credentials SET sealed=$2 WHERE account_id=$1', [
    a.id,
    seal({ ...t, ...next, expires: Date.now() + next.expires_in * 1000 }),
  ])
  return next.access_token as string
}
export async function profileAvatar(db: Database, account: Row) {
  const signal = AbortSignal.timeout(5000)
  const access = await accessToken(db, account, signal)
  let picture: unknown
  if (account.platform === 'youtube') {
    const me = await youtubeProfile(access, signal)
    const channel = (me.items as Row[] | undefined)?.find((item) => item.id === account.remote_id)
    const handle = channel && youtubeHandle(channel)
    if (handle && handle !== account.handle)
      await db.query("UPDATE social_accounts SET handle=$2 WHERE id=$1 AND status='connected'", [
        account.id,
        handle,
      ])
    const thumbnails = channel?.snippet?.thumbnails
    picture = thumbnails?.medium?.url || thumbnails?.default?.url || thumbnails?.high?.url
  } else if (account.platform === 'instagram') {
    const me = unifiedInstagram(account)
      ? await json(
          metaGraph() +
            '/' +
            encodeURIComponent(account.remote_id) +
            '?fields=id,profile_picture_url',
          {
            headers: auth(access),
            signal,
          },
        )
      : await instagramProfile(access, 'user_id,profile_picture_url', signal)
    if (String(me.user_id || me.id) === account.remote_id) picture = me.profile_picture_url
  } else {
    const profile = await tiktokProfile(access, 'open_id,avatar_url_100', signal)
    const user = profile.data?.user
    if (user?.open_id === account.remote_id) picture = user.avatar_url_100
  }
  const url = typeof picture === 'string' ? URL.parse(picture) : null
  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : null
}
export function issues(account: Row, meta: Row, payload: Row): string[] {
  const { platform } = account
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
    if (!unifiedInstagram(account) && !origin().startsWith('https://'))
      result.push('Configure uma URL pública HTTPS para a Meta buscar o vídeo.')
  }
  if (platform === 'tiktok') {
    const options = payload.tiktok
    if (!options?.privacy) result.push('Escolha quem pode ver o vídeo no TikTok.')
    if (options?.commercial && !options.ownBrand && !options.brandedContent)
      result.push('Indique sua marca, parceria paga ou ambas.')
    if (
      options?.brandedContent &&
      !['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(options.privacy)
    )
      result.push('Uma parceria paga precisa estar visível ao público ou a amigos.')
    if (tiktokPosting() === 'private' && options?.privacy && options.privacy !== 'SELF_ONLY')
      result.push('O teste do TikTok só permite a visibilidade Somente eu.')
    if ((payload.caption || '').length > 2200)
      result.push('A legenda do TikTok excede 2.200 caracteres.')
    if (
      !['video/mp4', 'video/quicktime', 'video/webm'].includes(meta.mime) ||
      !['h264', 'hevc', 'vp8', 'vp9'].includes(meta.codec) ||
      !(meta.size > 0 && meta.size <= 4 * 1024 ** 3) ||
      ![meta.width, meta.height].every((value) => value >= 360 && value <= 4096) ||
      !(meta.duration > 0 && meta.duration <= 600)
    )
      result.push('Use um vídeo compatível com o TikTok, de até 10 minutos e 4 GB.')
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
      (a.platform === 'simulated' ||
        (a.platform === 'tiktok'
          ? Boolean(tiktokPosting()) && has('video.publish')
          : has(
              a.platform === 'youtube'
                ? google + 'youtube.upload'
                : unifiedInstagram(a)
                  ? 'instagram_content_publish'
                  : 'instagram_business_content_publish',
            ))),
    analytics:
      connected &&
      a.platform !== 'tiktok' &&
      (a.platform === 'simulated' ||
        has(
          a.platform === 'youtube'
            ? google + 'yt-analytics.readonly'
            : unifiedInstagram(a)
              ? 'instagram_manage_insights'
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
  visibility?: string
  remoteIdKind?: 'post' | 'submission'
  url?: string
  warning?: string
}

type TikTokPrivacy = (typeof tiktokPrivacyLevels)[number]

async function tiktokPostRequest(path: string, access: string, body?: Row, signal?: AbortSignal) {
  const response = await checked('https://open.tiktokapis.com/v2/post/publish/' + path + '/', {
    method: 'POST',
    headers: { ...auth(access), 'Content-Type': 'application/json; charset=UTF-8' },
    ...(body && { body: JSON.stringify(body) }),
    signal,
  })
  const result = JSON.parse(
    (await response.text()).replace(
      /("publicaly_available_post_id"\s*:\s*\[)([\d,\s]+)(\])/g,
      (_, start: string, ids: string, end: string) => start + ids.replace(/\d+/g, '"$&"') + end,
    ),
  )
  const reason = safeProviderReason(result.error?.code)
  if (reason === 'ok' && result.data) return result.data as Row
  if (reason === 'scope_not_authorized' || reason === 'access_token_invalid')
    throw new ProviderError(401, 0, reason)
  if (reason?.startsWith('spam_risk_') || reason === 'reached_active_user_cap')
    throw new Fault(
      'tiktok_unavailable',
      'O TikTok bloqueou novos envios para esta conta por enquanto.',
    )
  throw new ProviderError(502, 0, reason)
}

export async function tiktokCreatorInfo(access: string, signal?: AbortSignal) {
  const creator = await tiktokPostRequest('creator_info/query', access, undefined, signal)
  const options = tiktokPrivacyLevels.filter((level) =>
    creator.privacy_level_options?.includes(level),
  )
  if (!options.length || !Number.isFinite(creator.max_video_post_duration_sec))
    throw new Fault('tiktok_unavailable', 'O TikTok não retornou opções para publicar nesta conta.')
  const testMode = tiktokPosting() === 'private'
  if (testMode && (options.includes('PUBLIC_TO_EVERYONE') || !options.includes('SELF_ONLY')))
    throw new Fault(
      'tiktok_private_account_required',
      'Para testar o envio, use uma conta privada do TikTok.',
    )
  return {
    nickname: String(creator.creator_nickname || creator.creator_username || ''),
    username: String(creator.creator_username || ''),
    privacy: testMode ? options.filter((level) => level === 'SELF_ONLY') : options,
    maxDuration: Number(creator.max_video_post_duration_sec),
    commentDisabled: creator.comment_disabled !== false,
    duetDisabled: creator.duet_disabled !== false,
    stitchDisabled: creator.stitch_disabled !== false,
  }
}

async function advanceTikTok(
  a: Row,
  p: Row,
  m: Row,
  access: string,
  cp: Record<string, string>,
  save: (check: Record<string, string>) => Promise<void>,
  beforeSubmit: () => Promise<void> = async () => {},
): Promise<Step> {
  if (cp.publish) {
    const state = await tiktokPostRequest('status/fetch', access, { publish_id: cp.publish })
    if (state.status === 'PUBLISH_COMPLETE') {
      const post = state.publicaly_available_post_id?.[0]
      const remoteId = typeof post === 'string' && /^\d+$/.test(post) ? post : undefined
      const url =
        remoteId && cp.username
          ? 'https://www.tiktok.com/@' + encodeURIComponent(cp.username) + '/video/' + remoteId
          : undefined
      return {
        status: 'confirmed',
        remoteId: remoteId || cp.publish,
        remoteIdKind: remoteId ? 'post' : 'submission',
        ...(remoteId && { visibility: 'public' }),
        url,
      }
    }
    if (state.status === 'FAILED') {
      const reason = safeProviderReason(state.fail_reason)
      throw new Fault(
        'rejected',
        'O TikTok rejeitou o envio' + (reason ? ' (' + reason + ').' : '.'),
      )
    }
    if (p.inspect_only && state.status === 'PROCESSING_UPLOAD' && cp.upload)
      throw new Fault('resume_required', 'A rede aguarda os bytes restantes desta tentativa.')
    if (!cp.upload || state.status !== 'PROCESSING_UPLOAD') return { status: 'processing' }
    const total = Number(cp.total)
    const chunk = Number(cp.chunk)
    const start = Math.max(Number(cp.offset || 0), Number(state.uploaded_bytes || 0))
    if (start >= total) return { status: 'processing' }
    if (!Number.isSafeInteger(start) || start < 0 || start % chunk !== 0)
      throw new Fault('unknown', 'O TikTok retornou uma posição de envio inesperada.')
    const end = total - start < chunk * 2 ? total - 1 : start + chunk - 1
    const file = await openMedia(m.object_key, 'bytes=' + start + '-' + end)
    if (file.size !== end - start + 1) {
      file.stream.destroy()
      throw new Fault('invalid_media', 'O tamanho do vídeo mudou após o agendamento.')
    }
    try {
      await beforeSubmit()
      await checked(cp.upload, {
        method: 'PUT',
        headers: {
          'Content-Type': m.metadata.mime,
          'Content-Length': String(file.size),
          'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
        },
        body: file.stream,
        duplex: 'half',
      } as unknown as RequestInit)
    } finally {
      file.stream.destroy()
    }
    return { status: 'processing', checkpoint: { ...cp, offset: String(end + 1) } }
  }
  if (cp.starting)
    throw new Fault(
      'unknown',
      'O TikTok pode ter recebido a solicitação. Confira a conta antes de repetir.',
    )
  const mode = tiktokPosting()
  const errors = issues(a, m.metadata, p.payload)
  if (!mode || !p.payload.tiktokConsentAt || errors.length)
    throw new Fault(
      'tiktok_unavailable',
      errors.join(' ') || 'Revise e autorize o envio ao TikTok.',
    )
  const creator = await tiktokCreatorInfo(access)
  const options = p.payload.tiktok
  if (!creator.privacy.includes(options.privacy as TikTokPrivacy))
    throw new Fault('tiktok_unavailable', 'A visibilidade escolhida não está disponível no TikTok.')
  if (m.metadata.duration > creator.maxDuration)
    throw new Fault('invalid_media', 'O vídeo ultrapassa a duração permitida pela conta do TikTok.')
  if (
    (options.comment && creator.commentDisabled) ||
    (options.duet && creator.duetDisabled) ||
    (options.stitch && creator.stitchDisabled)
  )
    throw new Fault(
      'tiktok_unavailable',
      'As permissões de interação do TikTok mudaram. Revise a conta.',
    )
  const total = m.metadata.size as number
  const chunk = total <= 64_000_000 ? total : 32_000_000
  // A managed TikTok app cannot verify each installation's own media domain.
  const uploadBytes = isLoopback(new URL(origin()).hostname) || brokerEnabled('tiktok')
  const source = uploadBytes
    ? {
        source: 'FILE_UPLOAD',
        video_size: total,
        chunk_size: chunk,
        total_chunk_count: Math.floor(total / chunk),
      }
    : { source: 'PULL_FROM_URL', video_url: previewUrl(m.id, 3_600_000) }
  await save({ starting: 'yes' })
  let started: Row
  try {
    await beforeSubmit()
    started = await tiktokPostRequest('video/init', access, {
      post_info: {
        title: p.payload.caption,
        privacy_level: options.privacy,
        disable_comment: !options.comment,
        disable_duet: !options.duet,
        disable_stitch: !options.stitch,
        brand_content_toggle: Boolean(options.commercial && options.brandedContent),
        brand_organic_toggle: Boolean(options.commercial && options.ownBrand),
        is_aigc: Boolean(options.aiGenerated),
      },
      source_info: source,
    })
  } catch (error) {
    if (error instanceof Fault || (error instanceof ProviderError && error.status < 500))
      await save({})
    throw error
  }
  if (typeof started.publish_id !== 'string' || !started.publish_id) throw new ProviderError(502)
  const checkpoint = { publish: started.publish_id, username: creator.username }
  if (!uploadBytes) return { status: 'processing', checkpoint }
  const upload = typeof started.upload_url === 'string' ? URL.parse(started.upload_url) : null
  if (
    upload?.protocol !== 'https:' ||
    !upload.hostname.endsWith('.tiktokapis.com') ||
    upload.username ||
    upload.password
  )
    throw new ProviderError(502)
  return {
    status: 'processing',
    checkpoint: { ...checkpoint, upload: upload.href, total: String(total), chunk: String(chunk) },
  }
}

export async function advance(
  a: Row,
  p: Row,
  m: Row,
  access: string,
  save: (check: Record<string, string>) => Promise<void>,
  beforeSubmit: () => Promise<void> = async () => {},
): Promise<Step> {
  let cp: Record<string, string> = p.checkpoint ? unseal(p.checkpoint) : {}
  if (a.platform === 'simulated') {
    if (!cp.id) await beforeSubmit()
    return cp.id
      ? { status: 'confirmed', remoteId: cp.id }
      : { status: 'processing', checkpoint: { id: 'sim-' + p.id } }
  }
  if (a.platform === 'tiktok') return advanceTikTok(a, p, m, access, cp, save, beforeSubmit)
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
        if (!p.inspect_only && p.payload.coverMs !== undefined) {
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
          visibility: video.status.privacyStatus,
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
        if (p.inspect_only)
          throw new Fault('resume_required', 'O YouTube aguarda a continuação desta sessão.')
        const range = res.headers.get('range')
        offset = range ? Number(range.split('-')[1]) + 1 : 0
      } else if (res.ok) {
        const data = await res.json()
        if (!data.id) throw Error('Resultado remoto desconhecido')
        return { status: 'processing', checkpoint: { id: data.id } }
      } else throw new ProviderError(res.status)
    } else {
      await beforeSubmit()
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
    await beforeSubmit()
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
  const ig = instagramGraph(a)
  if (cp.id) {
    const post = await json(ig + '/' + encodeURIComponent(cp.id) + '?fields=id,permalink', {
      headers: auth(access),
    })
    return { status: 'confirmed', remoteId: post.id, url: post.permalink }
  }
  if (!cp.container) {
    const direct = unifiedInstagram(a)
    await beforeSubmit()
    const container = await json(ig + '/' + encodeURIComponent(a.remote_id) + '/media', {
      ...form({
        media_type: 'REELS',
        ...(direct ? { upload_type: 'resumable' } : { video_url: previewUrl(m.id, 86400000) }),
        caption: p.payload.caption,
        ...(p.payload.coverMs !== undefined ? { thumb_offset: String(p.payload.coverMs) } : {}),
      }),
      headers: auth(access),
    })
    if (typeof container.id !== 'string' || !container.id) throw new ProviderError(502)
    return {
      status: 'processing',
      checkpoint: direct
        ? { container: container.id, upload: 'pending' }
        : { container: container.id },
    }
  }
  const container =
    cp.upload === 'pending'
      ? { status_code: 'IN_PROGRESS' }
      : await json(ig + '/' + encodeURIComponent(cp.container) + '?fields=status_code', {
          headers: auth(access),
        })
  if (['ERROR', 'EXPIRED'].includes(container.status_code))
    throw new Fault('rejected', 'O contêiner do Instagram expirou ou foi rejeitado.')
  if (p.inspect_only && !cp.submitted)
    throw new Fault('resume_required', 'O contêiner existente aguarda a continuação do envio.')
  if (cp.submitted)
    throw new Fault(
      'unknown',
      'A Meta pode ter publicado. Confira o resultado antes de outra tentativa.',
    )
  if (['pending', 'sending'].includes(cp.upload) && container.status_code === 'IN_PROGRESS') {
    if (cp.upload === 'pending') await save({ ...cp, upload: 'sending' })
    const file = await openMedia(m.object_key)
    try {
      await beforeSubmit()
      const uploaded = await json(
        'https://rupload.facebook.com/ig-api-upload/' +
          metaVersion() +
          '/' +
          encodeURIComponent(cp.container),
        {
          method: 'POST',
          headers: {
            Authorization: 'OAuth ' + access,
            offset: '0',
            file_size: String(file.size),
            'Content-Length': String(file.size),
            'Content-Type': 'application/octet-stream',
          },
          body: file.stream as unknown as BodyInit,
          duplex: 'half',
          signal: AbortSignal.timeout(180_000),
        } as RequestInit,
      )
      if (uploaded.success !== true) {
        if (uploaded.debug_info?.retriable) throw new ProviderError(503)
        throw new Fault('rejected', 'A Meta rejeitou o arquivo do Reel.')
      }
      return { status: 'processing', checkpoint: { ...cp, upload: 'complete' } }
    } catch (error) {
      if (
        (error instanceof ProviderError && error.status >= 500) ||
        (error instanceof Error && ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name))
      )
        throw new Fault('upload_retry', 'A Meta ainda não confirmou o envio do arquivo do Reel.')
      throw error
    } finally {
      file.stream.destroy()
    }
  }
  if (container.status_code !== 'FINISHED') return { status: 'processing' }
  await save({ ...cp, submitted: 'yes' })
  await beforeSubmit()
  const post = await json(ig + '/' + encodeURIComponent(a.remote_id) + '/media_publish', {
    ...form({ creation_id: cp.container }),
    headers: auth(access),
  })
  return { status: 'processing', checkpoint: { id: post.id } }
}
async function instagramInsights(
  a: Row,
  remoteId: string,
  metrics: string,
  access: string,
  signal?: AbortSignal,
) {
  const data = await json(
    instagramGraph(a) + '/' + encodeURIComponent(remoteId) + '/insights?metric=' + metrics,
    { headers: auth(access), signal },
  )
  return Object.fromEntries(
    (data.data ?? []).flatMap((metric: Row) => {
      const value = metric.values?.[0]?.value ?? metric.total_value?.value
      return typeof value === 'number' ? [[metric.name, value]] : []
    }),
  )
}

export async function insights(
  a: Row,
  p: Row,
  access: string,
  totalsOnly = false,
): Promise<{
  values: Record<string, number>
  period: string
  metricPeriods?: Record<string, string>
}> {
  if (a.platform === 'simulated') return { values: {}, period: 'simulação' }
  const [current, report] = await Promise.allSettled([
    canReadPublicationCounts(a, p) ? publicationCounts(a, p.remote_id, access) : null,
    !totalsOnly && capabilities(a).analytics ? extendedInsights(a, p, access) : null,
  ])
  const extended = report.status === 'fulfilled' ? report.value : null
  const values: Record<string, number> = { ...extended?.values }
  const metricPeriods: Record<string, string> = {}
  if (current.status === 'fulfilled' && current.value) {
    for (const [metric, value] of Object.entries(current.value)) {
      if (value === null) continue
      values[metric] = value
      metricPeriods[metric] = 'lifetime'
    }
  }
  if (!Object.keys(values).length) {
    if (current.status === 'rejected') throw current.reason
    if (report.status === 'rejected') throw report.reason
  }
  return { values, period: extended?.period ?? 'lifetime', metricPeriods }
}

async function extendedInsights(a: Row, p: Row, access: string) {
  const signal = AbortSignal.timeout(10_000)
  if (a.platform === 'instagram') {
    return {
      values: await instagramInsights(
        a,
        p.remote_id,
        'views,reach,likes,comments,shares,saved',
        access,
        signal,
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
    { headers: auth(access), signal },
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

async function youtubeVideo(
  a: Row,
  remoteId: string,
  access: string,
  part: string,
  signal?: AbortSignal,
) {
  const data = await json(
    'https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part, id: remoteId }),
    { headers: auth(access), signal },
  )
  return data.items?.find((v: Row) => v.id === remoteId && v.snippet?.channelId === a.remote_id)
}

export async function youtubeVideoExists(a: Row, p: Row, access: string) {
  return Boolean(await youtubeVideo(a, p.remote_id, access, 'snippet'))
}

function count(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
}

export async function audienceCount(a: Row, access: string, signal: AbortSignal) {
  const headers = auth(access)
  if (a.platform === 'youtube') {
    const data = await json(
      'https://www.googleapis.com/youtube/v3/channels?mine=true&part=statistics',
      {
        headers,
        signal,
      },
    )
    const stats = data.items?.find((channel: Row) => channel.id === a.remote_id)?.statistics
    return stats?.hiddenSubscriberCount ? null : count(stats?.subscriberCount)
  }
  if (a.platform === 'instagram') {
    const data = await json(
      instagramGraph(a) + '/' + encodeURIComponent(a.remote_id) + '?fields=id,followers_count',
      { headers, signal },
    )
    return data.id === a.remote_id ? count(data.followers_count) : null
  }
  const data = await tiktokProfile(access, 'open_id,follower_count', signal)
  if (['scope_not_authorized', 'access_token_invalid'].includes(data.error?.code))
    throw new ProviderError(401)
  if (data.error?.code !== 'ok') throw new ProviderError(502)
  const user = data.data?.user
  return user?.open_id === a.remote_id ? count(user.follower_count) : null
}

export async function publicationCounts(a: Row, remoteId: string, access: string) {
  const headers = auth(access)
  const signal = AbortSignal.timeout(15_000)
  if (a.platform === 'youtube') {
    const video = await youtubeVideo(a, remoteId, access, 'snippet,statistics', signal)
    return {
      views: count(video?.statistics?.viewCount),
      likes: count(video?.statistics?.likeCount),
      comments: count(video?.statistics?.commentCount),
    }
  }
  if (a.platform === 'tiktok') {
    const data = await json(
      'https://open.tiktokapis.com/v2/video/query/?fields=id,view_count,like_count,comment_count',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filters: { video_ids: [remoteId] } }),
        signal,
      },
    )
    if (['scope_not_authorized', 'access_token_invalid'].includes(data.error?.code))
      throw new ProviderError(401)
    if (data.error?.code !== 'ok') throw new ProviderError(502)
    const video = data.data?.videos?.find((v: Row) => v.id === remoteId)
    return {
      views: count(video?.view_count),
      likes: count(video?.like_count),
      comments: count(video?.comment_count),
    }
  }
  const [media, views] = await Promise.allSettled([
    json(
      instagramGraph(a) +
        '/' +
        encodeURIComponent(remoteId) +
        '?fields=id,like_count,comments_count',
      {
        headers,
        signal,
      },
    ),
    capabilities(a).analytics
      ? instagramInsights(a, remoteId, 'views', access, signal).then((result) => result.views)
      : Promise.resolve(null),
  ])
  const post = media.status === 'fulfilled' && media.value.id === remoteId ? media.value : null
  const counts = {
    views: count(views.status === 'fulfilled' ? views.value : null),
    likes: count(post?.like_count),
    comments: count(post?.comments_count),
  }
  if (Object.values(counts).every((value) => value === null)) {
    if (media.status === 'rejected') throw media.reason
    if (views.status === 'rejected') throw views.reason
  }
  return counts
}

export async function remotePage(
  a: Row,
  access: string,
  from: string,
  to: string,
  cursor?: string,
) {
  const headers = auth(access)
  let items: Row[], next: string | undefined
  if (a.platform === 'youtube') {
    const api = 'https://www.googleapis.com/youtube/v3/'
    const channels = await json(api + 'channels?mine=true&part=contentDetails', { headers })
    const playlist = channels.items?.find((c: Row) => c.id === a.remote_id)?.contentDetails
      ?.relatedPlaylists?.uploads
    if (!playlist) throw new Fault('authorization_required', 'Autorize a leitura deste canal.')
    const query = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      playlistId: playlist,
      maxResults: '50',
    })
    if (cursor) query.set('pageToken', cursor)
    const page = await json(api + 'playlistItems?' + query, { headers })
    items = page.items.map((v: Row) => ({
      id: v.contentDetails.videoId,
      at: v.contentDetails.videoPublishedAt,
      title: v.snippet.title,
      visibility: v.status?.privacyStatus,
      url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.contentDetails.videoId),
    }))
    next = page.nextPageToken
  } else if (a.platform === 'instagram') {
    const query = new URLSearchParams({
      fields: 'id,caption,timestamp,permalink,media_type',
      limit: '50',
    })
    if (cursor) query.set('after', cursor)
    const page = await json(
      instagramGraph(a) + '/' + encodeURIComponent(a.remote_id) + '/media?' + query,
      { headers },
    )
    items = page.data.map((v: Row) => ({
      id: v.id,
      at: v.timestamp,
      title: v.caption ?? '',
      url: v.permalink,
    }))
    next = page.paging?.next ? page.paging.cursors?.after : undefined
  } else {
    if (cursor && !/^\d{1,15}$/.test(cursor))
      throw new Fault('invalid_cursor', 'Cursor de página inválido.')
    const page = await json(
      'https://open.tiktokapis.com/v2/video/list/?fields=id,title,share_url,create_time',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ max_count: 20, cursor: cursor ? Number(cursor) : Date.parse(to) }),
      },
    )
    if (page.error?.code !== 'ok') {
      if (['scope_not_authorized', 'access_token_invalid'].includes(page.error?.code))
        throw new Fault('authorization_required', 'Autorize video.list no TikTok.')
      throw new ProviderError(502)
    }
    items = page.data.videos.map((v: Row) => ({
      id: v.id,
      at: new Date(v.create_time * 1000).toISOString(),
      title: v.title,
      url: v.share_url,
      visibility: 'public',
    }))
    next = page.data.has_more ? String(page.data.cursor) : undefined
    if (items.length && Date.parse(items[items.length - 1].at) < Date.parse(from)) next = undefined
  }
  if (next === cursor && next) throw new ProviderError(502)
  return {
    items: items.filter(
      (v) =>
        typeof v.id === 'string' &&
        Date.parse(v.at) >= Date.parse(from) &&
        Date.parse(v.at) < Date.parse(to),
    ),
    next: next ?? null,
  }
}
