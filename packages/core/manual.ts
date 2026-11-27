import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { Fault } from './config.ts'

export const language = z.enum(['pt-BR', 'en'])
export type Language = z.infer<typeof language>
export const articleId = z.string().regex(/^[a-z][a-z0-9_-]{0,100}$/)
export const manualEntry = z.object({
  id: articleId,
  lang: language,
  title: z.string(),
  summary: z.string(),
  url: z.string(),
  uri: z.string(),
})
export const manualArticle = manualEntry.extend({ markdown: z.string() })
const root = fileURLToPath(new URL('../../apps/site/manual/', import.meta.url))
export function manualPath(lang: Language, id?: string) {
  const dir = join(root, language.parse(lang))
  return id === undefined ? dir : join(dir, articleId.parse(id) + '.md')
}
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const collections = new Map<Language, Promise<z.infer<typeof manualArticle>[]>>()
export async function manualDocs(lang: Language) {
  lang = language.parse(lang)
  if (!collections.has(lang)) {
    const dir = manualPath(lang)
    const loading = readdir(dir).then((names) =>
      Promise.all(
        names
          .filter((n) => n.endsWith('.md'))
          .sort()
          .map(async (n) => {
            const id = articleId.parse(n.slice(0, -3))
            const markdown = await readFile(join(dir, n), 'utf8')
            const [title, summary] = markdown.trim().split(/\n\s*\n/)
            return {
              id,
              lang,
              title: title.replace(/^# /, ''),
              summary,
              url: '/docs/' + lang + '/' + id + '.html',
              uri: 'opensocial://docs/' + lang + '/' + id,
              markdown,
            }
          }),
      ),
    )
    collections.set(lang, loading)
    loading.catch(() => collections.delete(lang))
  }
  return collections.get(lang)!
}
export async function readManual(lang: Language, id: string) {
  const key = articleId.parse(id)
  const doc = (await manualDocs(lang)).find((d) => d.id === key)
  if (!doc) throw new Fault('not_found', 'Artigo não encontrado / Article not found.', 404)
  return doc
}
const stopWords = new Set(
  'como para com uma dos das que meu minha quais por qual the are and can how do does with from for this what you my to of is'.split(
    ' ',
  ),
)
async function rankManual(lang: Language, query: string) {
  const words = normalize(query)
    .split(/[^\p{L}\p{N}_-]+/u)
    .filter((w) => w.length > 1 && !stopWords.has(w))
  const docs = await manualDocs(lang)
  return docs
    .map(({ markdown, ...entry }) => {
      const title = normalize(entry.title + ' ' + entry.id),
        summary = normalize(entry.summary),
        body = normalize(markdown.split('## JSON Schema')[0])
      const score = words.reduce(
        (s, w) =>
          s +
          (title.includes(w) ? 9 : 0) +
          (summary.includes(w) ? 4 : 0) +
          (body.includes(w) ? 1 : 0),
        0,
      )
      return { score, entry }
    })
    .filter((x) => !query.trim() || x.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
}

export async function findManual(lang: Language, query = '', limit = 200) {
  return (await rankManual(lang, query)).slice(0, limit).map((x) => x.entry)
}
export async function suggestedManual(query: string) {
  if (!query.trim()) return []
  const matches = (await Promise.all(language.options.map((lang) => rankManual(lang, query))))
    .flat()
    .sort((a, b) => b.score - a.score)
  const first = matches[0]
  return first
    ? matches
        .filter((m) => m.entry.lang === first.entry.lang)
        .slice(0, 2)
        .map((m) => m.entry)
    : []
}
