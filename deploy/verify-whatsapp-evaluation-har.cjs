// Offline contract verification. Never print headers, patient fields or response bodies.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { priceFrom, assertReceipt, reconciliation } = require('../backend/services/whatsappEvaluationStenci')
const { digits, timestamp } = require('../backend/services/evaluationBooking')
const filename = process.argv[2] || path.join('C:/Users/jader/Desktop/Testes Stenci Realmed 2026-11-26', 'teste bloqueio de agenda ao mesmo tempo.har')
const bytes = fs.readFileSync(filename)
const entries = JSON.parse(bytes.toString('utf8')).log.entries
const parsed = entries.map((entry, index) => {
  const url = new URL(entry.request.url)
  const decode = content => {
    if (!content?.text) return null
    return JSON.parse(content.encoding === 'base64' ? Buffer.from(content.text, 'base64').toString('utf8') : content.text)
  }
  let request, response
  try { request = decode(entry.request.postData); response = decode(entry.response.content) } catch {}
  return { index, url, method: entry.request.method, status: entry.response.status, request, response }
}).filter(e => /(^|\.)stenci\.pro$/.test(e.url.hostname))
const writes = parsed.filter(e => e.method === 'POST' && e.url.pathname === '/v1/appointments' && e.status === 200 && e.request?.patient && e.request.expenses?.some(x => x.expense?.type === 'evaluation'))
assert.ok(writes.length, 'No successful evaluation appointment capture')
const results = []
for (const entry of writes) {
  const body = entry.request, receipt = entry.response
  const prices = parsed.filter(e => e.index < entry.index && e.status === 200 && e.url.pathname === `/v1/professionals/${body.professional.id}/expense-prices` && e.url.searchParams.get('insuranceId') === body.insurance.id && e.url.searchParams.get('planId') === body.insurance.planId && e.url.searchParams.get('scheduleId') === body.scheduleId && e.url.searchParams.get('date') === body.startDate.slice(0, 10)).at(-1)
  assert.ok(prices?.response?.items, 'No matching captured pricing response')
  const price = priceFrom(prices.response.items, body.expenses.find(x => x.expense?.type === 'evaluation').expense.id, { insuranceId: body.insurance.id, planId: body.insurance.planId })
  const context = { cpf: digits(body.patient.identity.value), patient: body.patient.canSave ? null : { externalId: body.patient.id } }
  const target = { scheduleId: body.scheduleId, startDate: body.startDate, endDate: body.endDate }
  assertReceipt(receipt, target, context, { birthDate: body.patient.birthDate.slice(0, 10) }, price)
  assert.equal(body.slot, false)
  assert.equal(body.reserves, 1)
  assert.equal(receipt.isSlot, false)
  assert.equal(receipt.reserves, 1)
  if (body.patient.canSave) {
    assert.equal(body.patient.id, null)
    assert.ok(receipt.patient.id)
  }
  const postCalendar = parsed.find(e => e.index > entry.index && e.method === 'GET' && e.status === 200 && e.url.pathname === '/v1/calendar' && e.url.searchParams.get('scheduleId') === body.scheduleId && e.url.searchParams.get('date') === body.startDate.slice(0, 10) && e.response?.items?.some(x => x.id === receipt.id))
  assert.ok(postCalendar, 'No subsequent calendar with the created appointment')
  const overlaps = postCalendar.response.items.filter(x => x.id && timestamp(x.startDate) < timestamp(target.endDate) && timestamp(x.endDate) > timestamp(target.startDate))
  assert.equal(reconciliation(postCalendar.response.items, target, receipt.id), overlaps.length === 1)
  if (overlaps.length > 1) assert.equal(reconciliation(postCalendar.response.items, target, receipt.id), false, 'Collision must not reconcile as success')
  results.push({ creationEntry: entry.index, pricingEntry: prices.index, calendarEntry: postCalendar.index, durationMinutes: (timestamp(body.endDate) - timestamp(body.startDate)) / 60000, newPatient: body.patient.canSave === true, receiptContract: 'valid', overlappingAppointments: overlaps.length, reconciliation: overlaps.length === 1 ? 'valid' : 'collision correctly rejected' })
}
console.log(JSON.stringify({ file: path.basename(filename), sha256: crypto.createHash('sha256').update(bytes).digest('hex'), entries: entries.length, mode: 'offline / no external calls or writes', results }, null, 2))
