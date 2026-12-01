import { cliAnswer, cliModel } from './cli-provider.ts'
import { z } from 'zod'
import { modelList } from '../../packages/core/studio-link.ts'

export type ServiceProvider = 'claude' | 'antigravity'
const settings = {
  claude: { name: 'Claude', key: 'ANTHROPIC_API_KEY', model: 'OPENSOCIAL_CLAUDE_MODEL' },
  antigravity: {
    name: 'Antigravity',
    key: 'GEMINI_API_KEY',
    model: 'OPENSOCIAL_ANTIGRAVITY_AGENT',
  },
} as const
const textBlock = z.object({ type: z.string(), text: z.string().optional() })

export async function providerAnswer(
  provider: ServiceProvider,
  model: string,
  instructions: string,
  input: { role: string; content: string }[],
  signal: AbortSignal,
) {
  if (model === cliModel) return cliAnswer(provider, instructions, input, signal)
  const { key, name } = settings[provider]
  const credential = process.env[key]
  if (!credential) throw Error(`Configure ${key} na ponte local e reinicie a ponte.`)
  const claude = provider === 'claude'
  const url = claude
    ? 'https://api.anthropic.com/v1/messages'
    : 'https://generativelanguage.googleapis.com/v1beta/interactions'
  const headers: Record<string, string> = claude
    ? { 'x-api-key': credential, 'anthropic-version': '2023-06-01' }
    : { 'x-goog-api-key': credential, 'Api-Revision': '2026-05-20' }
  const body = claude
    ? { model, max_tokens: 8192, system: instructions, messages: input }
    : {
        agent: model,
        environment: 'remote',
        input: instructions + '\n\nConversa (JSON):\n' + JSON.stringify(input),
      }
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    redirect: 'error',
  })
  if (!response.ok)
    throw Error(
      `${name} respondeu HTTP ${response.status}. Confira a credencial, o modelo e a cota da ponte.`,
    )
  const data = await response.json()
  let blocks
  if (claude) {
    if (data.stop_reason !== 'end_turn' && data.stop_reason !== 'stop_sequence')
      throw Error('O Claude interrompeu a resposta.')
    blocks = data.content
  } else {
    if (data.status !== 'completed') throw Error('O Antigravity não concluiu a interação.')
    const steps = z
      .array(z.object({ type: z.string(), content: z.unknown().optional() }))
      .parse(data.steps)
    blocks = steps.findLast((step) => step.type === 'model_output')?.content
  }
  const result = z
    .array(textBlock)
    .parse(blocks)
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim()
  if (!result) throw Error(`${name} devolveu uma resposta vazia.`)
  return result
}

export async function probeCli(
  provider: 'codex' | ServiceProvider,
  signal = AbortSignal.timeout(180000),
) {
  await cliAnswer(
    provider,
    'Responda em uma palavra.',
    [{ role: 'user', content: 'Responda OK.' }],
    signal,
  )
  const name = provider === 'codex' ? 'Codex' : settings[provider].name
  return modelList.parse([{ id: cliModel, name: `${name} · cliente local` }])
}

export async function probeProvider(provider: ServiceProvider) {
  const setting = settings[provider]
  if (!process.env[setting.key]) return probeCli(provider)
  const model =
    process.env[setting.model] || (provider === 'antigravity' ? 'antigravity-preview-09-2026' : '')
  if (!model || model === cliModel)
    throw Error(
      `Informe em ${setting.model} o ID de um modelo disponível na sua conta e reinicie a ponte.`,
    )
  const models = modelList.parse([{ id: model, name: `${setting.name} · ${model}` }])
  await providerAnswer(
    provider,
    model,
    'Responda em uma palavra.',
    [{ role: 'user', content: 'Responda OK.' }],
    AbortSignal.timeout(180000),
  )
  return models
}
