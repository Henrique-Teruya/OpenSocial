const root = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const Motion = window.Motion
if (reduced || !Motion) root.classList.remove('motion-pending')
else start(Motion)

function start({ animate, inView, stagger, press }) {
  const ease = [0.22, 1, 0.36, 1]
  const groups = [...document.querySelectorAll('[data-reveal]')]
  const items = (el) => (el.dataset.reveal === 'stagger' ? [...el.children] : [el])
  const tracks = [...document.querySelectorAll('.film-tracks span')]
  const bars = (scope) => [...scope.querySelectorAll('.column i')]

  // Depois do fallback do CSS (3 s), o conteúdo já apareceu: não o esconde de novo.
  const reveal = performance.now() < 2500
  if (reveal) {
    for (const el of groups.flatMap(items)) el.style.opacity = '0'
    for (const el of tracks) el.style.transform = 'scaleX(0)'
    for (const el of bars(document)) el.style.transform = 'scaleY(0)'
  }
  root.classList.remove('motion-pending')

  if (reveal) {
    inView(
      groups,
      (group) => {
        animate(
          items(group),
          { opacity: [0, 1], y: [28, 0] },
          {
            duration: 0.8,
            ease,
            // Grupos dentro de outro bloco entram logo depois dele.
            delay: stagger(0.09, {
              startDelay: group.parentElement.closest('[data-reveal]') ? 0.2 : 0,
            }),
          },
        )
        if (group.matches('.film-console'))
          animate(
            tracks,
            { scaleX: [0, 1] },
            { duration: 0.7, ease, delay: stagger(0.14, { startDelay: 0.45 }) },
          )
      },
      { amount: 0.15 },
    )

    const metric = document.getElementById('metric-choice')
    const grow = () => {
      const report = document.querySelector('[data-series]:not([hidden])')
      animate(
        bars(report),
        { scaleY: [0, 1] },
        { duration: 0.7, ease, delay: stagger(0.08, { startDelay: 0.25 }) },
      )
      animate(
        report.querySelectorAll('.column b'),
        { opacity: [0, 1], y: [6, 0] },
        { duration: 0.4, delay: stagger(0.08, { startDelay: 0.45 }) },
      )
    }
    inView('.analytics-demo', grow, { amount: 0.4 })
    metric.addEventListener('change', grow)
  }

  press('.cta, .nav-action, .demo-link', (el) => {
    animate(el, { scale: 0.96 }, { type: 'spring', stiffness: 600, damping: 30 })
    return () => animate(el, { scale: 1 }, { type: 'spring', stiffness: 500, damping: 22 })
  })

  // Rolagem suave para âncoras da própria página, como os links do cabeçalho.
  let scrolling
  const cancel = () => scrolling?.stop()
  for (const type of ['wheel', 'touchstart', 'keydown'])
    addEventListener(type, cancel, { passive: true })
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href*="#"]')
    if (
      !link ||
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const url = new URL(link.href)
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash) return
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)))
    if (!target) return
    event.preventDefault()
    const offset = parseFloat(getComputedStyle(target).scrollMarginTop) || 0
    const limit = root.scrollHeight - innerHeight
    const top = Math.min(limit, Math.max(0, target.getBoundingClientRect().top + scrollY - offset))
    const distance = Math.abs(top - scrollY)
    cancel()
    scrolling = animate(scrollY, top, {
      duration: Math.min(1.2, 0.5 + distance / 4000),
      ease,
      onUpdate: (y) => scrollTo(0, y),
      // Atualiza o endereço no fim para manter :target, o histórico e o foco do teclado.
      onComplete: () => {
        if (location.hash !== url.hash) location.hash = url.hash
      },
    })
  })
}
