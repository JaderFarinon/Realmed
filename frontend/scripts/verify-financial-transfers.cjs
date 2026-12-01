const assert = require('node:assert/strict')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT ||
  'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186'
const width = Number(process.env.REALMED_TRANSFER_TEST_WIDTH || 1280)

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.REALMED_BROWSER_EXECUTABLE ? { executablePath: process.env.REALMED_BROWSER_EXECUTABLE } : {}) })
  try {
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    await page.addInitScript(() => localStorage.setItem('token', 'financial-transfers-test'))
    const errors = []
    page.on('pageerror', error => errors.push(error.stack || error.message))
    let savedRate = null, settingsSaved = false
    const insurer = { id: 1, name: 'Convênio simulado', authorization_type: 'PRE_AUTHORIZATION', active: true }
    const professionals = [{ id: 1, full_name: 'Fisio executor', active: true }, { id: 2, full_name: 'Fisio indicador', active: true }]
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url())
      const send = json => route.fulfill({ json })
      switch (url.pathname) {
        case '/api/auth/me': return send({ user: { id: 1, name: 'Administrador', role: 'admin', permissionsEnabled: true, permissions: [] } })
        case '/api/insurance-providers': return send([insurer])
        case '/api/insurance-providers/1/procedures': return send([])
        case '/api/insurance-providers/1/signer': return send(null)
        case '/api/insurance-providers/1/transfer-rates': return send({ today: '2026-11-30', items: [{ id: 9, code: '20103492',
          description: 'Sessão negociada', active: true, rates: savedRate ? [{ ...savedRate, revision: 1 }] : [] }] })
        case '/api/insurance-providers/1/transfer-rates/9':
          assert.equal(request.method(), 'PUT')
          savedRate = request.postDataJSON()
          return send({ ...savedRate, revision: 1 })
        case '/api/financial-transfer-settings':
          if (request.method() === 'PUT') {
            assert.deepEqual(request.postDataJSON(), { origin: 'ATTENDANCE' })
            settingsSaved = true
          }
          return send({ origin: 'ATTENDANCE' })
        case '/api/financial-transfers/options': return send({ from: '2026-11-01', to: '2026-11-30', professionals })
        case '/api/financial-transfers': {
          assert.equal(url.searchParams.get('date_from'), '2026-11-01')
          assert.equal(url.searchParams.get('date_to'), '2026-11-30')
          const executor = url.searchParams.get('professional_id') === '1'
          const regularCents = executor ? 4000 : 0, indicationCents = executor ? 0 : 1000, totalCents = regularCents + indicationCents
          return send({ total: 1, page: 1, totalCents, regularCents, indicationCents, pending: 0, patients: 1, coverage: { days: 30, collected: 30 },
            items: [{ id: 'attendance', patient: 'Paciente fictício', date: '2026-11-20', insurance: insurer.name, executorName: professionals[0].full_name,
              referrer: professionals[1].full_name, executor, receivesIndication: !executor, issues: [], amountCents: totalCents, regularCents, indicationCents,
              procedures: [{ code: '20103492', description: 'Sessão negociada', quantity: 1, unitCents: 10000,
                regularBps: executor ? 4000 : null, regularCents, indicationBps: executor ? null : 1000, indicationCents }] }] })
        }
        default: return send([])
      }
    })
    await page.goto(`${origin}/cadastros/convenios`)
    await page.getByRole('cell', { name: insurer.name, exact: true }).click()
    await page.getByRole('button', { name: 'Editar convênio selecionado' }).click()
    const insuranceDialog = page.getByRole('dialog', { name: 'Editar convênio' })
    await insuranceDialog.getByRole('tab', { name: 'Repasse' }).click()
    await insuranceDialog.getByRole('cell', { name: '20103492' }).click()
    await insuranceDialog.getByRole('button', { name: 'Editar repasse selecionado' }).click()
    const rates = page.getByRole('dialog', { name: 'Repasse do procedimento' })
    await rates.getByLabel('Valor negociado (R$)').fill('100,00')
    await rates.getByLabel('Percentual normal (%)').fill('40')
    await rates.getByLabel('Adicional Indicação (%)').fill('10')
    await rates.getByRole('button', { name: 'Salvar repasse' }).click()
    await rates.waitFor({ state: 'hidden' })
    assert.deepEqual(savedRate, { effective_from: '2026-11-30', amount_cents: 10000, regular_bps: 4000, indication_bps: 1000, revision: 0 })
    await insuranceDialog.getByRole('cell', { name: '10,00%' }).waitFor()

    await page.goto(`${origin}/configuracoes/repasses`)
    const source = page.getByLabel('Origem do repasse')
    assert.notEqual(await source.locator('option[value=BILLING]').getAttribute('disabled'), null)
    assert.notEqual(await source.locator('option[value=RECEIPT]').getAttribute('disabled'), null)
    await page.getByRole('button', { name: 'Salvar configuração' }).click()
    await page.getByText('Configuração de repasses salva.').waitFor()
    assert.equal(settingsSaved, true)

    await page.goto(`${origin}/financeiro/repasses`)
    for (const [id, amount] of [[1, /R\$\s*40,00/], [2, /R\$\s*10,00/]]) {
      await page.getByLabel('Fisioterapeuta', { exact: true }).selectOption(String(id))
      await page.getByRole('button', { name: 'Consultar', exact: true }).click()
      await page.getByRole('row', { name: /Paciente fictício/ }).getByRole('cell', { name: amount }).first().waitFor()
      await page.getByRole('cell', { name: 'Paciente fictício', exact: true }).click()
      await page.getByRole('button', { name: 'Ver detalhes do repasse' }).click()
      const detail = page.getByRole('dialog', { name: 'Detalhes do repasse' })
      await detail.getByText(/Executado por Fisio executor.*Indicado por Fisio indicador/).waitFor()
      await detail.getByText(amount).first().waitFor()
      await detail.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    }
    assert.deepEqual(errors, [])
    console.log(`PASS repasses (${width}px): convênio, origem e relatório repartido por profissional.`)
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
