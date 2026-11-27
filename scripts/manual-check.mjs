import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildManual } from '../apps/site/manual-site.mjs'

const manual = fileURLToPath(new URL('../apps/site/manual/', import.meta.url))
const skills = fileURLToPath(new URL('../skills/', import.meta.url))
const temp = await mkdtemp(join(tmpdir(), 'opensocial-docs-'))
try {
  await buildManual(temp, false)
  const journeys = JSON.parse(await readFile(join(manual, 'journeys.json'), 'utf8'))
  const index = await readFile(join(temp, 'llms.txt'), 'utf8')
  assert.deepEqual(Object.keys(journeys).sort(), [
    'accounts',
    'agents',
    'campaign',
    'publish',
    'review',
  ])
  const articles = await readdir(join(manual, 'en'))
  for (const lang of ['pt-BR', 'en']) {
    const folder = join(temp, 'docs', lang)
    assert.deepEqual((await readdir(join(manual, lang))).sort(), [...articles].sort())
    const entries = JSON.parse(await readFile(join(folder, 'search.json'), 'utf8'))
    assert.equal(entries.length, articles.length)
    for (const { id, title } of entries) {
      const page = join(folder, id + '.html')
      const html = await readFile(page, 'utf8')
      const md = await readFile(join(folder, id + '.md'), 'utf8')
      assert.ok(md.startsWith('# ' + title + '\n'), id)
      assert.ok(index.includes('/docs/' + lang + '/' + id + '.md'), id)
      for (const [, name] of md.matchAll(
        /(?:opensocial:\/\/skills\/|opensocial skills read )([a-z0-9-]+)`/g,
      )) {
        await access(join(skills, name, 'SKILL.md'))
      }
      if (journeys[id]) assert.match(md, /!\[[^\]]+\]\(\.\.\/media\/[\w-]+\.webp\)/, id)
      for (const [, url] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
        if (!url.startsWith('/')) await access(resolve(dirname(page), url))
      }
      if (journeys[id]) {
        assert.ok(html.includes('<video controls') && html.includes('data-slide'))
        const captions = await readFile(join(temp, 'docs/media', id + '.' + lang + '.vtt'), 'utf8')
        assert.match(captions, /^WEBVTT/)
        for (const [, pt, en] of journeys[id]) assert.ok(captions.includes(lang === 'en' ? en : pt))
      }
    }
  }
  for (const id of Object.keys(journeys)) {
    const movie = join(manual, 'media', id + '.mp4')
    assert.ok((await stat(movie)).size > 5000)
    const probe = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', movie],
        { encoding: 'utf8' },
      ),
    )
    assert.equal(probe.streams.length, 1, id)
    assert.equal(probe.streams[0].codec_name, 'h264', id)
    assert.ok(Math.abs(Number(probe.format.duration) - journeys[id].length * 5) < 0.25, id)
  }
  const cli = fileURLToPath(new URL('./opensocial.mjs', import.meta.url))
  const env = { ...process.env, OPENSOCIAL_URL: 'http://127.0.0.1:1', OPENSOCIAL_TOKEN: '' }
  for (const lang of ['en', 'pt-BR']) {
    const run = (...args) =>
      execFileSync(process.execPath, [cli, 'docs', ...args, '--lang', lang, '--json'], {
        encoding: 'utf8',
        env,
        cwd: temp,
      })
    assert.equal(JSON.parse(run('list')).length, articles.length)
    assert.equal(
      JSON.parse(run('read', 'campaign')).markdown,
      await readFile(JSON.parse(run('path', 'campaign')), 'utf8'),
    )
    assert.ok(
      JSON.parse(run('search', 'batches_apply')).some((entry) => entry.id === 'op-batches_apply'),
    )
  }
  console.log(
    articles.length +
      ' articles per language, 5 walkthroughs, captions, media, internal links and offline CLI verified.',
  )
} finally {
  await rm(temp, { recursive: true, force: true })
}
