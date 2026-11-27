// Each view is a regular section and fragment link until tab navigation is available.
const nav = document.querySelector('.view-nav')
const tabs = [...nav.querySelectorAll('a')]
const panels = tabs.map((tab) => document.getElementById(tab.hash.slice(1)))
nav.setAttribute('role', 'tablist')
tabs.forEach((tab, i) => {
  tab.id = 'tab-' + panels[i].id
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', panels[i].id)
  panels[i].setAttribute('role', 'tabpanel')
  panels[i].setAttribute('aria-labelledby', tab.id)
})
function select(i) {
  tabs.forEach((tab, j) => {
    tab.setAttribute('aria-selected', String(j === i))
    tab.tabIndex = j === i ? 0 : -1
    panels[j].hidden = j !== i
  })
}
function fromLocation() {
  const i = tabs.findIndex((tab) => tab.hash === location.hash)
  if (i >= 0) select(i)
}
select(0)
fromLocation()
window.addEventListener('hashchange', fromLocation)
tabs.forEach((tab, i) => {
  tab.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    select(i)
    history.replaceState(null, '', tab.hash)
  })
  tab.addEventListener('keydown', (event) => {
    const next = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    tabs[next].focus()
    tabs[next].click()
  })
})
