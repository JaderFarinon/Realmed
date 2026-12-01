const test = require('node:test')
const assert = require('node:assert/strict')
const { ORDER_STATUSES, canAdvanceShipping, date, text } = require('../services/purchaseOrderCollaboration')

test('supplier shipping progresses without reopening an earlier state', () => {
  assert.equal(canAdvanceShipping(ORDER_STATUSES.APPROVED, ORDER_STATUSES.PREPARING), true)
  assert.equal(canAdvanceShipping(ORDER_STATUSES.APPROVED, ORDER_STATUSES.DELIVERED), true)
  assert.equal(canAdvanceShipping(ORDER_STATUSES.SHIPPED, ORDER_STATUSES.DELIVERED), true)
  assert.equal(canAdvanceShipping(ORDER_STATUSES.SHIPPED, ORDER_STATUSES.PREPARING), false)
  assert.equal(canAdvanceShipping(ORDER_STATUSES.SENT, ORDER_STATUSES.SHIPPED), false)
})

test('supplier dates and business notes are normalized and bounded', () => {
  assert.equal(date('2026-12-15', 'Previsão', true), '2026-12-15')
  assert.equal(date('', 'Previsão', false), null)
  assert.throws(() => date('15/12/2026', 'Previsão', true), /inválida/)
  assert.throws(() => date('2026-02-30', 'Previsão', true), /inválida/)
  assert.equal(text('  Separação iniciada  ', 'Observações', 100), 'Separação iniciada')
  assert.throws(() => text('', 'Orientação ao fornecedor', 100, true), /Informe/)
  assert.throws(() => text('x'.repeat(101), 'Observações', 100), /até 100/)
})
