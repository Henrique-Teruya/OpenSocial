/** Opt-in live acceptance with synthetic media, a signed-in local CLI and Docker. */
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { api } from '../apps/api/server.ts'
import { database } from '../packages/database/index.ts'
import { initSecret } from '../packages/core/config.ts'
import { initStorage } from '../packages/storage/index.ts'
const base = 'http://127.0.0.1:44631',
  dir = await mkdtemp(join(tmpdir(), 'opensocial-live-'))
Object.assign(process.env, {
  PUBLIC_URL: base,
  DATA_DIR: dir,
  STUDIO_PORT: '44632',
  APP_SECRET: randomBytes(32).toString('hex'),
  S3_ENDPOINT: '',
  DATABASE_URL: '',
})
await initSecret()
await initStorage()
const db = await database(),
  app = api(db)
await app.listen({ host: '127.0.0.1', port: 44631 })
const broker = spawn(process.execPath, ['--import', 'tsx', 'apps/studio/connections.ts'], {
  stdio: 'inherit',
  env: process.env,
})
const provider = process.env.STUDIO_TEST_PROVIDER || 'codex'
const dub = process.env.STUDIO_TEST_DUB === '1'
try {
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: {
      email: 'studio@example.test',
      name: 'Estúdio de ensaio',
      password: randomBytes(22).toString('hex'),
    },
  })
  const cookie = login.cookies.map((c) => c.name + '=' + c.value).join('; ')
  async function rpc(name: string, payload: Record<string, unknown> = {}) {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/operations/' + name,
      headers: { cookie, 'idempotency-key': randomUUID() },
      payload,
    })
    assert.equal(r.statusCode, 200, r.body)
    return r.json()
  }
  await rpc('workspace_get')
  const { ticket } = await rpc('studio_pair_start', { provider })
  let connected = false
  for (let i = 0; i < 40 && !connected; i++) {
    try {
      const r = await fetch('http://127.0.0.1:44632/connect', {
        method: 'POST',
        headers: { origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ ticket }),
      })
      const answer = await r.json()
      assert.equal(r.status, 200, answer.message)
      console.log(provider + ' conectado · ' + answer.models.length + ' modelo(s)')
      connected = true
    } catch (e: any) {
      if (e.cause?.code !== 'ECONNREFUSED') throw e
      await wait(500)
    }
  }
  assert.ok(connected)
  const [link] = await rpc('studio_connections'),
    model = link.models[0].id
  const [project] = await rpc('projects_list'),
    name = dub ? 'ensaio.wav' : 'ensaio.mp4',
    source = join(dir, name)
  if (dub) {
    const audio = execFileSync('docker', [
      'run',
      '--rm',
      '--network',
      'none',
      '--entrypoint',
      'python3',
      'opensocial-voice:local',
      '-c',
      [
        'from kokoro_onnx import Kokoro',
        'import soundfile as sf, sys, io',
        'synth = Kokoro("/opt/voice/kokoro.onnx", "/opt/voice/voices.bin")',
        'wave, rate = synth.create("Welcome to our studio. Today we will edit a short video together.", voice="af_heart", lang="en-us")',
        'out = io.BytesIO()',
        'sf.write(out, wave, rate, format="WAV")',
        'sys.stdout.buffer.write(out.getvalue())',
      ].join('\n'),
    ])
    await writeFile(source, audio)
  } else
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=teal:s=320x240:d=2',
      '-c:v',
      'libx264',
      source,
    ])
  const upload = await rpc('media_begin', { projectId: project.id, name })
  const put = await fetch(upload.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream' },
    body: await readFile(source),
  })
  assert.ok(put.ok)
  let chatId = ''
  const prompts = dub
    ? ['Duble este áudio do inglês para português brasileiro. Entregue o áudio dublado em WAV.']
    : [
        'Anime a palavra OLÁ no centro deste vídeo silencioso por dois segundos. Entregue em MP4.',
        'Faça uma nova versão com o texto menor e amarelo, mantendo o vídeo.',
      ]
  for (const prompt of prompts) {
    const r = await rpc('chats_send', {
      provider,
      model,
      prompt,
      ...(chatId
        ? { chatId }
        : {
            projectId: project.id,
            mediaIds: [upload.id],
            toolIds: [dub ? 'dublagem' : 'kinetic-typography'],
          }),
    })
    chatId = r.chatId
    let last: Record<string, any> = {}
    for (let i = 0; i < 240; i++) {
      last = (await rpc('chats_get', { id: chatId })).runs.at(-1)
      if (!['queued', 'running'].includes(last.status)) break
      await wait(3000)
    }
    assert.equal(last.status, 'completed', last.reply)
    const m: { id: string; name: string; metadata: { kind: string; duration: number } } =
      last.assets.find((x: any) => x.direction === 'output')
    assert.equal(m.metadata.kind, dub ? 'audio' : 'video')
    const out = await fetch((await rpc('media_preview', { id: m.id })).url)
    const path = join(dir, r.id + (dub ? '.wav' : '.mp4'))
    await writeFile(path, Buffer.from(await out.arrayBuffer()))
    if (dub) {
      const transcript = JSON.parse(
        execFileSync(
          'docker',
          [
            'run',
            '--rm',
            '--network',
            'none',
            '--mount',
            'type=bind,src=' + path + ',dst=/test.wav,readonly',
            '--entrypoint',
            'studio-voice',
            'opensocial-voice:local',
            'transcribe',
            '/test.wav',
          ],
          { encoding: 'utf8' },
        ),
      )
      assert.equal(transcript.language, 'pt')
      assert.ok(transcript.segments.length)
      console.log(
        'Dublagem verificada por transcrição:',
        transcript.segments.map((s: { text: string }) => s.text).join(' '),
      )
    } else {
      const digest = (file: string) =>
        execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v', '-f', 'md5', '-'], {
          encoding: 'utf8',
        }).trim()
      assert.notEqual(digest(path), digest(source), 'a edição deve alterar quadros do vídeo')
    }
    console.log('Versão ' + last.seq + ' validada · ' + m.name + ' · ' + m.metadata.duration + 's')
  }
  assert.equal((await rpc('chats_get', { id: chatId })).runs.length, prompts.length)
} finally {
  const ended = new Promise<void>((r) => broker.once('exit', () => r()))
  broker.kill('SIGTERM')
  await Promise.race([ended, wait(1500)])
  await app.close()
  await db.close()
  await rm(dir, { recursive: true, force: true })
}
