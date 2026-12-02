const { fromDemonstrative } = require('./financialTransferCalculation')
const { dateText } = require('./billingAgendaCollection')
const { parseJson } = require('./whatsappAutomation')

const nameKey = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : ''
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const percentage = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

function reviewTransfers(rows, version, tolerance) {
  const observations = new Map()
  for (const row of rows) {
    const source = parseJson(row.snapshot)
    const name = nameKey(source?.patient)
    if (!name) continue
    const raw = source.legacy?.raw
    const procedures = version === 'V1' ? [{
      code: raw?.['Código'], unitCents: fromDemonstrative(raw?.['Valor convênio R$']), quantity: 1,
    }] : (source.procedures || [])
    for (const [index, procedure] of procedures.entries()) {
      const code = String(procedure.code ?? '').trim()
      const price = procedure.unitCents
      if (!code || !Number.isSafeInteger(price)) continue
      // V2 can show a single source procedure for an executor and a referrer.
      const id = version === 'V1' ? row.id : JSON.stringify([row.appointment_id, index])
      if (observations.has(id)) {
        observations.get(id).rows.push(row.id)
        continue
      }
      const insurance = source.insuranceId || nameKey(source.insurance)
      const time = source.startAt || dateText(row.attendance_date)
      const quantity = procedure.quantity
      const duplicateKey = time && Number.isSafeInteger(quantity) && quantity > 0
        ? JSON.stringify([version === 'V1' ? row.professional_id : null, time, name, code, price * quantity]) : null
      const recorded = source.legacy?.occurrences
      observations.set(id, { rows: [row.id], code, name, price, duplicateKey,
        group: insurance ? JSON.stringify([insurance, code]) : null,
        occurrences: Number.isSafeInteger(recorded) && recorded > 1 ? recorded : 1 })
    }
  }

  const duplicates = new Map(), peers = new Map(), sampled = new Set()
  for (const item of observations.values()) {
    const { duplicateKey, group, name, price } = item
    if (duplicateKey) duplicates.set(duplicateKey, (duplicates.get(duplicateKey) || 0) + item.occurrences)
    if (!group) continue
    const sample = duplicateKey && JSON.stringify([group, duplicateKey, price])
    if (sample && sampled.has(sample)) continue
    if (sample) sampled.add(sample)
    if (!peers.has(group)) peers.set(group, new Map())
    const patients = peers.get(group)
    const entry = patients.get(name) || { sum: 0, count: 0 }
    entry.sum += price
    entry.count++
    patients.set(name, entry)
  }

  const references = new Map()
  for (const [group, patients] of peers) {
    if (patients.size < 3) continue
    let sum = 0, consensus = null
    const prices = new Map(), averages = new Map()
    for (const [name, entry] of patients) {
      const mean = entry.sum / entry.count
      averages.set(name, mean)
      sum += mean
      const count = (prices.get(mean) || 0) + 1
      prices.set(mean, count)
      if (count > patients.size / 2) consensus = mean
    }
    references.set(group, { sum, averages, consensus })
  }

  const alerts = new Map()
  function add(item, kind, message) {
    for (const id of item.rows) {
      if (!alerts.has(id)) alerts.set(id, [])
      const entries = alerts.get(id)
      if (!entries.some(entry => entry.message === message)) entries.push({ kind, message })
    }
  }
  for (const item of observations.values()) {
    const count = duplicates.get(item.duplicateKey) || item.occurrences
    if (count > 1) add(item, 'DUPLICATE', `Paciente repetido no código ${item.code}. ${count} ocorrências com a mesma data, nome e valor.`)
    const reference = references.get(item.group)
    if (!reference) continue
    const otherPatients = reference.averages.size - 1
    const usual = reference.consensus ?? (reference.sum - reference.averages.get(item.name)) / otherPatients
    if (usual <= 0) continue
    const deviation = Math.abs(item.price - usual) / usual * 100
    if (deviation <= tolerance) continue
    const direction = item.price > usual ? 'acima' : 'abaixo'
    add(item, 'PRICE', `Valor fora do padrão no código ${item.code}. ${currency.format(item.price / 100)} está ${percentage.format(deviation)}% ${direction} da referência de ${currency.format(usual / 100)}. Tolerância de ${tolerance}%.`)
  }
  return alerts
}

module.exports = { reviewTransfers }
