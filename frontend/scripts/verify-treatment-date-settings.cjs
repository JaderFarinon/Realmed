const assert = require('node:assert/strict')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT ||
  'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { prepare, records } = require('./verify-screen-pattern.cjs')

async function verify() {
  const browser = await chromium.launch({ executablePath: process.env.REALMED_BROWSER_EXECUTABLE })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186'
    await prepare(page)
    let settings = { validate_authorization_date_order: true, revision: 0 }
    await page.route('**/api/treatment-settings', async route => {
      if (route.request().method() === 'PUT') {
        const input = route.request().postDataJSON()
        assert.equal(input.revision, settings.revision)
        settings = { validate_authorization_date_order: input.validate_authorization_date_order, revision: input.revision + 1 }
      }
      await route.fulfill({ json: settings })
    })

    await page.goto(origin + '/configuracoes')
    await page.getByRole('link', { name: /Gestão de Tratamentos/ }).click()
    const checkbox = page.getByRole('checkbox', { name: 'Validar a ordem das datas de liberação' })
    const save = page.getByRole('button', { name: 'Salvar configuração' })
    await checkbox.uncheck()
    await save.click()
    await page.getByText('Configuração de liberação atualizada.').waitFor()
    await page.reload()
    await page.waitForFunction(() => {
      const input = document.querySelector('form input[type="checkbox"]')
      return input && !input.disabled
    })
    assert.equal(await checkbox.isChecked(), false)
    await checkbox.check()
    await save.click()
    await page.getByText('Configuração de liberação atualizada.').waitFor()
    assert.deepEqual(settings, { validate_authorization_date_order: true, revision: 2 })

    const stage = { completed_at: '2026-11-13T12:00:00Z' }
    const treatment = { ...records[0], workflow_stages: { reception: stage, documents: stage }, documents: [],
      authorization_status: 'IN_PROGRESS', authorization_min_date: '2026-11-23', requested_sessions: 10,
      authorization_documents: [], procedures: [], pendingItems: [], history: [], authorizations: [] }
    const guide = { label: 'Fisioterapia', document_type: 'PHYSIOTHERAPY_GUIDE', applicable: true, status: 'IN_PROGRESS', revision: 0,
      requested_at: '2026-11-24' }
    await page.route('**/api/guide-processes/1', route => route.fulfill({ json: treatment }))
    await page.route('**/api/guide-processes/1/evaluation', route => route.fulfill({ json: { id: 1, status: 'COMPLETED' } }))
    await page.route('**/api/guide-processes/1/authorization-guides', route => route.fulfill({
      json: { items: [guide], partial: false, validate_authorization_date_order: settings.validate_authorization_date_order },
    }))
    let editor
    await page.route('**/api/guide-processes/1/edit-lock/*', route => {
      const request = route.request(), requestingEditor = request.headers()['x-realmed-editor']
      if (request.method() === 'POST') editor = requestingEditor
      if (request.method() === 'DELETE') editor = undefined
      return route.fulfill({ json: { locked: Boolean(editor), owned: Boolean(editor && requestingEditor === editor),
        owner: 'Teste', serverTime: Date.now(), expiresAt: Date.now() + 60000 } })
    })
    let writes = 0
    await page.route('**/api/guide-processes/1/authorization/status', route => {
      const input = route.request().postDataJSON()
      assert.equal(input.authorization_date, '2026-11-20')
      assert.equal(input.expiration_date, '2027-01-01')
      writes++
      Object.assign(guide, input, { revision: guide.revision + 1 })
      return route.fulfill({ json: { items: [guide], partial: false, authorization_status: guide.status } })
    })

    await page.goto(origin + '/central-de-guias/tratamentos/1?authorization=1')
    await page.locator('#treatment-tab-authorization').click()
    await page.getByRole('button', { name: 'Editar aba', exact: true }).click()
    await page.getByRole('cell', { name: 'Fisioterapia', exact: true }).click()
    const release = page.getByRole('group', { name: 'Status de liberação — Fisioterapia' }).getByRole('button', { name: /Liberado/ })
    const dialog = page.getByRole('dialog', { name: 'Liberação — Fisioterapia' })
    const authorizationDate = dialog.getByLabel('Data da autorização', { exact: true })
    const expirationDate = dialog.getByLabel('Validade', { exact: true })
    const confirm = dialog.getByRole('button', { name: 'Confirmar alteração' })
    await release.click()
    await authorizationDate.fill('20/11/2026')
    await dialog.getByText('Data da autorização não pode anteceder o processo ou o pedido de liberação.').waitFor()
    await dialog.getByRole('button', { name: 'Cancelar' }).click()

    settings = { validate_authorization_date_order: false, revision: 3 }
    await release.click()
    await authorizationDate.fill('20/11/2026')
    await expirationDate.fill('19/11/2026')
    await dialog.getByText('Validade não pode anteceder a autorização.').waitFor()
    await expirationDate.fill('01/01/2027')
    await dialog.getByLabel('Quantidade autorizada').fill('10')
    assert.equal(await authorizationDate.getAttribute('aria-invalid'), 'false')
    await confirm.click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(writes, 1)
    console.log('PASS: configuração persistente, atualização da regra no modal, autorização retroativa e validade preservada.')
  } finally {
    await browser.close()
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1 })
