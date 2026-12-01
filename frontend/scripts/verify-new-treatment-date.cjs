const assert = require('node:assert/strict')
const {
  chromium,
} = require('C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { prepare } = require('./verify-screen-pattern.cjs')
;(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.REALMED_BROWSER_EXECUTABLE
      ? { executablePath: process.env.REALMED_BROWSER_EXECUTABLE }
      : {}),
  })
  try {
    const page = await browser.newPage({
      locale: 'pt-BR',
      viewport: { width: Number(process.env.REALMED_REFERRAL_TEST_WIDTH || 1280), height: 844 },
    })
    await prepare(page)
    const patient = { external_id: 'legacy-1', full_name: 'Paciente legado', cpf: '000.000.000-00', birth_date: '1990-01-01', phone: '(41) 99999-0000', raw: {}, insurance: null }
    let payload
    let uploadedFiles = []
    let standardRequests = 0
    let loadedReferrers = 0
    await page.route('**/api/guide-processes/reception-options', route => {
      loadedReferrers++
      return route.fulfill({ json: { professionals: [{ id: 73, full_name: 'Fisioterapeuta de teste' }] } })
    })
    await page.route('**/api/integrations/stenci/patients/search**', route => route.fulfill({ json: { items: [patient] } }))
    await page.route('**/api/integrations/stenci/patients/legacy-1/sync', route => {
      assert.equal(route.request().method(), 'POST')
      return route.fulfill({ json: { patient: { id: 55, full_name: patient.full_name, birth_date: patient.birth_date } } })
    })
    await page.route('**/api/guide-processes', async route => {
      if (route.request().method() !== 'POST') return route.fallback()
      const request = route.request()
      const contentType = request.headers()['content-type']
      if (contentType.startsWith('multipart/form-data')) {
        const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': contentType } }).formData()
        payload = JSON.parse(form.get('treatment'))
        uploadedFiles = await Promise.all(form.getAll('attachments').map(async file => ({
          name: file.name, body: await file.text(),
        })))
      } else {
        payload = request.postDataJSON()
        uploadedFiles = []
      }
      if (!payload.legacy_continuation) {
        standardRequests++
        if (payload.confirmed_open_treatment_id !== 56) return route.fulfill({
          status: 409, json: { code: 'OPEN_TREATMENT_EXISTS', existing_treatment_id: 56 },
        })
        return route.fulfill({ status: 201, json: { id: 92 } })
      }
      return route.fulfill({ status: 201, json: { id: 91 } })
    })
    const createUrl = (process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186') + '/central-de-guias/novo'
    await page.goto(createUrl)
    const attach = page.getByRole('button', { name: 'Anexar arquivos', exact: true })
    const attachmentInput = page.locator('input[type=file][multiple]')
    const pdf = { name: 'Pedido de teste.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-teste') }
    assert.ok(await attach.isDisabled())
    const field = page.getByLabel('Data da avaliação', { exact: true })
    assert.equal(await field.getAttribute('required'), null)
    await field.pressSequentially('27102026')
    assert.equal(await field.inputValue(), '27/10/2026')
    await field.blur()
    assert.equal(await field.inputValue(), '27/10/2026')
    await field.fill('31022026')
    await field.blur()
    assert.equal(await field.inputValue(), '')
    await field.fill('')
    assert.equal(await field.inputValue(), '')
    const legacy = page.getByRole('checkbox', { name: /Continuação de tratamento anterior ao uso do Realmed/ })
    await legacy.check()
    await page.getByText(/nenhuma ficha será inventada/).waitFor()
    assert.ok(await page.getByLabel('Data da avaliação anterior', { exact: true }).count())
    await page.getByPlaceholder('Digite nome, CPF etc.').fill('Paciente legado')
    await page.getByRole('option', { name: /Paciente legado/ }).click()
    await page.getByText('Paciente selecionado', { exact: true }).waitFor()
    assert.ok(await attach.isEnabled())
    await attachmentInput.setInputFiles([pdf, { ...pdf, name: 'Arquivo para remover.pdf' }])
    await page.getByRole('button', { name: 'Remover Arquivo para remover.pdf', exact: true }).click()
    assert.equal(await page.getByText('Arquivo para remover.pdf', { exact: true }).count(), 0)
    const indication = page.getByRole('checkbox', { name: 'Tratamento por indicação' })
    const referrer = page.getByRole('combobox', { name: /Fisioterapeuta que indicou/ })
    const save = page.getByRole('button', { name: 'Salvar tratamento', exact: true })
    assert.equal(await referrer.count(), 0)
    await indication.check()
    await referrer.getByRole('option', { name: 'Fisioterapeuta de teste' }).waitFor({ state: 'attached' })
    await save.click()
    assert.equal(payload, undefined)
    await referrer.selectOption('73')
    await indication.uncheck()
    await indication.check()
    assert.equal(await referrer.inputValue(), '')
    await referrer.selectOption('73')
    await save.click()
    await page.waitForFunction(() => location.pathname.endsWith('/91'))
    assert.equal(payload.legacy_continuation, true)
    assert.equal(payload.patient_id, 55)
    assert.equal(payload.referring_physiotherapist_id, 73)
    assert.deepEqual(uploadedFiles, [{ name: pdf.name, body: '%PDF-teste' }])
    assert.equal(loadedReferrers, 1)
    for (const startNew of [false, true]) {
      await page.goto(createUrl)
      await page.getByPlaceholder('Digite nome, CPF etc.').fill('Paciente legado')
      await page.getByRole('option', { name: /Paciente legado/ }).click()
      await page.getByText('Paciente selecionado', { exact: true }).waitFor()
      if (startNew) await attachmentInput.setInputFiles(pdf)
      await save.click()
      const confirmation = page.getByRole('dialog', { name: 'Tem certeza?' })
      await confirmation.getByText('Este paciente já tem um tratamento em aberto.', { exact: false }).waitFor()
      if (startNew) {
        await confirmation.getByRole('button', { name: 'Sim, criar novo tratamento' }).click()
        await page.waitForFunction(() => location.pathname.endsWith('/92'))
        assert.equal(payload.confirmed_open_treatment_id, 56)
        assert.deepEqual(uploadedFiles, [{ name: pdf.name, body: '%PDF-teste' }])
      } else {
        await confirmation.getByRole('button', { name: 'Não, abrir tratamento existente' }).click()
        await page.waitForFunction(() => location.pathname.endsWith('/56'))
        assert.equal(standardRequests, 1)
      }
    }
    assert.equal(standardRequests, 3)
    console.log(
      'PASS Novo Tratamento: anexos no envio e na confirmação, data opcional, continuidade legada e indicação',
    )
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
