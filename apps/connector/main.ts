import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { basename } from 'node:path'
import { readManual, findManual, language } from '../../packages/core/manual.ts'
import { mcpServer } from '../../packages/core/mcp.ts'
import { Fault } from '../../packages/core/config.ts'
import { batchManifest } from '../../packages/core/publication-input.ts'
import { results } from '../../packages/core/results.ts'
import { mediaFile, StudioClient, studioOrigin } from '../cli/client.ts'
import { readCredential } from '../cli/vault.ts'
import { ensureUpload, prepareManifest } from '../cli/batch.ts'

const origin = studioOrigin()
const client = async () => new StudioClient(origin, await readCredential(origin, true, 'mcp'))
const server = mcpServer(async (name, args, key) => {
  if (name === 'docs_read') return readManual(language.parse(args.lang), String(args.id))
  if (name === 'docs_search')
    return findManual(language.parse(args.lang), String(args.query), Number(args.limit))
  return (await client()).call(name, args, key)
})
const mediaRoot = process.env.OPENSOCIAL_MEDIA_ROOT
if (mediaRoot) {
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
        const path = await mediaFile(mediaRoot, i.path)
        const api = await client()
        const upload = await api.call(
          'media_begin',
          { name: basename(path), projectId: i.projectId },
          i.requestKey,
        )
        let result
        try {
          result = await api.call('media_preview', { id: upload.id })
        } catch (error) {
          if (!(error instanceof Fault) || error.code !== 'not_found') throw error
          result = await api.upload(upload.uploadUrl, upload.id, path)
        }
        return { content: [{ type: 'text', text: JSON.stringify(result) }] }
      } catch (error) {
        const issue =
          error instanceof Fault
            ? { code: error.code, message: error.message }
            : { code: 'file_unavailable', message: 'Confira o arquivo e a pasta autorizada.' }
        return {
          isError: true,
          content: [
            { type: 'text', text: JSON.stringify({ ...issue, operation: 'media_upload_file' }) },
          ],
        }
      }
    },
  )
  server.registerTool(
    'batches_plan_file',
    {
      description:
        'Pré-validar um manifesto JSON e seus vídeos na pasta autorizada, sem criar rascunhos.',
      inputSchema: { path: z.string() },
      annotations: { readOnlyHint: true },
      outputSchema: { manifest: batchManifest, plan: results.batches_plan },
    },
    async ({ path }) => {
      try {
        const api = await client()
        const info = await api.json('/api/v1/info')
        const { manifest } = await prepareManifest(
          await mediaFile(mediaRoot, path),
          mediaRoot,
          info.maxUploadBytes,
        )
        const plan = await api.call('batches_plan', { manifest })
        return {
          content: [{ type: 'text', text: JSON.stringify({ manifest, plan }) }],
          structuredContent: { manifest, plan },
        }
      } catch (error) {
        const issue =
          error instanceof Fault
            ? { code: error.code, message: error.message }
            : { code: 'invalid_manifest', message: 'Confira o manifesto e a pasta autorizada.' }
        return {
          isError: true,
          content: [
            { type: 'text', text: JSON.stringify({ ...issue, operation: 'batches_plan_file' }) },
          ],
        }
      }
    },
  )
  server.registerTool(
    'batches_upload_file',
    {
      description:
        'Enviar o vídeo de um item já registrado, usando o mesmo ID após uma interrupção.',
      inputSchema: { path: z.string(), batchId: z.uuid(), itemId: z.string().min(1).max(128) },
      annotations: { idempotentHint: true },
      outputSchema: { mediaId: z.string().nullable(), state: z.literal('ready') },
    },
    async ({ path, batchId, itemId }) => {
      try {
        const result = await ensureUpload(
          await client(),
          batchId,
          itemId,
          await mediaFile(mediaRoot, path),
        )
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
        }
      } catch (error) {
        const issue =
          error instanceof Fault
            ? { code: error.code, message: error.message }
            : { code: 'file_unavailable', message: 'Confira o arquivo e a pasta autorizada.' }
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ...issue, operation: 'batches_upload_file', itemId }),
            },
          ],
        }
      }
    },
  )
}
await server.connect(new StdioServerTransport())
