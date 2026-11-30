import { readSkill, skillNames } from './skills.ts'
import { language, findManual, readManual } from './manual.ts'
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { results } from './results.ts'
import { operations } from './operations.ts'
import { Fault } from './config.ts'
export type Runner = (name: string, args: Record<string, unknown>, key?: string) => Promise<any>
export function mcpServer(run: Runner) {
  const server = new McpServer({ name: 'opensocial', version: '0.1.1' })
  server.registerResource(
    'tiktok-skills',
    new ResourceTemplate('opensocial://skills/{name}', {
      list: async () => ({
        resources: skillNames.map((name) => ({
          uri: 'opensocial://skills/' + name,
          name,
          mimeType: 'text/markdown',
        })),
      }),
    }),
    {
      description: 'TikTok skills for ready videos, captions, planning and analytics.',
      mimeType: 'text/markdown',
    },
    async (uri, args) => ({
      contents: [
        { uri: uri.href, mimeType: 'text/markdown', text: await readSkill(String(args.name)) },
      ],
    }),
  )
  server.registerResource(
    'manual',
    new ResourceTemplate('opensocial://docs/{lang}/{id}', {
      list: async () => ({
        resources: (await Promise.all(language.options.map((lang) => findManual(lang))))
          .flat()
          .map((doc) => ({
            uri: doc.uri,
            name: doc.title,
            description: doc.summary,
            mimeType: 'text/markdown',
          })),
      }),
    }),
    {
      mimeType: 'text/markdown',
      description: 'OpenSocial reference and guides / Guias e referência',
    },
    async (uri, args) => {
      const doc = await readManual(language.parse(args.lang), String(args.id))
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: doc.markdown }] }
    },
  )
  for (const [name, op] of Object.entries(operations)) {
    const schema = op.write
      ? op.schema.extend({
          requestKey: z
            .string()
            .min(1)
            .max(160)
            .describe('Chave única desta intenção. Reutilize-a ao repetir a mesma chamada.'),
        })
      : op.schema
    server.registerTool(
      name,
      {
        description: op.description,
        inputSchema: schema,
        outputSchema: z.object({ result: results[name] }),
        annotations: { readOnlyHint: !op.write, idempotentHint: true },
      },
      async (input: any) => {
        const { requestKey, ...args } = input
        try {
          const data = await run(name, args, requestKey)
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(data) }],
            structuredContent: { result: data },
          }
        } catch (e) {
          const error =
            e instanceof Fault
              ? { code: e.code, message: e.message, operation: name }
              : { code: 'operation_failed', message: 'A operação falhou.', operation: name }
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(error) }],
          }
        }
      },
    )
  }
  return server
}
