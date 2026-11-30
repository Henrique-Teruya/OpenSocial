// Exercises the staged install, without a system Node or developer checkout on the PATH.
import assert from 'node:assert/strict'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { promisify } from 'node:util'
const exec = promisify(execFile)
const cliPath = process.env.OPENSOCIAL_TEST_CLI
  ? await realpath(process.env.OPENSOCIAL_TEST_CLI)
  : undefined
const runtime = cliPath
  ? resolve(dirname(cliPath), process.platform === 'darwin' ? '../Resources/runtime' : 'runtime')
  : resolve('desktop/dist/runtime')
const home = await mkdtemp(join(tmpdir(), 'opensocial-install-test-'))
const bridgePort = createServer()
await new Promise((resolve, reject) => {
  bridgePort.once('error', reject)
  bridgePort.listen(0, '127.0.0.1', resolve)
})
const studioPort = String(bridgePort.address().port)
await new Promise((resolve) => bridgePort.close(resolve))
const env = { ...process.env, OPENSOCIAL_DESKTOP_HOME: home, STUDIO_PORT: studioPort }
delete env.OPENSOCIAL_URL
const cli = async (...args) => {
  const bin =
    process.env.OPENSOCIAL_TEST_CLI ||
    join(runtime, 'bin', process.platform === 'win32' ? 'node.exe' : 'node')
  const prefix = process.env.OPENSOCIAL_TEST_CLI ? [] : [join(runtime, 'desktop', 'launch.mjs')]
  const { stdout } = await exec(bin, [...prefix, ...args], { cwd: home, env, timeout: 170000 })
  return JSON.parse(stdout)
}
try {
  assert.equal((await cli('service', 'status')).running, false)
  const before = performance.now()
  const [a, b] = await Promise.all([cli('service', 'start'), cli('service', 'start')])
  const startupSeconds = (performance.now() - before) / 1000
  if (process.platform === 'win32' && cliPath)
    assert.ok(startupSeconds < 120, 'Detached service kept the launcher output open')
  assert.equal(a.origin, b.origin)
  assert.equal(a.running, true)
  const clip = resolve('apps/site/assets/entre-picos.mp4'),
    suffix = process.platform === 'win32' ? '.exe' : ''
  const probe = await exec(join(runtime, 'bin', 'ffprobe' + suffix), [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name',
    '-of',
    'json',
    clip,
  ])
  assert.equal(JSON.parse(probe.stdout).streams[0].codec_name, 'h264')
  await exec(join(runtime, 'bin', 'ffmpeg' + suffix), [
    '-v',
    'error',
    '-nostdin',
    '-f',
    'mov',
    '-i',
    clip,
    '-frames:v',
    '1',
    '-vf',
    'scale=160:-2',
    join(home, 'thumbnail.jpg'),
  ])
  const photo = await readFile(join(home, 'thumbnail.jpg'))
  assert.equal(photo.readUInt16BE(), 0xffd8)
  for (const [format, codec, asset] of [
    ['png_pipe', 'png', 'web/opensocial-ai-dois-picos-barras-120.png'],
    ['jpeg_pipe', 'mjpeg', 'web/opensocial-ai-120.jpg'],
    ['webp_pipe', 'webp', 'apps/site/manual/media/accounts.webp'],
  ]) {
    const check = await exec(join(runtime, 'bin', 'ffprobe' + suffix), [
      '-v',
      'error',
      '-f',
      format,
      '-show_entries',
      'stream=codec_name,width,height',
      '-of',
      'json',
      join(runtime, asset),
    ])
    const stream = JSON.parse(check.stdout).streams[0]
    assert.equal(stream.codec_name, codec)
    assert.ok(stream.width > 0 && stream.height > 0, format)
  }
  const base = a.origin
  assert.equal((await (await fetch(base + '/health')).json()).status, 'ok')
  const html = await (await fetch(base + '/estudio')).text()
  for (const [, asset] of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g))
    assert.equal((await fetch(base + asset)).status, 200)
  assert.match(html, /_next\/static/)
  for (const path of ['/docs', '/termos', '/privacidade']) {
    assert.equal((await fetch(base + path)).status, 200, path)
  }
  const spoofed = await new Promise((resolve, reject) => {
    get(base + '/api/v1/info', { headers: { Host: 'wrong.example' } }, (res) => {
      res.resume()
      resolve(res.statusCode)
    }).on('error', reject)
  })
  assert.equal(spoofed, 403)
  const docs = await cli('docs', 'list', '--json')
  assert.ok(docs.length > 1)
  const skills = await cli('skills', 'list', '--json')
  assert.ok(skills.includes('opensocial-tt-caption-writer'))
  assert.ok(skills.includes('opensocial-tt-content-planner'))
  assert.equal(
    (await cli('profile', 'use', 'https://social.example.org')).origin,
    'https://social.example.org',
  )
  assert.equal((await cli('profile', 'show')).local, false)
  await cli('profile', 'local')
  await cli('service', 'stop')
  assert.equal((await cli('service', 'status')).running, false)
  assert.ok((await cli('service', 'start')).running)
  console.log('First local startup, seconds:', startupSeconds.toFixed(2))
  console.log(
    'Desktop package: isolated profile, concurrent start, health, media metadata and poster frame, UI assets, offline docs, self-hosted profile, restart OK.',
  )
} catch (e) {
  console.error(await readFile(join(home, 'service.log'), 'utf8').catch(() => ''))
  throw e
} finally {
  await cli('service', 'stop').catch(() => {})
  await rm(home, { recursive: true, force: true })
}
