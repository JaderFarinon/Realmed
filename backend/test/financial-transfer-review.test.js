const test = require('node:test')
const assert = require('node:assert/strict')
const { reviewTransfers } = require('../services/financialTransferReview')

function v1(id, patient, value, { time = '2026-11-10T09:00:00', code = '001', insurance = 'Plano A', occurrences = 1 } = {}) {
  return { id, professional_id: 1, snapshot: JSON.stringify({ patient, insurance, startAt: time,
    legacy: { occurrences, raw: { 'Código': code, 'Valor convênio R$': value } } }) }
}

test('one outlier is identified against a common price without flagging regular patients', () => {
  const rows = [v1(1, 'A', 100), v1(2, 'B', 100), v1(3, 'C', 125),
    v1(4, 'D', 500, { insurance: 'Plano B' }), v1(5, 'E', 600, { code: '002' })]
  const alerts = reviewTransfers(rows, 'V1', 20)
  assert.deepEqual([...alerts.keys()], [3])
  assert.match(alerts.get(3)[0].message, /25% acima/)
  assert.equal(reviewTransfers(rows, 'V1', 25).size, 0)
  assert.equal(reviewTransfers(rows.slice(0, 2), 'V1', 0).size, 0)
})

test('uses the average of the other patients when there is no prevailing price', () => {
  const rows = [v1(1, 'A', 90), v1(2, 'B', 110), v1(3, 'C', 160)]
  const alerts = reviewTransfers(rows, 'V1', 50)
  assert.deepEqual([...alerts.keys()], [3])
  assert.match(alerts.get(3)[0].message, /60% acima/)
})

test('duplicates match date and time, code, price and name and include copies removed upstream', () => {
  const rows = [v1(1, 'Pessoa A', 100, { occurrences: 2 }), v1(2, ' pessoa a ', '100,00'),
    v1(3, 'Pessoa A', 100, { time: '2026-11-10T10:00:00' }), v1(4, 'Pessoa A', 101),
    v1(5, 'Pessoa B', 100), v1(6, 'Pessoa A', 100, { code: '002' })]
  const alerts = reviewTransfers(rows, 'V1', 100)
  assert.deepEqual([...alerts.keys()], [1, 2])
  assert.match(alerts.get(1)[0].message, /3 ocorrências/)
})

test('V2 counts an executor and a referrer as one source procedure', () => {
  const source = { patient: 'Pessoa A', insuranceId: 'plano-a', startAt: '2026-11-10T09:00:00',
    procedures: [{ code: '001', unitCents: 10000, quantity: 1 }] }
  const row = (id, appointment_id) => ({ id, appointment_id, snapshot: JSON.stringify(source) })
  assert.equal(reviewTransfers([row(1, 'a'), row(2, 'a')], 'V2', 20).size, 0)
  const alerts = reviewTransfers([row(1, 'a'), row(2, 'a'), row(3, 'b')], 'V2', 20)
  assert.deepEqual([...alerts.keys()], [1, 2, 3])
  assert.match(alerts.get(3)[0].message, /2 ocorrências/)
})
