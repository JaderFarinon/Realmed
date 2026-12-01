const assert = require('node:assert/strict'),
  {
    chromium,
  } = require('C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),
  { prepare } = require('./verify-screen-pattern.cjs')
;(async () => {
  const baseUrl = (process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186').replace(/\/$/, '')
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.REALMED_BROWSER_EXECUTABLE
      ? { executablePath: process.env.REALMED_BROWSER_EXECUTABLE }
      : {}),
  })
  try {
    const p = await browser.newPage()
    await prepare(p)
    let balance = 5,
      withdrawals = [],
      orders = [],
      withdrawalAttempts = 0,
      firstKey,
      edits = 0,
      pdfRequests = 0
    const pdfDocument = await require('../../backend/node_modules/pdf-lib').PDFDocument.create()
    pdfDocument.addPage().drawText('Pedido de compra de teste')
    const pdfBytes = Buffer.from(await pdfDocument.save())
    const products = [
      { id: 1, code: '000001', name: 'Produto Um', balance: 5, minimum_quantity: 5 },
      { id: 2, code: '000002', name: 'Produto Dois', balance: 0, minimum_quantity: 2 },
      { id: 3, code: '000003', name: 'Produto Três', balance: 12, minimum_quantity: 1 },
    ]
    await p.route('**/api/inventory/consumptions-options**', (r) =>
      r.fulfill({ json: { sector_id: 1, sectors: [{ id: 1, name: 'Geral' }], products } }),
    )
    await p.route('**/api/inventory/purchase-orders-options**', (r) =>
      r.fulfill({ json: { sector_id: 1, sectors: [{ id: 1, name: 'Geral' }], products } }),
    )
    await p.route('**/api/inventory/consumptions', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: withdrawals })
      const body = r.request().postDataJSON()
      withdrawalAttempts++
      assert.equal(body.items.length, 1)
      if (withdrawalAttempts === 1) {
        firstKey = body.request_key
        return r.fulfill({ status: 409, json: { error: 'Saldo insuficiente para esta retirada.' } })
      }
      assert.equal(body.request_key, firstKey)
      assert.equal(body.items[0].quantity, 2)
      balance -= 2
      const row = {
        id: 1,
        sector_id: 1,
        created_at: '2026-10-19T12:00:00',
        sector_name: 'Geral',
        requester_name: 'Usuário logado',
        items: [{ id: 1, product_id: 1, code: '000001', product_name: 'Produto Um', quantity: 2 }],
      }
      withdrawals = [row]
      return r.fulfill({ status: 201, json: row })
    })
    await p.route('**/api/inventory/consumptions/1', (r) => r.fulfill({ json: withdrawals[0] }))
    await p.route('**/api/inventory/purchase-orders', (r) => {
      assert.equal(r.request().method(), 'GET')
      return r.fulfill({ json: orders })
    })
    await p.route('**/api/inventory/purchase-orders/automatic', (r) => {
      const body = r.request().postDataJSON()
      assert.equal(body.sector_id, 1)
      assert.ok(body.request_key)
      orders = [
        {
          id: 2,
          sector_id: 1,
          created_at: '2026-10-19T12:00:00',
          sector_name: 'Geral',
          requester_name: 'Comprador',
          source: 'MINIMUM',
          status: 'DRAFT',
          revision: 0,
          notes: '',
          items: [
            {
              id: 1,
              product_id: 1,
              code: '000001',
              product_name: 'Produto Um',
              quantity: 2,
              balance_snapshot: 3,
              minimum_snapshot: 5,
            },
            {
              id: 2,
              product_id: 2,
              code: '000002',
              product_name: 'Produto Dois',
              quantity: 2,
              balance_snapshot: 0,
              minimum_snapshot: 2,
            },
          ],
        },
      ]
      return r.fulfill({ status: 201, json: orders[0] })
    })
    await p.route('**/api/inventory/purchase-orders/2', (r) => {
      if (r.request().method() === 'PUT') {
        const body = r.request().postDataJSON()
        assert.equal(body.revision, 0)
        assert.deepEqual(body.items, [
          { product_id: 1, quantity: 7 },
          { product_id: 3, quantity: 4 },
        ])
        assert.equal(body.notes, 'Revisado por compras')
        edits++
        orders[0] = {
          ...orders[0],
          ...body,
          revision: 1,
          items: body.items.map((i) => ({
            ...i,
            id: i.product_id,
            product_name: products.find((p) => p.id === i.product_id).name,
            code: '00000' + i.product_id,
          })),
        }
      }
      return r.fulfill({ json: orders[0] })
    })
    await p.route('**/api/inventory/purchase-orders/2/pdf', (r) => {
      pdfRequests++
      return r.fulfill({ contentType: 'application/pdf', body: pdfBytes })
    })
    await p.goto(`${baseUrl}/estoque/requisicoes`)
    await p.getByRole('button', { name: 'Nova requisição para consumo', exact: true }).click()
    let d = p.getByRole('dialog', { name: 'Nova requisição para consumo', exact: true })
    await d.getByPlaceholder('Digite o nome ou código do material').fill('Produto Um')
    await d.getByRole('option').filter({ hasText: 'Produto Um' }).click()
    await d.getByLabel('Quantidade', { exact: true }).fill('3')
    await d.getByRole('button', { name: 'Adicionar à lista', exact: true }).click()
    await d
      .getByRole('button', { name: 'Registrar retirada e baixar estoque', exact: true })
      .click()
    await p.getByRole('alert').filter({ hasText: 'Saldo insuficiente' }).waitFor()
    assert.equal(await d.locator('tbody tr[aria-selected]').count(), 1)
    await d.getByLabel('Quantidade de Produto Um', { exact: true }).fill('2')
    await d
      .getByRole('button', { name: 'Registrar retirada e baixar estoque', exact: true })
      .click()
    await p.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(balance, 3)
    assert.equal(withdrawals.length, 1)
    await p.locator('tbody tr[aria-selected]').first().click()
    await p.getByRole('button', { name: 'Abrir selecionado', exact: true }).click()
    await p.getByRole('dialog').getByText('Produto Um', { exact: true }).waitFor()
    assert.equal(
      await p
        .getByRole('dialog')
        .getByRole('button', { name: 'Registrar retirada e baixar estoque', exact: true })
        .count(),
      0,
    )
    await p.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await p.goto(`${baseUrl}/estoque/pedidos`)
    await p.getByRole('button', { name: 'Novo pedido de compra', exact: true }).click()
    const purchaseMenu = p.getByRole('menu', { name: 'Novo pedido de compra', exact: true })
    await purchaseMenu.waitFor()
    assert.equal(await p.getByRole('dialog', { name: 'Novo pedido de compra', exact: true }).count(), 0)
    assert.equal(await purchaseMenu.getByRole('menuitem', { name: 'Montar manualmente' }).count(), 1)
    await p.screenshot({ path: '.deployment/stock-purchase-menu.png' })
    await purchaseMenu.getByRole('menuitem', { name: 'Gerar automaticamente' }).click()
    d = p.getByRole('dialog', { name: 'Gerar pedido pelo estoque mínimo', exact: true })
    await d.getByText('2 produto(s) com saldo igual ou menor que o mínimo', { exact: false }).waitFor()
    await d.getByText('Produto Um', { exact: true }).waitFor()
    await d.getByText('Produto Dois', { exact: true }).waitFor()
    assert.equal(await d.getByText('Produto Três', { exact: true }).count(), 0)
    await d.getByRole('button', { name: 'Gerar rascunho para revisão', exact: true }).click()
    d = p.getByRole('dialog', { name: 'Pedido de compra #2', exact: true })
    await d.getByLabel('Quantidade de Produto Um', { exact: true }).waitFor()
    await d.getByLabel('Quantidade de Produto Um', { exact: true }).fill('7')
    await p.waitForTimeout(350)
    await d
      .locator('tbody tr[aria-selected]')
      .filter({ hasText: 'Produto Dois' })
      .locator('td')
      .nth(1)
      .click()
    await d.getByRole('button', { name: 'Remover item selecionado', exact: true }).click()
    await d.getByPlaceholder('Digite o nome ou código do material').fill('000003')
    await d.getByRole('option').filter({ hasText: 'Produto Três' }).click()
    await d.getByLabel('Quantidade', { exact: true }).fill('4')
    await d.getByRole('button', { name: 'Adicionar à lista', exact: true }).click()
    await d.getByLabel('Observações', { exact: true }).fill('Revisado por compras')
    for (const width of [1366, 390]) {
      await p.setViewportSize({ width, height: 900 })
      await p.waitForTimeout(250)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
      await p.screenshot({ path: '.deployment/stock-purchase-review-' + width + '.png' })
    }
    await d.getByRole('button', { name: 'Salvar pedido de compra', exact: true }).click()
    await p.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(edits, 1)
    assert.equal(balance, 3)
    await p.locator('tbody tr').filter({ hasText: 'Estoque mínimo' }).first().click()
    const popupPromise = p.waitForEvent('popup')
    await p.getByRole('button', { name: 'Imprimir / salvar PDF', exact: true }).click()
    const popup = await popupPromise
    await p.waitForTimeout(300)
    assert.equal(pdfRequests, 1)
    await popup.close()
    console.log(
      'PASS UI consumption with insufficient stock retry, compact purchase menu, automatic recommendation/preview, manual exception, editable draft, PDF print/save and responsive modal.',
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
