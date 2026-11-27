const invoke = window.__TAURI__.core.invoke
const form = document.querySelector('form'),
  address = document.querySelector('#url')
const status = document.querySelector('#status'),
  auto = document.querySelector('#auto')
const open = document.querySelector('#open')
function sync() {
  address.hidden = form.elements.mode.value === 'local'
  address.required = !address.hidden
}
form.addEventListener('change', sync)
async function refresh() {
  try {
    const info = await invoke('profile_info')
    form.elements.mode.value = info.local ? 'local' : 'remote'
    address.value = info.local ? '' : info.origin
    auto.checked = info.autostart
    status.textContent = info.running ? 'Serviço em execução.' : 'Serviço parado.'
    sync()
  } catch (e) {
    status.textContent = String(e)
  }
}
auto.onchange = async () => {
  try {
    await invoke('set_autostart', { enabled: auto.checked })
  } catch (e) {
    auto.checked = !auto.checked
    status.textContent = String(e)
  }
}
form.onsubmit = async (event) => {
  event.preventDefault()
  open.disabled = true
  status.textContent = 'Abrindo a instalação…'
  try {
    await invoke('open_profile', { remote: address.hidden ? null : address.value.trim() })
    status.textContent = 'Serviço em execução.'
  } catch (e) {
    status.textContent = String(e)
  } finally {
    open.disabled = false
  }
}
refresh()
window.addEventListener('focus', refresh)
