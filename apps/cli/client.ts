import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { Fault } from '../../packages/core/config.ts'

export function studioOrigin(raw = process.env.OPENSOCIAL_URL || 'http://localhost:3000') {
  const url = URL.parse(raw)
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  )
    throw new Fault('invalid_origin', 'Informe a origem HTTPS do estúdio ou um endereço local.')
  return url.origin
}

export async function mediaFile(root: string, path: string) {
  const realRoot = await realpath(root)
  const actual = await realpath(resolve(realRoot, path))
  const child = relative(realRoot, actual)
  if (
    child === '..' ||
    child.startsWith('..' + sep) ||
    isAbsolute(child) ||
    !(await stat(actual)).isFile()
  )
    throw new Fault('outside_media_root', 'O arquivo precisa estar na pasta de mídias autorizada.')
  return actual
}

export class StudioClient {
  constructor(
    readonly origin: string,
    readonly credential?: string,
  ) {}

  async json(path: string, init: RequestInit = {}, timeout = 45_000): Promise<any> {
    const url = new URL(path, this.origin)
    if (url.origin !== this.origin)
      throw new Fault('invalid_origin', 'A resposta apontou para outra instalação.')
    const headers = new Headers(init.headers)
    if (this.credential) headers.set('authorization', 'Bearer ' + this.credential)
    let response
    try {
      response = await fetch(url, {
        ...init,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      })
    } catch (error) {
      if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))
        throw new Fault(
          'timeout',
          'A instalação não respondeu a tempo. Consulte o estado antes de repetir.',
          504,
        )
      throw new Fault(
        'server_unavailable',
        'Não foi possível acessar a instalação do OpenSocial.',
        503,
      )
    }
    const data = await response.json().catch(() => null)
    if (!response.ok)
      throw new Fault(
        data?.code || 'http_error',
        data?.message || 'A instalação respondeu com HTTP ' + response.status + '.',
        response.status,
      )
    if (data === null)
      throw new Fault('incompatible_api', 'A instalação não retornou uma resposta compatível.')
    return data
  }

  post(path: string, args: Record<string, unknown>, headers: Record<string, string> = {}) {
    return this.json(path, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    })
  }

  call(name: string, args: Record<string, unknown> = {}, key?: string) {
    if (!this.credential)
      throw new Fault(
        'credential_missing',
        'Conecte a ferramenta ao estúdio com opensocial login --url ' +
          this.origin +
          ' --no-browser --json.',
        401,
      )
    return this.post('/api/v1/operations/' + name, args, key ? { 'idempotency-key': key } : {})
  }

  upload(url: string, mediaId: string, path: string) {
    const target = new URL(url)
    if (
      target.origin !== this.origin ||
      target.pathname !== '/api/media/' + mediaId + '/upload' ||
      target.username ||
      target.password ||
      target.hash
    )
      throw new Fault(
        'invalid_upload_url',
        'O endereço de envio não corresponde à mídia desta instalação.',
      )
    // The upload ticket is scoped to this media object. The delegated credential stays on the control plane.
    return new StudioClient(this.origin).json(
      target.href,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: createReadStream(path),
        duplex: 'half',
      } as unknown as RequestInit,
      300_000,
    )
  }
}
