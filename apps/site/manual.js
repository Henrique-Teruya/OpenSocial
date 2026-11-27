const q = document.querySelector('#q'),
  matches = document.querySelector('#matches'),
  toc = document.querySelector('.toc')
const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
let loaded
q.addEventListener('input', async () => {
  let entries
  try {
    loaded ??= fetch('search.json').then((r) => r.json())
    entries = await loaded
  } catch {
    loaded = null
    return
  }
  const words = normalize(q.value.trim()).split(/\s+/).filter(Boolean)
  toc.hidden = Boolean(words.length)
  matches.replaceChildren()
  if (!words.length) return
  const results = entries
    .map((d) => ({
      d,
      score: words.reduce(
        (v, w) =>
          v +
          (normalize(d.title + ' ' + d.id).includes(w) ? 10 : 0) +
          (normalize(d.summary).includes(w) ? 4 : 0) +
          (normalize(d.terms).includes(w) ? 1 : 0),
        0,
      ),
    }))
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
  if (!results.length)
    matches.textContent =
      document.documentElement.lang === 'en' ? 'No matching articles.' : 'Nenhum artigo encontrado.'
  for (const { d } of results) {
    const a = document.createElement('a')
    a.href = d.id + '.html'
    a.textContent = d.title
    matches.append(a)
  }
})
for (const b of document.querySelectorAll('[data-step]'))
  b.addEventListener('click', () => {
    document
      .querySelectorAll('[data-step]')
      .forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    document
      .querySelectorAll('[data-slide]')
      .forEach((x, i) => (x.hidden = i !== Number(b.dataset.step)))
  })
if (matchMedia('(max-width:800px)').matches) toc.open = false
