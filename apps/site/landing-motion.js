const root = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const Motion = window.Motion
if (reduced || !Motion) root.classList.remove('motion-pending')
else start(Motion)

function start({ animate, inView, stagger, press }) {
  const ease = [0.22, 1, 0.36, 1]
  const groups = [...document.querySelectorAll('[data-reveal]')]
  const items = (el) => (el.dataset.reveal === 'stagger' ? [...el.children] : [el])
  const slot = document.querySelector('.post-example .slot')

  // Depois do fallback do CSS (3 s), o conteúdo já apareceu: não o esconde de novo.
  const reveal = performance.now() < 2500
  if (reveal) {
    for (const el of groups.flatMap(items)) el.style.opacity = '0'
    slot.style.opacity = '0'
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
        if (group.matches('.post-example'))
          animate(
            slot,
            { opacity: [0, 1], scale: [0.8, 1] },
            { type: 'spring', stiffness: 400, damping: 18, delay: 0.6 },
          )
      },
      { amount: 0.15 },
    )

    // views.js troca a tela visível; a nova tela entra com um deslize curto.
    document.querySelector('.view-nav').addEventListener('click', () => {
      const view = document.querySelector('.product-view:not([hidden])')
      if (view.style.opacity !== '0')
        animate(view, { opacity: [0, 1], y: [12, 0] }, { duration: 0.45, ease })
    })
  }

  press('.cta, .nav-action, .file-link', (el) => {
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
    // O endereço muda no clique, como na navegação nativa.
    if (location.hash !== url.hash) history.pushState(null, '', url.hash)
    cancel()
    scrolling = animate(scrollY, top, {
      duration: Math.min(1.2, 0.5 + distance / 4000),
      ease,
      onUpdate: (y) => scrollTo(0, y),
      // O teclado continua a partir da seção de destino.
      onComplete: () => {
        if (target.tabIndex < 0) target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
      },
    })
  })
}
