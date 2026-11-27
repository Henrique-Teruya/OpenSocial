import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { modelList } from '../../packages/core/studio-link.ts'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const jwks = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer))
const required = 'chatgpt.tokens.use.direct'
const random = () => randomBytes(32).toString('base64url')
const tokens = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().optional(),
  expires_in: z.number().positive(),
  scope: z.string().optional(),
})
export type ChatGPTAccount = {
  clientId: string
  subject: string
  label: string
  access: string
  refresh: string
  expires: number
}
export async function persist(path: string, value: unknown) {
  const tmp = path + '.' + randomUUID()
  await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
  await rename(tmp, path)
}
async function exchange(fields: Record<string, string>) {
  const res = await fetch(issuer + '/api/accounts/oauth/token', {
    method: 'POST',
    redirect: 'error',
    body: new URLSearchParams({ ...fields, resource }),
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw Error('A sessão do ChatGPT precisa ser autorizada em Configurações.')
  const result = tokens.parse(await res.json())
  if (result.scope && !result.scope.split(' ').includes(required))
    throw Error('Autorize o uso do seu plano ChatGPT.')
  return result
}
export async function signIn(
  dir: string,
  previous?: Pick<ChatGPTAccount, 'clientId' | 'subject'>,
): Promise<ChatGPTAccount> {
  const hostFile = join(dir, 'host-id')
  await writeFile(hostFile, 'urn:uuid:' + randomUUID(), { flag: 'wx', mode: 0o600 }).catch((e) => {
    if (e.code !== 'EEXIST') throw e
  })
  const state = random(),
    nonce = random(),
    verifier = random()
  let done!: (url: URL) => void
  const callback = new Promise<URL>((resolve) => {
    done = resolve
  })
  const listener = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    if (
      req.method !== 'GET' ||
      url.pathname !== '/auth/callback' ||
      url.searchParams.get('state') !== state
    ) {
      res.writeHead(400)
      res.end()
      return
    }
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    })
    res.end('Retorne ao OpenSocial para conferir a conexão.')
    done(url)
  })
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', resolve)
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const address = listener.address()
    if (!address || typeof address === 'string') throw Error('Retorno local indisponível.')
    const redirect = 'http://127.0.0.1:' + address.port + '/auth/callback'
    const url = new URL('/api/accounts/authorize', issuer)
    url.search = new URLSearchParams({
      client_id: previous?.clientId || 'dynamic_agent_client',
      ...(!previous && { agent_name_hint: 'OpenSocial' }),
      ext_agent_host_id: await readFile(hostFile, 'utf8'),
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'openid profile email offline_access resource.invoke ' + required,
      resource,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString()
    const windows = process.platform === 'win32'
    const browser = spawn(
      windows ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open',
      windows ? ['url.dll,FileProtocolHandler', url.href] : [url.href],
      { stdio: 'ignore', windowsHide: true },
    )
    const result = await Promise.race([
      callback,
      new Promise<never>((_, reject) => {
        browser.once('error', () => reject(Error('Não foi possível abrir o navegador.')))
        timer = setTimeout(() => reject(Error('O login do ChatGPT expirou.')), 300000)
      }),
    ])
    const code = result.searchParams.get('code'),
      clientId = result.searchParams.get('client_id') || previous?.clientId
    if (
      result.searchParams.has('error') ||
      !code ||
      !clientId ||
      clientId === 'dynamic_agent_client' ||
      (previous && clientId !== previous.clientId)
    )
      throw Error('O login com ChatGPT não foi autorizado.')
    const t = await exchange({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      client_id: clientId,
    })
    if (!t.scope?.split(' ').includes(required) || !t.id_token || !t.refresh_token)
      throw Error('Permissão de uso do plano ChatGPT incompleta.')
    const { payload } = await jwtVerify(t.id_token, jwks, {
      issuer,
      audience: clientId,
      requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
    })
    if (payload.nonce !== nonce || !payload.sub || (previous && previous.subject !== payload.sub))
      throw Error('A identidade do ChatGPT mudou durante o login.')
    return {
      clientId,
      subject: payload.sub,
      label: typeof payload.email === 'string' ? payload.email : 'ChatGPT',
      access: t.access_token,
      refresh: t.refresh_token,
      expires: Date.now() + t.expires_in * 1000,
    }
  } finally {
    clearTimeout(timer)
    listener.close()
    listener.closeAllConnections()
  }
}
export async function accessToken(account: ChatGPTAccount, save: () => Promise<void>) {
  if (account.expires <= Date.now() + 60000) {
    const t = await exchange({
      grant_type: 'refresh_token',
      client_id: account.clientId,
      refresh_token: account.refresh,
    })
    account.access = t.access_token
    account.refresh = t.refresh_token || account.refresh
    account.expires = Date.now() + t.expires_in * 1000
    await save()
  }
  return account.access
}
export async function listModels(access: string) {
  const res = await fetch(resource + '/models', {
    headers: { authorization: 'Bearer ' + access },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw Error('O ChatGPT não liberou o catálogo de modelos desta conta.')
  const data = (await res.json()) as {
    models: Array<{ visibility: string; slug: string; display_name: string }>
  }
  return modelList.parse(
    data.models
      .filter((m) => m.visibility === 'list')
      .map((m) => ({ id: m.slug, name: m.display_name })),
  )
}
export async function revoke(account: ChatGPTAccount) {
  const res = await fetch(issuer + '/.well-known/openid-configuration', {
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Error('Falha ao consultar o provedor.')
  const endpoint = new URL((await res.json()).revocation_endpoint)
  if (endpoint.origin !== issuer) throw Error('Endereço de revogação inválido.')
  const result = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: account.clientId,
      token: account.refresh,
      token_type_hint: 'refresh_token',
    }),
  })
  if (!result.ok) throw Error('O ChatGPT ainda não confirmou a revogação.')
}
export async function answer(
  access: string,
  model: string,
  instructions: string,
  input: unknown[],
  signal: AbortSignal,
) {
  const res = await fetch(resource + '/responses', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' },
    body: JSON.stringify({ model, instructions, input, store: false, stream: true }),
  })
  if (!res.ok || !res.body)
    throw Error(
      res.status === 429
        ? 'Limite do plano ChatGPT atingido.'
        : 'O ChatGPT recusou a consulta (' + res.status + ').',
    )
  return readResponse(res.body)
}
export async function readResponse(body: ReadableStream<Uint8Array>) {
  let pending = '',
    message = '',
    completed = false
  const decoder = new TextDecoder()
  const reader = body.getReader()
  try {
    while (true) {
      const part = await reader.read()
      pending += decoder.decode(part.value, { stream: !part.done })
      if (pending.length > 2_000_000) throw Error('Resposta extensa demais.')
      const lines = pending.split('\n')
      pending = part.done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data || data === '[DONE]') continue
        const e = JSON.parse(data)
        if (e.type === 'response.output_text.delta' && typeof e.delta === 'string')
          message += e.delta
        if (message.length > 150000) throw Error('Resposta extensa demais.')
        if (['response.failed', 'response.incomplete', 'error'].includes(e.type))
          throw Error(
            'O ChatGPT interrompeu a resposta. Confira o limite de uso e tente novamente.',
          )
        if (e.type === 'response.completed') completed = true
      }
      if (part.done || completed) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  if (!completed || !message) throw Error('A resposta do ChatGPT foi interrompida.')
  return message
}
