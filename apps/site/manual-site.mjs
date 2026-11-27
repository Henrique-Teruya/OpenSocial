import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('./manual/', import.meta.url))
const languages = ['pt-BR', 'en']
const groups = [
  ['Primeiros passos', 'Getting started', ['start', 'overview', 'workspace']],
  ['IA e biblioteca', 'AI and library', ['models', 'chat', 'skills', 'library']],
  [
    'Publicar e acompanhar',
    'Publish and measure',
    ['accounts', 'publish', 'calendar', 'analytics', 'review'],
  ],
  ['Trabalhar com agentes', 'Work with agents', ['agents', 'api', 'campaign']],
  ['Administrar o estúdio', 'Manage your studio', ['team']],
]
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const inline = (s) =>
  escape(s)
    .replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
function render(md) {
  const parts = md.trim().split(/^((?:\x60{3}|~{3})[a-z]*\n[\s\S]*?^(?:\x60{3}|~{3})$)/gm)
  return parts
    .map((part, i) => {
      if (i % 2)
        return (
          '<pre tabindex="0"><code>' +
          escape(part.split('\n').slice(1, -1).join('\n')) +
          '</code></pre>'
        )
      return part
        .trim()
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((s) => {
          if (s.startsWith('# ')) return '<h1>' + inline(s.slice(2)) + '</h1>'
          if (s.startsWith('## ')) return '<h2>' + inline(s.slice(3)) + '</h2>'
          const image = /^!\[([^\]]+)\]\(\.\.\/media\/([\w-]+\.webp)\)$/.exec(s)
          if (image)
            return (
              '<figure><a href="../media/' +
              image[2] +
              '"><img width="1280" height="800" src="../media/' +
              image[2] +
              '" alt="' +
              escape(image[1]) +
              '"></a></figure>'
            )
          if (/^\d+\. /.test(s))
            return (
              '<ol start="' +
              parseInt(s, 10) +
              '">' +
              s
                .split(/\n(?=\d+\. )/)
                .map((row) => '<li>' + inline(row.replace(/^\d+\. /, '')) + '</li>')
                .join('') +
              '</ol>'
            )
          return '<p>' + inline(s) + '</p>'
        })
        .join('\n')
    })
    .join('\n')
}
const a = (href, label) => '<a href="' + escape(href) + '">' + escape(label) + '</a>'
const clock = (n) =>
  '00:' +
  String(Math.floor(n / 60)).padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0') +
  '.000'
export async function buildManual(publicRoot, studio) {
  const root = join(publicRoot, 'docs'),
    journeys = JSON.parse(await readFile(join(source, 'journeys.json'), 'utf8'))
  // This output tree contains only the generated manual. Drop retired articles and assets on rebuild.
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  await cp(join(source, 'media'), join(root, 'media'), { recursive: true })
  await cp(new URL('./assets/body.woff2', import.meta.url), join(root, 'body.woff2'))
  for (const name of ['manual.css', 'manual.js'])
    await cp(new URL(name, import.meta.url), join(root, name))
  const listings = []
  for (const lang of languages) {
    const english = lang === 'en',
      other = english ? 'pt-BR' : 'en',
      n = english ? 1 : 0,
      L = (pt, en) => (english ? en : pt)
    const folder = join(root, lang)
    await mkdir(folder, { recursive: true })
    const docs = new Map()
    for (const name of (await readdir(join(source, lang)))
      .filter((name) => name.endsWith('.md'))
      .sort()) {
      const md = await readFile(join(source, lang, name), 'utf8')
      const [h, summary] = md.trim().split(/\n\s*\n/)
      const id = name.slice(0, -3)
      docs.set(id, { id, title: h.slice(2), summary, md })
      listings.push('- [' + h.slice(2) + '](/docs/' + lang + '/' + name + ')')
      await writeFile(join(folder, name), md)
    }
    const refs = [...docs.keys()].filter((id) => id.startsWith('op-'))
    const sections = [
      ...groups,
      [
        L('Referência de operações', 'Operation reference'),
        L('Referência de operações', 'Operation reference'),
        refs,
      ],
    ]
    for (const id of docs.keys())
      if (!sections.some((g) => g[2].includes(id))) throw Error('Unindexed article: ' + id)
    const search = JSON.stringify(
      [...docs.values()].map(({ id, title, summary, md }) => ({
        id,
        title,
        summary,
        terms: md.split('## JSON Schema')[0].slice(0, 5000),
      })),
    ).replace(/</g, '\\u003c')
    await writeFile(join(folder, 'search.json'), search)
    function layout(id, title, body) {
      const logo =
        '<a class="brand" href="' +
        (studio ? '/estudio' : '/') +
        '"><img width="32" height="32" src="' +
        (studio ? '/comercial/' : '/') +
        'assets/opensocial.png" alt="">OpenSocial</a>'
      const nav = sections
        .map(
          (g, i) =>
            '<details ' +
            (i !== sections.length - 1 || refs.includes(id) ? 'open' : '') +
            '><summary>' +
            escape(g[n]) +
            '</summary>' +
            g[2]
              .map(
                (k) =>
                  '<a ' +
                  (id === k ? 'aria-current="page" ' : '') +
                  'href="' +
                  k +
                  '.html">' +
                  escape(docs.get(k).title) +
                  '</a>',
              )
              .join('') +
            '</details>',
        )
        .join('')
      return (
        '<!doctype html><html lang="' +
        lang +
        '"><head><meta charset="utf-8"><base href="/docs/' +
        lang +
        '/"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
        escape(title) +
        ' · OpenSocial</title><link rel="stylesheet" href="../manual.css"><link rel="alternate" hreflang="' +
        other +
        '" href="../' +
        other +
        '/' +
        id +
        '.html"></head><body><a class="skip" href="' +
        id +
        '.html#main">' +
        L('Ir ao conteúdo', 'Skip to content') +
        '</a><header>' +
        logo +
        a('index.html', L('Documentação', 'Documentation')) +
        '<nav>' +
        a((studio ? '/conhecer' : '/') + '#instalacao', L('Baixar o app', 'Download the app')) +
        '<a lang="' +
        other +
        '" hreflang="' +
        other +
        '" href="../' +
        other +
        '/' +
        id +
        '.html">' +
        L('English', 'Português') +
        '</a></nav></header><div class="shell"><aside><label for="q">' +
        L('Buscar no manual', 'Search the manual') +
        '</label><input type="search" id="q" placeholder="' +
        L('Ex. agendar um vídeo', 'e.g. schedule a video') +
        '"><div id="matches" aria-live="polite"></div><details class="toc" open><summary>' +
        L('Índice', 'Contents') +
        '</summary><nav>' +
        nav +
        '</nav></details></aside><main id="main">' +
        body +
        '</main></div><script type="module" src="../manual.js"></script></body></html>'
      )
    }
    const index =
      '<h1>' +
      L('Documentação do OpenSocial', 'OpenSocial documentation') +
      '</h1><p class="intro">' +
      L(
        'Instale o aplicativo e o CLI, conecte sua IA e agende vídeos prontos. Consulte os fluxos de cada rede, as skills de TikTok e as métricas disponíveis.',
        'Install the desktop app and CLI, connect your assistant and schedule ready-to-post videos. Explore network-specific workflows, bundled TikTok skills and available metrics.',
      ) +
      '</p><div class="cards">' +
      ['start', 'agents', 'campaign']
        .map((id) => {
          const d = docs.get(id)
          return (
            '<a href="' +
            id +
            '.html"><img alt="" src="../media/' +
            (id === 'start' ? 'login' : id) +
            '.webp"><strong>' +
            escape(d.title) +
            '</strong><span>' +
            escape(d.summary) +
            '</span></a>'
          )
        })
        .join('') +
      '</div>' +
      sections
        .map(
          (g, i) =>
            '<section><h2>' +
            escape(g[n]) +
            '</h2><div class="links">' +
            g[2].map((k) => a(k + '.html', docs.get(k).title)).join('') +
            '</div></section>',
        )
        .join('')
    await writeFile(
      join(folder, 'index.html'),
      layout('index', L('Documentação', 'Documentation'), index),
    )
    for (const d of docs.values()) {
      const steps = journeys[d.id]
      let tour = ''
      if (steps) {
        for (const [key, i] of [
          ['pt-BR', 1],
          ['en', 2],
        ]) {
          const cues = steps
            .map((s, j) => clock(5 * j) + ' --> ' + clock(5 * (j + 1)) + '\n' + s[i])
            .join('\n\n')
          await writeFile(
            join(root, 'media', d.id + '.' + key + '.vtt'),
            'WEBVTT\n\n' + cues + '\n',
          )
        }
        const slides = steps
          .map(
            ([frame, pt, en], i) =>
              '<figure data-slide ' +
              (i ? 'hidden' : '') +
              '><img width="1280" height="800" alt="' +
              escape(L(pt, en)) +
              '" src="../media/' +
              frame +
              '.webp"><figcaption>' +
              escape(L(pt, en)) +
              '</figcaption></figure>',
          )
          .join('')
        tour =
          '<section class="tour"><h2>' +
          L('Demonstração guiada', 'Guided walkthrough') +
          '</h2><div class="steps">' +
          steps
            .map(
              (_, i) =>
                '<button type="button" aria-pressed="' +
                (i === 0) +
                '" data-step="' +
                i +
                '">' +
                L('Passo ', 'Step ') +
                (i + 1) +
                '</button>',
            )
            .join('') +
          '</div><div aria-live="polite">' +
          slides +
          '</div><h2>' +
          L('Vídeo demonstrativo', 'Video walkthrough') +
          '</h2><video controls playsinline preload="none" poster="../media/' +
          steps[0][0] +
          '.webp" src="../media/' +
          d.id +
          '.mp4">' +
          languages
            .map(
              (l) =>
                '<track kind="captions" srclang="' +
                l +
                '" label="' +
                (l === 'en' ? 'English' : 'Português') +
                '" ' +
                (lang === l ? 'default ' : '') +
                'src="../media/' +
                d.id +
                '.' +
                l +
                '.vtt">',
            )
            .join('') +
          '</video><details><summary>' +
          L('Transcrição', 'Transcript') +
          '</summary><ol>' +
          steps
            .map(
              (s, i) =>
                '<li><time>' + clock(i * 5).slice(3, 8) + '</time> ' + escape(s[n + 1]) + '</li>',
            )
            .join('') +
          '</ol></details></section>'
      }
      const link = a(d.id + '.md', 'Markdown')
      await writeFile(
        join(folder, d.id + '.html'),
        layout(
          d.id,
          d.title,
          '<div class="crumb">' +
            a('index.html', L('Manual do estúdio', 'Studio manual')) +
            link +
            '</div>' +
            render(d.md) +
            tour,
        ),
      )
    }
  }
  await writeFile(
    join(root, 'index.html'),
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/docs/pt-BR/index.html"><title>OpenSocial</title><a href="/docs/pt-BR/index.html">Português</a> · <a href="/docs/en/index.html">English</a></html>',
  )
  await writeFile(
    join(publicRoot, 'llms.txt'),
    '# OpenSocial\n\n- [Comece aqui como agente](/docs/pt-BR/agents.md)\n- [Start here as an agent](/docs/en/agents.md)\n\n' +
      listings.join('\n') +
      '\n',
  )
}
