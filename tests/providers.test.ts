import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  advance,
  remotePage,
  capabilities,
  consentUrl,
  issues,
  publicationCounts,
  ProviderError,
} from '../packages/integrations/index.ts'
import { initSecret, seal, validSignature } from '../packages/core/config.ts'
const fetchOriginal = globalThis.fetch
afterEach(() => {
  globalThis.fetch = fetchOriginal
})
const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
const calls: string[] = []
const mock = (respond: (u: URL, init?: RequestInit) => Response) => {
  calls.length = 0
  globalThis.fetch = (async (input, init) => {
    const u = new URL(String(input))
    calls.push(u.pathname)
    return respond(u, init)
  }) as typeof fetch
}
const a = { platform: 'instagram', remote_id: 'creator-id' },
  post = { id: 'local-id', payload: { caption: 'Teste' } },
  m = { id: 'asset-id', metadata: { size: 555 } }

test('YouTube preserva zero e consulta as estatísticas somente do vídeo do canal conectado', async () => {
  mock((url, init) => {
    assert.equal(url.hostname, 'www.googleapis.com')
    assert.equal(url.pathname, '/youtube/v3/videos')
    assert.equal(url.searchParams.get('part'), 'snippet,statistics')
    assert.equal(url.searchParams.get('id'), 'video-id')
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer token')
    return json({
      items: [
        {
          id: 'video-id',
          snippet: { channelId: 'canal' },
          statistics: { viewCount: '1234', likeCount: '0' },
        },
      ],
    })
  })
  assert.deepEqual(
    await publicationCounts({ platform: 'youtube', remote_id: 'canal' }, 'video-id', 'token'),
    { views: 1234, likes: 0, comments: null },
  )
  assert.deepEqual(
    await publicationCounts({ platform: 'youtube', remote_id: 'outro' }, 'video-id', 'token'),
    { views: null, likes: null, comments: null },
  )
})

test('Instagram consulta views nos Insights e preserva os demais contadores se eles falharem', async () => {
  const account = {
    ...a,
    status: 'connected',
    scopes: ['instagram_basic', 'instagram_manage_insights'],
  }
  let insightsAvailable = true
  mock((url) => {
    assert.equal(url.hostname, 'graph.facebook.com')
    if (url.pathname.endsWith('/insights')) {
      assert.equal(url.searchParams.get('metric'), 'views')
      return insightsAvailable
        ? json({ data: [{ name: 'views', total_value: { value: 850 } }] })
        : json({ error: { code: 10 } }, 403)
    }
    assert.ok(url.pathname.endsWith('/reel'))
    assert.equal(url.searchParams.get('fields'), 'id,like_count,comments_count')
    return json({ id: 'reel', like_count: 18, comments_count: 0 })
  })
  assert.deepEqual(await publicationCounts(account, 'reel', 'token'), {
    views: 850,
    likes: 18,
    comments: 0,
  })
  insightsAvailable = false
  assert.deepEqual(await publicationCounts(account, 'reel', 'token'), {
    views: null,
    likes: 18,
    comments: 0,
  })
  calls.length = 0
  assert.deepEqual(
    await publicationCounts({ ...account, scopes: ['instagram_basic'] }, 'reel', 'token'),
    { views: null, likes: 18, comments: 0 },
  )
  assert.equal(calls.length, 1)
})

test('TikTok consulta apenas os contadores do ID exato, preservando o ID em formato texto', async () => {
  const videoId = '7077642457847991554'
  mock((url, init) => {
    assert.equal(url.hostname, 'open.tiktokapis.com')
    assert.equal(url.pathname, '/v2/video/query/')
    assert.equal(url.searchParams.get('fields'), 'id,view_count,like_count,comment_count')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(init?.body)), { filters: { video_ids: [videoId] } })
    return json({
      data: {
        videos: [
          { id: '7077642457847991555', view_count: 45 },
          { id: videoId, view_count: 917, like_count: 36, comment_count: 4 },
        ],
      },
      error: { code: 'ok' },
    })
  })
  assert.deepEqual(await publicationCounts({ platform: 'tiktok' }, videoId, 'token'), {
    views: 917,
    likes: 36,
    comments: 4,
  })
})

test('TikTok solicita permissão de publicar apenas quando ativado e confirma o upload privado', async () => {
  const oldMode = process.env.TIKTOK_POSTING
  const oldOrigin = process.env.PUBLIC_URL
  const oldRelay = process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN
  const oldBroker = process.env.OPENSOCIAL_AUTH_URL
  const oldNetworks = process.env.OPENSOCIAL_AUTH_NETWORKS
  const oldDir = process.env.DATA_DIR
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-tiktok-'))
  const restore = (key: string, value?: string) => {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    process.env.APP_SECRET = 'uma-chave-ficticia-para-testes-locais-4321'
    await initSecret()
    process.env.PUBLIC_URL = 'http://localhost:3000'
    process.env.LOCAL_SOCIAL_CALLBACK_ORIGIN = 'https://retorno.example.test'
    process.env.DATA_DIR = dir
    delete process.env.OPENSOCIAL_AUTH_URL
    const authScope = () =>
      new URL(
        consentUrl('tiktok', 'state', 'verifier', {
          clientId: 'test-id',
          clientSecret: 'test-secret',
        }),
      ).searchParams.get('scope')
    const account = {
      platform: 'tiktok',
      status: 'connected',
      scopes: ['user.info.basic', 'video.publish'],
    }
    delete process.env.TIKTOK_POSTING
    assert.equal(authScope(), 'user.info.basic')
    assert.equal(capabilities(account).publish, false)
    process.env.TIKTOK_POSTING = 'private'
    assert.equal(authScope(), 'user.info.basic,video.publish')
    assert.equal(capabilities({ ...account, scopes: ['user.info.basic'] }).publish, false)
    assert.equal(capabilities(account).publish, true)

    const video = Buffer.from('conteúdo de teste')
    await mkdir(join(dir, 'media'), { recursive: true })
    await writeFile(join(dir, 'media', 'source'), video)
    const asset = {
      id: 'asset',
      object_key: 'source',
      metadata: {
        mime: 'video/mp4',
        codec: 'h264',
        width: 720,
        height: 1280,
        duration: 5,
        size: video.length,
      },
    }
    const post = {
      payload: { caption: 'Teste', tiktok: { privacy: 'SELF_ONLY' }, tiktokConsentAt: 'confirmed' },
    }
    await assert.rejects(
      advance(
        account,
        { payload: { ...post.payload, tiktokConsentAt: undefined } },
        asset,
        'access',
        async () => {},
      ),
      /autorize/,
    )
    let saved = false
    mock((url, init) => {
      if (url.pathname.includes('/creator_info/'))
        return json({
          error: { code: 'ok' },
          data: {
            creator_username: 'teste',
            creator_nickname: 'Teste',
            max_video_post_duration_sec: 60,
            privacy_level_options: ['SELF_ONLY'],
          },
        })
      assert.ok(saved)
      assert.deepEqual(JSON.parse(String(init?.body)).source_info, {
        source: 'FILE_UPLOAD',
        video_size: video.length,
        chunk_size: video.length,
        total_chunk_count: 1,
      })
      return json({
        error: { code: 'ok' },
        data: {
          publish_id: 'draft-ref',
          upload_url: 'https://open-upload.tiktokapis.com/video/?upload_token=fake',
        },
      })
    })
    const started = await advance(account, post, asset, 'access', async (cp) => {
      saved = cp.starting === 'yes'
    })
    assert.equal(started.checkpoint?.publish, 'draft-ref')
    process.env.PUBLIC_URL = 'https://minha-instalacao.example.test'
    process.env.OPENSOCIAL_AUTH_URL = 'https://auth.example.test'
    process.env.OPENSOCIAL_AUTH_NETWORKS = 'tiktok'
    const hosted = await advance(account, post, asset, 'access', async () => {})
    assert.equal(hosted.checkpoint?.upload, started.checkpoint?.upload)
    delete process.env.OPENSOCIAL_AUTH_URL
    process.env.PUBLIC_URL = 'http://localhost:3000'
    globalThis.fetch = (async (input, init) => {
      if (new URL(String(input)).pathname.includes('/status/'))
        return json({
          error: { code: 'ok' },
          data: { status: 'PROCESSING_UPLOAD', uploaded_bytes: 0 },
        })
      assert.equal(init?.method, 'PUT')
      assert.equal(
        new Headers(init.headers).get('content-range'),
        `bytes 0-${video.length - 1}/${video.length}`,
      )
      assert.deepEqual(Buffer.concat(await (init.body as unknown as Readable).toArray()), video)
      return new Response(null, { status: 201 })
    }) as typeof fetch
    const uploaded = await advance(
      account,
      { ...post, checkpoint: seal(started.checkpoint) },
      asset,
      'access',
      async () => {},
    )
    assert.equal(uploaded.checkpoint?.offset, String(video.length))
    mock(() => json({ error: { code: 'ok' }, data: { status: 'PUBLISH_COMPLETE' } }))
    assert.deepEqual(
      await advance(
        account,
        { ...post, checkpoint: seal(uploaded.checkpoint) },
        asset,
        'access',
        async () => {},
      ),
      {
        status: 'confirmed',
        remoteId: 'draft-ref',
        remoteIdKind: 'submission',
        url: undefined,
      },
    )
    await assert.rejects(
      advance(
        account,
        { ...post, checkpoint: seal({ starting: 'yes' }) },
        asset,
        'access',
        async () => {},
      ),
      /pode ter recebido/,
    )
    assert.equal(calls.length, 1)

    process.env.PUBLIC_URL = 'https://studio.example.test'
    assert.equal(authScope(), 'user.info.basic,video.publish')
    mock((url, init) => {
      if (url.pathname.includes('/creator_info/'))
        return json({
          error: { code: 'ok' },
          data: {
            creator_username: 'teste',
            max_video_post_duration_sec: 60,
            privacy_level_options: ['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS'],
          },
        })
      const request = JSON.parse(String(init?.body))
      assert.equal(request.post_info.privacy_level, 'SELF_ONLY')
      assert.equal(request.source_info.source, 'PULL_FROM_URL')
      const source = new URL(request.source_info.video_url)
      assert.equal(source.origin, 'https://studio.example.test')
      assert.equal(source.pathname, '/api/media/asset/content')
      assert.ok(
        validSignature('asset', source.searchParams.get('exp')!, source.searchParams.get('sig')!),
      )
      return json({ error: { code: 'ok' }, data: { publish_id: 'https-test-ref' } })
    })
    assert.deepEqual((await advance(account, post, asset, 'access', async () => {})).checkpoint, {
      publish: 'https-test-ref',
      username: 'teste',
    })
  } finally {
    restore('DATA_DIR', oldDir)
    restore('TIKTOK_POSTING', oldMode)
    restore('PUBLIC_URL', oldOrigin)
    restore('LOCAL_SOCIAL_CALLBACK_ORIGIN', oldRelay)
    restore('OPENSOCIAL_AUTH_URL', oldBroker)
    restore('OPENSOCIAL_AUTH_NETWORKS', oldNetworks)
    await rm(dir, { force: true, recursive: true })
  }
})

test('Instagram conserva o contêiner, marca a submissão e exige confirmação da mídia', async () => {
  process.env.APP_SECRET = 'uma-chave-ficticia-para-testes-locais-4321'
  await initSecret()
  mock((u) =>
    u.pathname.endsWith('/media') ? json({ id: 'c1' }) : json({ status_code: 'IN_PROGRESS' }),
  )
  const created = await advance(a, post, m, 'temporary', async () => {})
  assert.equal(created.status, 'processing')
  assert.equal(created.checkpoint?.container, 'c1')
  const poll = await advance(
    a,
    { ...post, checkpoint: seal(created.checkpoint) },
    m,
    'temporary',
    async () => {},
  )
  assert.equal(poll.status, 'processing')
  mock((u) =>
    u.pathname.endsWith('/media_publish')
      ? json({ id: 'published-id' })
      : json({ status_code: 'FINISHED' }),
  )
  let marked = false
  const published = await advance(
    a,
    { ...post, checkpoint: seal(created.checkpoint) },
    m,
    'temporary',
    async (cp) => {
      marked = cp.submitted === 'yes'
    },
  )
  assert.ok(marked)
  assert.equal(published.status, 'processing')
  mock(() => json({ id: 'published-id', permalink: 'https://www.instagram.com/reel/example/' }))
  assert.equal(
    (
      await advance(
        a,
        { ...post, checkpoint: seal(published.checkpoint) },
        m,
        'temporary',
        async () => {},
      )
    ).status,
    'confirmed',
  )
})
test('resposta perdida da Meta impede uma segunda chamada de publicação', async () => {
  process.env.APP_SECRET = 'uma-chave-ficticia-para-testes-locais-4321'
  await initSecret()
  mock(() => json({ status_code: 'PUBLISHED' }))
  await assert.rejects(
    advance(
      a,
      { ...post, checkpoint: seal({ container: 'c1', submitted: 'yes' }) },
      m,
      'temporary',
      async () => {},
    ),
    /pode ter publicado/,
  )
  assert.ok(!calls.some((p) => p.endsWith('media_publish')))
})
test('Instagram com Login Unificado envia bytes e recupera confirmação do contêiner antes de publicar', async () => {
  process.env.APP_SECRET = 'uma-chave-ficticia-para-testes-locais-4321'
  await initSecret()
  const oldDir = process.env.DATA_DIR
  const dir = await mkdtemp(join(tmpdir(), 'opensocial-reel-'))
  process.env.DATA_DIR = dir
  try {
    const bytes = Buffer.from('video-local-de-teste')
    await mkdir(join(dir, 'media'))
    await writeFile(join(dir, 'media', 'video'), bytes)
    const account = { ...a, scopes: ['instagram_basic', 'instagram_content_publish'] }
    const asset = { ...m, object_key: 'video', metadata: { codec: 'h264', duration: 6 } }
    assert.deepEqual(issues(account, asset.metadata, post.payload), [])
    let checkpoint: Record<string, string> | undefined
    const save = async (value: Record<string, string>) => {
      checkpoint = value
    }
    const step = () =>
      advance(
        account,
        { ...post, checkpoint: checkpoint && seal(checkpoint) },
        asset,
        'unified-token',
        save,
      )
    mock((url, init) => {
      assert.equal(url.hostname, 'graph.facebook.com')
      assert.ok(init?.body instanceof URLSearchParams)
      assert.equal(init.body.get('upload_type'), 'resumable')
      assert.equal(init.body.has('video_url'), false)
      return json({ id: 'container' })
    })
    checkpoint = (await step()).checkpoint
    globalThis.fetch = (async (input, init) => {
      assert.equal(new URL(String(input)).hostname, 'rupload.facebook.com')
      assert.equal(checkpoint?.upload, 'sending')
      const headers = new Headers(init?.headers)
      assert.equal(headers.get('authorization'), 'OAuth unified-token')
      assert.equal(headers.get('file_size'), String(bytes.length))
      assert.equal(headers.get('offset'), '0')
      const result = await (init?.body as unknown as Readable).toArray()
      assert.deepEqual(Buffer.concat(result), bytes)
      throw new TypeError('conexão interrompida depois do envio')
    }) as typeof fetch
    await assert.rejects(step(), /ainda não confirmou/)

    let publishes = 0
    mock((url) => {
      assert.equal(url.hostname, 'graph.facebook.com')
      if (url.pathname.endsWith('/container')) return json({ status_code: 'FINISHED' })
      assert.ok(url.pathname.endsWith('/media_publish'))
      assert.equal(checkpoint?.submitted, 'yes')
      publishes++
      return json({ id: 'remote-reel' })
    })
    checkpoint = (await step()).checkpoint
    mock((url) => {
      assert.equal(url.hostname, 'graph.facebook.com')
      assert.ok(url.pathname.endsWith('/remote-reel'))
      return json({ id: 'remote-reel', permalink: 'https://www.instagram.com/reel/example/' })
    })
    assert.deepEqual(await step(), {
      status: 'confirmed',
      remoteId: 'remote-reel',
      url: 'https://www.instagram.com/reel/example/',
    })
    assert.equal(publishes, 1)
  } finally {
    if (oldDir === undefined) delete process.env.DATA_DIR
    else process.env.DATA_DIR = oldDir
    await rm(dir, { recursive: true, force: true })
  }
})

test('YouTube distingue vídeo processando, disponibilidade correta e quota', async () => {
  process.env.APP_SECRET = 'uma-chave-ficticia-para-testes-locais-4321'
  await initSecret()
  const p = { ...post, payload: { visibility: 'private' }, checkpoint: seal({ id: 'yt-id' }) },
    acct = { platform: 'youtube' }
  for (const [status, privacy, expected] of [
    ['uploaded', 'private', 'processing'],
    ['processed', 'unlisted', 'processing'],
    ['processed', 'private', 'confirmed'],
  ]) {
    mock(() => json({ items: [{ status: { uploadStatus: status, privacyStatus: privacy } }] }))
    assert.equal((await advance(acct, p, m, 'temporary', async () => {})).status, expected)
  }
  mock(() => new Response('', { status: 429, headers: { 'Retry-After': '30' } }))
  await assert.rejects(
    advance(acct, p, m, 'temporary', async () => {}),
    (e: any) => e instanceof ProviderError && e.delay === 30000,
  )
  assert.ok(issues({ platform: 'youtube' }, {}, {}).length >= 3)
})

test('histórico remoto consulta a conta e pagina somente em endpoints oficiais', async () => {
  const from = '2026-11-24T00:00:00Z',
    to = '2026-11-25T00:00:00Z'
  mock((u, init) => {
    assert.equal(u.hostname, 'open.tiktokapis.com')
    assert.equal(JSON.parse(String(init?.body)).cursor, Date.parse(to))
    return json({
      error: { code: 'ok' },
      data: {
        has_more: true,
        cursor: Date.parse(from) + 9000,
        videos: [
          {
            id: '123',
            title: 'Post público',
            create_time: Date.parse(from) / 1000 + 10,
            share_url: 'https://www.tiktok.com/@teste/video/123',
          },
        ],
      },
    })
  })
  const tt = await remotePage({ platform: 'tiktok' }, 'test', from, to)
  assert.equal(tt.items[0].visibility, 'public')
  assert.ok(tt.next)
  mock((u) => {
    assert.equal(u.hostname, 'graph.facebook.com')
    assert.equal(u.searchParams.get('after'), 'page-a')
    return json({
      data: [
        { id: 'ig', caption: 'Reel', timestamp: from },
        { id: 'old', timestamp: '2020-01-01T00:00:00Z' },
      ],
      paging: { next: 'https://example.invalid', cursors: { after: 'page-b' } },
    })
  })
  const ig = await remotePage({ ...a, scopes: ['instagram_basic'] }, 'test', from, to, 'page-a')
  assert.deepEqual(
    ig.items.map((v) => v.id),
    ['ig'],
  )
  assert.equal(ig.next, 'page-b')
  mock((u) =>
    u.pathname.endsWith('/channels')
      ? json({
          items: [
            { id: 'wrong', contentDetails: { relatedPlaylists: { uploads: 'wrong' } } },
            { id: 'mine', contentDetails: { relatedPlaylists: { uploads: 'uploads-mine' } } },
          ],
        })
      : (() => {
          assert.equal(u.searchParams.get('playlistId'), 'uploads-mine')
          return json({
            items: [
              {
                contentDetails: { videoId: 'id', videoPublishedAt: from },
                snippet: { title: 'Short' },
                status: { privacyStatus: 'public' },
              },
            ],
          })
        })(),
  )
  assert.equal(
    (await remotePage({ platform: 'youtube', remote_id: 'mine' }, 'test', from, to)).items[0].id,
    'id',
  )
})
