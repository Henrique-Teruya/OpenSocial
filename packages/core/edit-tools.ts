import { readdir, readFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { Fault } from './config.ts'

export const provider = z.enum(['codex', 'claude', 'antigravity'])
export const editTool = z.object({ id: z.string(), title: z.string(), body: z.string() })
export async function toolLibrary() {
  const folder =
    process.env.OPENSOCIAL_TOOLS_DIR || fileURLToPath(new URL('../../tools/', import.meta.url))
  const items = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name.startsWith('.')) continue
    const path = join(folder, entry.name)
    if ((await lstat(path)).size > 65536)
      throw new Fault('tool_size', entry.name + ' excede 64 KiB.')
    const body = await readFile(path, 'utf8'),
      id = entry.name.slice(0, -3)
    items.push({ id, title: /^#\s+([^\n]+)/m.exec(body)?.[1].trim() || id, body })
  }
  return items.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
}
