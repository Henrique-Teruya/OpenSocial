import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { Fault } from './config.ts'

export const skillsPath = fileURLToPath(new URL('../../skills/', import.meta.url))
const topics = {
  'caption-writer': /legenda|caption|hashtag|postar|publicar|publish|\bpost\b/i,
  'audience-insights':
    /m[eé]trica|insight|audience|audi[eê]ncia|analytics|desempenho|view|visualiza/i,
  'content-planner': /agend|calend|planej|schedule|planner|hor[aá]rio/i,
  'hook-scripter': /gancho|hook|abertura|opening line/i,
  humanizer: /natural|humaniz|tom de voz|voice|wording/i,
  'profile-optimizer': /perfil|profile|\bbio\b/i,
  repurposer: /adapt|repurpose|reaproveit/i,
  'trend-mapper': /trend|tend[eê]ncia/i,
}
export const skillNames = Object.keys(topics).map((name) => 'opensocial-tt-' + name)
export function readSkill(name: string) {
  if (!skillNames.includes(name)) throw new Fault('not_found', 'Skill desconhecida.', 404)
  return readFile(join(skillsPath, name, 'SKILL.md'), 'utf8')
}
export async function skillInstructions(query: string) {
  if (/instagram|youtube/i.test(query) && !/tik\s*tok/i.test(query)) return ''
  const matches = Object.entries(topics).filter(([, pattern]) => pattern.test(query))
  if (!matches.length) return ''
  return (
    'For TikTok destinations only.\n' +
    (await Promise.all(matches.map(([name]) => readSkill('opensocial-tt-' + name)))).join('\n\n')
  )
}
