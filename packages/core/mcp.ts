import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { results } from './results.ts'
import { operations } from './operations.ts'
import { Fault } from './config.ts'
export type Runner = (name: string, args: Record<string, unknown>, key?: string) => Promise<any>
export function mcpServer(run: Runner) {
  const server = new McpServer({ name: 'opensocial', version: '0.1.0' })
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
              ? { code: e.code, message: e.message }
              : { code: 'operation_failed', message: 'A operação falhou.' }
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
