import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { realpath, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { basename, relative, resolve, isAbsolute, sep } from 'node:path'
import { mcpServer } from '../../packages/core/mcp.ts'
import { Fault } from '../../packages/core/config.ts'
const base = new URL(process.env.OPENSOCIAL_URL || 'http://localhost:3000')
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) && base.protocol !== 'https:')
  throw Error('Use HTTPS para instalações remotas.')
const credential = process.env.OPENSOCIAL_TOKEN
if (!credential) throw Error('Configure OPENSOCIAL_TOKEN com a delegação do workspace.')
async function call(name: string, args: Record<string, unknown>, key?: string) {
  const r = await fetch(new URL('/api/v1/operations/' + name, base), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + credential,
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: JSON.stringify(args),
  })
  const data = await r.json()
  if (!r.ok) throw new Fault(data.code || 'http_error', data.message || 'Falha na API.', r.status)
  return data
}
const server = mcpServer(call)
if (process.env.OPENSOCIAL_MEDIA_ROOT) {
  const root = await realpath(process.env.OPENSOCIAL_MEDIA_ROOT)
  server.registerTool(
    'media_upload_file',
    {
      description: 'Enviar vídeo, áudio ou imagem da pasta autorizada.',
      inputSchema: {
        path: z.string(),
        projectId: z.string(),
        requestKey: z.string().min(1).max(160),
      },
    },
    async (i) => {
      try {
        const path = await realpath(resolve(root, i.path)),
          child = relative(root, path)
        if (
          child === '..' ||
          child.startsWith('..' + sep) ||
          isAbsolute(child) ||
          !(await stat(path)).isFile()
        )
          throw Error('Arquivo fora da pasta autorizada.')
        const upload = await call(
          'media_begin',
          { name: basename(path), projectId: i.projectId },
          i.requestKey,
        )
        let result
        try {
          result = await call('media_preview', { id: upload.id })
        } catch {
          const url = new URL(upload.uploadUrl)
          if (url.origin !== base.origin)
            throw Error('Origem de upload diferente da instalação configurada.')
          const r = await fetch(url, {
            method: 'PUT',
            headers: { 'content-type': 'application/octet-stream' },
            body: createReadStream(path),
            duplex: 'half',
            redirect: 'error',
          } as any)
          if (!r.ok) throw Error('O upload falhou (' + r.status + ').')
          result = await r.json()
        }
        return { content: [{ type: 'text', text: JSON.stringify(result) }] }
      } catch (e) {
        return {
          isError: true,
          content: [{ type: 'text', text: e instanceof Error ? e.message : 'Falha no upload.' }],
        }
      }
    },
  )
}
await server.connect(new StdioServerTransport())
