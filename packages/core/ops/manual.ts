import { z } from 'zod'
import { define } from '../catalog.ts'
import { language, articleId, findManual, readManual } from '../manual.ts'

define(
  'docs_search',
  'Buscar guias e operações no manual desta instalação.',
  'read',
  false,
  {
    query: z.string().max(500).default(''),
    lang: language.default('pt-BR'),
    limit: z.number().int().min(1).max(200).default(20),
  },
  (_, { query, lang, limit }) => findManual(lang, query, limit),
)
define(
  'docs_read',
  'Ler um artigo do manual em Markdown.',
  'read',
  false,
  { id: articleId, lang: language.default('pt-BR') },
  (_, { lang, id }) => readManual(lang, id),
)
