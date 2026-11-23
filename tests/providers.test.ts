import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, issues, ProviderError } from '../packages/integrations/index.ts'
import { initSecret, seal } from '../packages/core/config.ts'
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
  assert.ok(issues('youtube', {}, {}).length >= 3)
})
