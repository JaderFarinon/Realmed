const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT || 'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { prepare } = require('./verify-screen-pattern.cjs')
const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5198'

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.REALMED_BROWSER_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' })
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    const errors = [], writes = []
    page.on('pageerror', error => errors.push(error.message))
    await prepare(page, { id: 91, role: 'user', name: 'Contato Fornecedor', authProvider: 'LOCAL', accountType: 'SUPPLIER', supplierId: 7, supplierName: 'Fornecedor Teste', permissionsEnabled: true, permissions: [] })
    const orders = [{ id: 14, sector_name: 'Matriz', status: 'SENT', sent_at: '2026-11-23T10:00:00-03:00', delivery_estimate: null, tracking_code: null }]
    const detail = {
      ...orders[0], revision: 1, notes: 'Entregar na recepção', supplier_notes: null, buyer_notes: null,
      items: [
        { id: 101, code: '000001', product_name: 'Luva', quantity: 4, supplier_availability: 'PENDING', buyer_decision: 'PENDING' },
        { id: 102, code: '000002', product_name: 'Gaze', quantity: 2, supplier_availability: 'PENDING', buyer_decision: 'PENDING' },
      ],
      history: [{ id: 1, created_at: '2026-11-23T10:00:00-03:00', actor_name: 'Comprador', event_type: 'ORDER_SENT', to_status: 'SENT' }],
    }
    await page.route('**/api/supplier/purchase-orders**', async route => {
      const url = new URL(route.request().url())
      if (route.request().method() === 'GET') return route.fulfill({ json: url.pathname.endsWith('/14') ? detail : orders })
      writes.push({ url: url.pathname, body: route.request().postDataJSON() })
      return route.fulfill({ json: { ...detail, status: 'BUYER_REVIEW', revision: 2 } })
    })
    await page.goto(origin + '/fornecedor/pedidos')
    await page.getByRole('heading', { name: 'Pedidos', exact: true }).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Pedidos', exact: true }).count(), 1)
    assert.equal(await page.getByText('Tratamentos', { exact: true }).count(), 0)
    assert.equal(await page.getByText('Estoque', { exact: true }).count(), 0)
    await page.getByText('Matriz', { exact: true }).click()
    await page.getByRole('button', { name: 'Abrir pedido selecionado' }).click()
    await page.getByRole('heading', { name: 'Pedido #14' }).waitFor()
    await page.getByLabel('Previsão de entrega').fill('2026-12-10')
    await page.getByLabel('Disponibilidade de Luva').selectOption('AVAILABLE')
    await page.getByLabel('Disponibilidade de Gaze').selectOption('SUBSTITUTION_PROPOSED')
    await page.getByLabel('Produto sugerido para Gaze').fill('Gaze premium')
    await page.getByLabel('Quantidade sugerida para Gaze').fill('2')
    await page.getByRole('button', { name: 'Enviar resposta à empresa' }).click()
    await page.getByRole('status').filter({ hasText: 'Resposta enviada para a empresa.' }).waitFor()
    assert.equal(writes.length, 1)
    assert.equal(writes[0].url, '/api/supplier/purchase-orders/14/response')
    assert.equal(writes[0].body.items[1].availability, 'SUBSTITUTION_PROPOSED')
    const output = path.resolve(__dirname, '../../.deployment/supplier-portal-qa')
    fs.mkdirSync(output, { recursive: true })
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 720 })
      await page.goto(origin + '/fornecedor/pedidos')
      await page.getByRole('heading', { name: 'Pedidos', exact: true }).waitFor()
      const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }))
      assert.ok(layout.scrollWidth <= layout.width + 2, JSON.stringify(layout))
      await page.screenshot({ path: path.join(output, `supplier-${width}.png`) })
    }
    await page.goto(origin + '/estoque/pedidos')
    await page.getByText('Usuário sem permissão a essa função', { exact: false }).waitFor()
    assert.deepEqual(errors, [])

    const adminPage = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    await prepare(adminPage, { id: 1, role: 'admin', name: 'Administrador', permissionsEnabled: true, permissions: [] })
    let createdUser = null
    await adminPage.route('**/api/usuarios**', async route => {
      const url = new URL(route.request().url())
      if (url.pathname.endsWith('/physiotherapist-options')) return route.fulfill({ json: [] })
      if (url.pathname.endsWith('/supplier-options')) return route.fulfill({ json: [{ id: 7, name: 'Fornecedor Teste', cnpj: '00.000.000/0001-00' }] })
      if (route.request().method() === 'POST') {
        createdUser = route.request().postDataJSON()
        return route.fulfill({ status: 201, json: { id: 92, personId: 92, nome: createdUser.nome, email: createdUser.email, telefone: null, documento: null, login: createdUser.login, role: 'user', status: 'active', stenciLinked: false, authProvider: 'LOCAL', accountType: 'SUPPLIER', supplierId: 7, supplierName: 'Fornecedor Teste', professionalId: null, professionalName: null, faceEnrolled: false } })
      }
      return route.fulfill({ json: [] })
    })
    await adminPage.goto(origin + '/usuarios')
    await adminPage.getByRole('button', { name: 'Novo usuário' }).click()
    await adminPage.getByLabel('Tipo de usuário').selectOption('SUPPLIER')
    assert.equal(await adminPage.getByLabel('Autenticação').inputValue(), 'LOCAL')
    assert.equal(await adminPage.getByLabel('Autenticação').isDisabled(), true)
    await adminPage.getByLabel('Fornecedor associado').selectOption('7')
    await adminPage.getByLabel('Nome', { exact: true }).fill('Contato do fornecedor')
    await adminPage.getByLabel('Login', { exact: true }).fill('contato-fornecedor')
    await adminPage.locator('input[type="password"]').nth(0).fill('supplier-password')
    await adminPage.locator('input[type="password"]').nth(1).fill('supplier-password')
    await adminPage.getByRole('button', { name: 'Salvar', exact: true }).click()
    await adminPage.getByRole('status').filter({ hasText: 'Conta de fornecedor criada.' }).waitFor()
    assert.equal(createdUser.accountType, 'SUPPLIER')
    assert.equal(createdUser.supplierId, 7)
    assert.equal(createdUser.authProvider, 'LOCAL')
    assert.equal(createdUser.role, 'user')
    await adminPage.close()
    console.log('PASS supplier portal UI: linked-user registration, isolated menu, own orders, availability/substitution response, direct-route denial and responsive layout.')
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
