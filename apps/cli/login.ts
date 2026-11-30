import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Fault } from '../../packages/core/config.ts'
import { StudioClient } from './client.ts'
import { desktopWindowFragment, saveCredential } from './vault.ts'

export async function login(
  client: StudioClient,
  scopes: string[],
  noBrowser: boolean,
  structured = false,
) {
  const check = await client.json('/api/v1/info')
  if (!check.features?.agentOAuth)
    throw new Fault('incompatible_api', 'Atualize o OpenSocial antes de entrar pelo CLI.')
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  let complete: (result: { code: string | null; error: string | null }) => void
  const wait = new Promise<{ code: string | null; error: string | null }>((resolve) => {
    complete = resolve
  })
  let redirectUri: string
  const server = createServer((request, response) => {
    const url = URL.parse(request.url ?? '', redirectUri)
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    if (
      request.method !== 'GET' ||
      !url ||
      url.pathname !== '/opensocial/callback' ||
      url.searchParams.get('state') !== state
    ) {
      response.statusCode = 400
      response.end('Retorno inválido. Volte ao OpenSocial CLI.')
      return
    }
    response.end('Retorno recebido. Volte ao terminal para conferir a conexão.')
    complete({ code: url.searchParams.get('code'), error: url.searchParams.get('error') })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Fault('callback_unavailable', 'O retorno local não pôde ser iniciado.')
  }
  redirectUri = `http://127.0.0.1:${address.port}/opensocial/callback`
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    const registered = await client.post('/api/oauth/register', {
      client_name: 'OpenSocial CLI',
      redirect_uris: [redirectUri],
    })
    if (
      typeof registered.client_id !== 'string' ||
      !registered.redirect_uris?.includes(redirectUri)
    )
      throw new Fault('incompatible_api', 'O OpenSocial não registrou o retorno local do CLI.')
    const resource = client.origin + '/mcp'
    const auth = new URL('/api/oauth/authorize', client.origin)
    auth.search = new URLSearchParams({
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      state,
      resource,
      scope: scopes.join(' '),
    }).toString()
    if (structured)
      process.stdout.write(
        JSON.stringify({
          type: 'consent_required',
          origin: client.origin,
          url: auth.href,
          scopes,
        }) + '\n',
      )
    else process.stderr.write('Revise a conexão no painel do OpenSocial:\n' + auth.href + '\n')
    if (!noBrowser) {
      // The native capability belongs only to the browser opened on this computer.
      auth.hash = await desktopWindowFragment(client.origin)
      const platform = process.platform
      const program =
        platform === 'darwin' ? 'open' : platform === 'win32' ? 'rundll32.exe' : 'xdg-open'
      const args = platform === 'win32' ? ['url.dll,FileProtocolHandler', auth.href] : [auth.href]
      const opener = spawn(program, args, { stdio: 'ignore', windowsHide: true })
      opener.once('error', () => {})
      opener.unref()
    }
    const callback = await Promise.race([
      wait,
      new Promise<never>((_, reject) => {
        deadline = setTimeout(
          () =>
            reject(
              new Fault(
                'consent_timeout',
                'O prazo de autorização terminou. Execute login novamente.',
              ),
            ),
          300_000,
        )
      }),
    ])
    if (callback.error || !callback.code)
      throw new Fault('consent_declined', 'A conexão não foi autorizada pelo titular.', 403)
    const grant = await client.post('/api/oauth/token', {
      grant_type: 'authorization_code',
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code: callback.code,
      code_verifier: verifier,
      resource,
    })
    const connection = await new StudioClient(client.origin, grant.access_token).call(
      'agents_connection',
    )
    await saveCredential(client.origin, grant.access_token)
    return connection
  } finally {
    clearTimeout(deadline)
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
