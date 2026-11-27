import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readResponse } from '../apps/studio/chatgpt.ts'
import { runChat } from '../apps/studio/main.ts'

function events(parts: unknown[]) {
  return parts.map((p) => 'data: ' + JSON.stringify(p) + '\r\n\r\n').join('')
}
test('stream de assinatura exige conclusão e preserva texto multibyte dividido entre pacotes', async () => {
  const data = new TextEncoder().encode(
    events([{ type: 'response.output_text.delta', delta: 'Ação' }, { type: 'response.completed' }]),
  )
  let index = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (index < data.length) c.enqueue(data.slice(index, index + 1))
      else c.close()
      index++
    },
  })
  assert.equal(await readResponse(stream), 'Ação')
  await assert.rejects(
    readResponse(
      new Response(events([{ type: 'response.output_text.delta', delta: 'parcial' }])).body!,
    ),
    /interrompida/,
  )
  await assert.rejects(
    readResponse(new Response(events([{ type: 'response.failed' }])).body!),
    /interrompeu/,
  )
})

test('o chat usa a assinatura somente no provedor e encaminha propostas para revisão', async () => {
  const original = globalThis.fetch
  const controller = new AbortController()
  const calls: string[] = []
  let turns = 0
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const authorization = new Headers(init?.headers).get('authorization')
    const data = JSON.parse(String(init?.body))
    calls.push(url.pathname)
    if (url.origin === 'https://api.openai.com') {
      assert.equal(authorization, 'Bearer assinatura')
      assert.equal(data.stream, true)
      assert.equal(data.store, false)
      assert.equal(data.model, 'modelo')
      if (turns === 1) assert.match(data.input.at(-1).content, /video-id/)
      const response =
        turns++ === 0
          ? { action: 'query', name: 'media_list', args: {} }
          : {
              action: 'answer',
              message: 'Revise o vídeo.',
              proposals: [
                {
                  mediaId: 'video-id',
                  caption: 'Um vídeo',
                  hashtags: ['teste'],
                  targets: [{ accountId: 'conta' }],
                  mode: 'best',
                },
              ],
            }
      return new Response(
        events([
          { type: 'response.output_text.delta', delta: JSON.stringify(response) },
          { type: 'response.completed' },
        ]),
      )
    }
    assert.equal(authorization, 'Bearer credencial-do-workspace')
    if (url.pathname.endsWith('/poll'))
      return Response.json({
        run: {
          id: 'pedido',
          lease: 'lease',
          model: null,
          catalog: [],
          history: [{ prompt: 'Agende o vídeo', reply: '', proposals: [] }],
        },
      })
    if (url.pathname.endsWith('/query')) {
      assert.equal(data.name, 'media_list')
      return Response.json([{ id: 'video-id', name: 'aula.mp4' }])
    }
    assert.equal(url.pathname, '/api/studio/pedido/finish')
    assert.equal(data.status, 'answered')
    assert.equal(data.proposals[0].mediaId, 'video-id')
    controller.abort()
    return Response.json({})
  }
  try {
    await runChat(
      'http://localhost:3000',
      'credencial-do-workspace',
      async () => 'assinatura',
      'modelo',
      controller.signal,
    )
    assert.deepEqual(calls, [
      '/api/studio/poll',
      '/v1/responses',
      '/api/studio/pedido/query',
      '/v1/responses',
      '/api/studio/pedido/finish',
    ])
  } finally {
    globalThis.fetch = original
    controller.abort()
  }
})
