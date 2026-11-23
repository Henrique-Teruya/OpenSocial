const picker = document.querySelector('.provider-picker')
const model = document.getElementById('model-choice')
const count = document.getElementById('model-count')
function updateModels() {
  const selected = [...picker.querySelectorAll('input:checked')]
  const previous = model.value
  const options = selected.map((input) => new Option(input.dataset.model, input.value))
  model.replaceChildren(...(options.length ? options : [new Option('Selecione um provedor', '')]))
  model.disabled = !options.length
  if (selected.some((input) => input.value === previous)) model.value = previous
  count.textContent =
    selected.length === 1 ? '1 provedor selecionado' : selected.length + ' provedores selecionados'
}
picker.addEventListener('change', updateModels)
updateModels()

const metric = document.getElementById('metric-choice')
const reports = document.querySelectorAll('[data-series]')
function updateReport() {
  for (const report of reports) report.hidden = report.dataset.series !== metric.value
}
metric.addEventListener('change', updateReport)
updateReport()
