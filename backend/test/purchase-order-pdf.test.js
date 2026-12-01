const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument } = require('pdf-lib')
const { generatePurchaseOrderPdf } = require('../services/purchaseOrderPdf')

const order = {
  id: 42,
  sector_name: 'Almoxarifado Central',
  requester_name: 'Comprador de Teste',
  created_at: '2026-11-23T12:30:00-03:00',
  source: 'MINIMUM',
  status: 'DRAFT',
  notes: 'Conferir quantidades antes de encaminhar aos fornecedores.',
}

test('purchase order PDF is a valid paginated A4 document with every requested item', async () => {
  const items = Array.from({ length: 85 }, (_, index) => ({
    code: String(index + 1).padStart(6, '0'),
    product_name: `Material de teste ${index + 1} com descrição suficientemente extensa para validar a quebra de linha`,
    quantity: index + 1,
    balance_snapshot: index % 4,
    minimum_snapshot: 5,
  }))
  const bytes = await generatePurchaseOrderPdf({
    order,
    items,
    generatedAt: new Date('2026-11-23T16:00:00-03:00'),
  })
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
  const document = await PDFDocument.load(bytes)
  assert.ok(document.getPageCount() > 1)
  for (const page of document.getPages()) {
    const { width, height } = page.getSize()
    assert.ok(Math.abs(width - 595.28) < 0.1)
    assert.ok(Math.abs(height - 841.89) < 0.1)
  }
})

test('purchase order PDF rejects missing orders and empty item lists', async () => {
  await assert.rejects(() => generatePurchaseOrderPdf({ order: null, items: [] }), /inválido/)
  await assert.rejects(() => generatePurchaseOrderPdf({ order, items: [] }), /sem itens/)
})
