const assert = require('node:assert/strict')
const { PDFDocument } = require('../../backend/node_modules/pdf-lib')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT ||
  'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186'
const width = Number(process.env.REALMED_TRANSFER_TEST_WIDTH || 1280)
const height = Number(process.env.REALMED_TRANSFER_TEST_HEIGHT || 844)

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.REALMED_BROWSER_EXECUTABLE ? { executablePath: process.env.REALMED_BROWSER_EXECUTABLE } : {}) })
  try {
    const fixture = await PDFDocument.create()
    fixture.addPage().drawText('Relatorio de repasse ficticio')
    const pdfBody = Buffer.from(await fixture.save())
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' })
    await page.addInitScript(() => {
      localStorage.setItem('token', 'financial-transfers-test')
      window.print = () => { document.body.dataset.printRequested = 'true' }
      const open = window.open.bind(window)
      window.open = (...args) => document.body.dataset.blockPdfTab ? null : open(...args)
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.stack || error.message))
    let savedRate = null, selectedPeriod = { startOffset: 0, startDay: 1, endOffset: 0, endDay: null, revision: 0 }
    let allowMultiplePerMonth = true, priceDeviationPercent = 20
    let savedOrigin = 'ATTENDANCE'
    let overlapTransfers = 0, deletions = 0
    let finishV2Generation
    const v2Generation = new Promise(resolve => { finishV2Generation = resolve })
    const insurer = { id: 1, name: 'Convênio simulado', authorization_type: 'PRE_AUTHORIZATION', active: true }
    const professionals = [{ id: 1, full_name: 'Fisio executor', active: true }, { id: 2, full_name: 'Fisio indicador', active: true },
      ...Array.from({ length: 6 }, (_, index) => ({ id: 3 + index, full_name: `Profissional ${index + 3}`, active: true }))]
    const stenciProfessionals = [{ ...professionals[0], id: 'a'.repeat(24) },
      { id: 'b'.repeat(24), full_name: 'Profissional de outra unidade', active: true }]
    const savedMonths = [{ id: 1, referenceMonth: '2026-12', version: 'V2' }]
    const coverage = [{ id: 1, name: insurer.name, from: '2026-10-16', to: '2026-11-15', days: 31, collected: 31 }]
    const lines = [], history = []
    const totals = rows => ({ total: rows.length, totalCents: rows.reduce((sum, row) => sum + row.amountCents, 0), pending: 0 })
    const detail = id => ({
      ...savedMonths.find(row => row.id === id), revision: 8, coverage,
      professionals: professionals.map(person => ({ id: person.id, name: person.full_name, ...totals(lines.filter(row => row.monthId === id && row.professionalId === person.id)) })),
    })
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
            const body = request.postDataJSON()
            assert.ok(['ATTENDANCE', 'BILLING', 'RECEIPT'].includes(body.origin))
            assert.deepEqual(body, { origin: body.origin, allowMultiplePerMonth: false, priceDeviationPercent: 15 })
            savedOrigin = body.origin
            allowMultiplePerMonth = body.allowMultiplePerMonth
            priceDeviationPercent = body.priceDeviationPercent
          }
          return send({ origin: savedOrigin, allowMultiplePerMonth, priceDeviationPercent })
        case '/api/financial-transfer-settings/periods': return send([{ ...insurer, period: selectedPeriod }])
        case '/api/financial-transfer-settings/periods/1':
          assert.equal(request.method(), 'PUT')
          assert.deepEqual(request.postDataJSON(), { startOffset: -1, startDay: 16, endOffset: 0, endDay: 15, revision: 0 })
          selectedPeriod = { ...request.postDataJSON(), revision: 1 }
          return send(selectedPeriod)
        case '/api/financial-transfer-months/options': {
          const legacy = url.searchParams.get('version') === 'V1'
          const month = savedMonths.find(row => row.id === Number(url.searchParams.get('monthId')))
          return send({ to: '2026-12-02', origin: legacy ? 'STENCI_ACCOUNT' : savedOrigin, allowMultiplePerMonth,
            professionals: legacy ? stenciProfessionals : professionals, insurers: [{ ...insurer, period: selectedPeriod }],
            selection: month ? { ...month, revision: 8,
              professionalIds: legacy ? stenciProfessionals.map(person => person.id) : [1, 2], insuranceIds: [1] } : null })
        }
        case '/api/financial-transfer-months':
          if (request.method() === 'GET') return send(savedMonths.filter(row => row.version === url.searchParams.get('version')).map(row => ({ ...row, revision: 8, createdBy: 'Administrador', createdAt: '2026-12-02T12:00:00Z',
            ...totals(lines.filter(line => line.monthId === row.id)) })))
          if (request.postDataJSON().version === 'V1') {
            if (request.postDataJSON().allowSameMonth) {
              assert.deepEqual(request.postDataJSON(), { version: 'V1', referenceMonth: '2026-11', allowSameMonth: true,
                label: 'Unidade Hauer', professionalIds: [stenciProfessionals[0].id], insuranceIds: [1] })
              savedMonths.push({ id: 4, referenceMonth: '2026-11', version: 'V1', label: 'Unidade Hauer' })
              return send({ id: 4, total: 0, skipped: 1, revision: 1, overlaps: [
                { id: 3, label: 'Matriz', referenceMonth: '2026-11', items: [{ id: 3, revision: lines.find(row => row.id === 3).revision }] },
              ] })
            }
            assert.deepEqual(request.postDataJSON(), { version: 'V1', referenceMonth: '2026-11',
              professionalIds: stenciProfessionals.map(person => person.id), insuranceIds: [1] })
            savedMonths.push({ id: 3, referenceMonth: '2026-11', version: 'V1' })
            lines.push({ monthId: 3, id: 3, professionalId: 1, amountCents: 600, originalCents: 600, patient: 'Paciente fictício V1',
              date: '2026-10-15', insurance: insurer.name, revision: 1, issues: [], procedures: [], executor: true, receivesIndication: false,
              legacy: { raw: { 'Código': '20103492', Procedimento: 'Sessão V1', 'Regra executante': '30 %', 'Valor bruto R$': 20,
                'Valor convênio R$': 20, 'Valor líquido R$': 20, 'Acerto executante R$': 6, 'Instituição R$': 14 } } })
            return route.fulfill({ status: 202, json: { jobId: 'simulated', status: 'RUNNING' } })
          }
          assert.deepEqual(request.postDataJSON(), { version: 'V2', referenceMonth: '2026-11', professionalIds: [1, 2], insuranceIds: [1] })
          savedMonths.push({ id: 2, referenceMonth: '2026-11', version: 'V2' })
          for (const [id, professionalId, amountCents] of [[1, 1, 4000], [2, 2, 1000]]) lines.push({
            monthId: 2, id, professionalId, amountCents, originalCents: amountCents, patient: 'Paciente fictício ' + id,
            date: '2026-11-15', insurance: insurer.name, revision: 1, issues: [], executor: professionalId === 1, receivesIndication: professionalId === 2,
            procedures: [{ code: '20103492', description: 'Sessão V2', quantity: 1, unitCents: 10000,
              regularBps: professionalId === 1 ? 4000 : null, indicationBps: professionalId === 2 ? 1000 : null,
              regularCents: professionalId === 1 ? amountCents : null, indicationCents: professionalId === 2 ? amountCents : null }],
          })
          await v2Generation
          return send({ id: 2, total: 2, skipped: 0 })
        case '/api/financial-transfer-months/v1-jobs/simulated':
          return send({ id: 3, status: 'COMPLETE', total: 1, skipped: 0 })
        case '/api/financial-transfer-months/3/professionals/1/pdf':
          return route.fulfill({ contentType: 'application/pdf', body: pdfBody })
        case '/api/financial-transfer-months/3/professionals/1/xlsx':
          return route.fulfill({ contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: 'PK-test' })
      }
      const monthPath = /^\/api\/financial-transfer-months\/(\d+)(?:\/(.*))?$/.exec(url.pathname)
      if (monthPath) {
        const id = Number(monthPath[1])
        const rows = lines.filter(row => row.monthId === id)
        if (!monthPath[2]) {
          if (request.method() === 'DELETE') {
            assert.equal(id, 4)
            assert.equal(url.searchParams.get('revision'), '8')
            deletions++
            savedMonths.splice(savedMonths.findIndex(row => row.id === id), 1)
            for (const row of rows) lines.splice(lines.indexOf(row), 1)
            return send({ removed: rows.length })
          }
          return send(detail(id))
        }
        if (monthPath[2] === 'overlaps/transfer') {
          assert.equal(id, 4)
          const row = lines.find(row => row.id === 3)
          assert.equal(row.monthId, 3)
          assert.deepEqual(request.postDataJSON(), { revision: 1, sources: [{ id: 3, items: [{ id: 3, revision: row.revision }] }] })
          overlapTransfers++
          row.monthId = id
          return send({ changed: 1 })
        }
        if (monthPath[2] === 'recalculate') {
          const body = request.postDataJSON()
          assert.equal(id, 3)
          assert.deepEqual(body, { version: 'V1', referenceMonth: '2026-11', revision: 8, label: 'Matriz',
            professionalIds: [stenciProfessionals[0].id], insuranceIds: [1] })
          savedMonths.find(row => row.id === id).label = body.label
          return route.fulfill({ status: 202, json: { jobId: 'simulated', status: 'RUNNING' } })
        }
        if (monthPath[2] === 'pdf') {
          assert.deepEqual(rows.map(row => row.amountCents).sort((a, b) => a - b), [1000, 7500])
          assert.equal(request.headers().authorization, 'Bearer financial-transfers-test')
          return route.fulfill({ contentType: 'application/pdf', body: pdfBody })
        }
        if (monthPath[2] === 'lines') {
          const profileRows = rows.filter(row => row.professionalId === Number(url.searchParams.get('professionalId')))
          const pageSize = Number(url.searchParams.get('pageSize'))
          const current = Math.min(Number(url.searchParams.get('page')), Math.max(1, Math.ceil(profileRows.length / pageSize)))
          return send({ items: profileRows.slice((current - 1) * pageSize, current * pageSize), page: current, total: profileRows.length })
        }
        if (monthPath[2].endsWith('/history')) return send(history)
        if (monthPath[2] === 'lines/actions') {
          const { action, items, amountCents, destinationId, adjustment } = request.postDataJSON()
          let updatedLine
          for (const selection of items) {
            const row = rows.find(line => line.id === selection.id)
            assert.equal(row.revision, selection.revision)
            row.revision++
            if (action === 'EDIT') {
              history.push({ id: 1, event: 'EDIT', beforeCents: row.amountCents, afterCents: amountCents, actor: 'Administrador', createdAt: '2026-12-02T12:00:00Z' })
              row.amountCents = amountCents
              row.hasValueHistory = true
              updatedLine = row
            }
            if (action === 'RECALCULATE') {
              const beforeCents = row.amountCents
              let changes
              if (row.legacy) {
                const raw = row.legacy.raw
                if (adjustment.field === 'gross') {
                  assert.equal(adjustment.value, 10000)
                  changes = [{ label: 'Valor bruto R$', unit: 'money', before: raw['Valor bruto R$'] * 100, after: adjustment.value }]
                  raw['Valor bruto R$'] = raw['Valor convênio R$'] = raw['Valor líquido R$'] = adjustment.value / 100
                } else {
                  assert.deepEqual(adjustment, { field: 'rule', value: 4000, kind: 'percent' })
                  changes = [{ label: 'Regra executante', unit: 'text', before: raw['Regra executante'], after: '40%' }]
                  raw['Regra executante'] = '40%'
                }
                row.amountCents = raw['Valor convênio R$'] * parseInt(raw['Regra executante'])
                raw['Acerto executante R$'] = row.amountCents / 100
                raw['Instituição R$'] = raw['Valor líquido R$'] - raw['Acerto executante R$']
              } else {
                assert.equal(adjustment.procedureIndex, 0)
                const item = row.procedures[0]
                changes = [{ label: adjustment.field === 'unitCents' ? 'Valor unitário' : 'Percentual principal',
                  unit: adjustment.field === 'unitCents' ? 'money' : 'percent', before: item[adjustment.field], after: adjustment.value }]
                item[adjustment.field] = adjustment.value
                item.regularCents = Math.round(item.unitCents * item.regularBps / 10000)
                row.amountCents = item.regularCents
              }
              row.calculatedCents = row.amountCents
              row.hasValueHistory = row.hasCalculationAdjustment = true
              history.push({ id: history.length + 1, event: 'EDIT', beforeCents, afterCents: row.amountCents,
                actor: 'Administrador', createdAt: '2026-12-02T12:00:00Z', changes })
              updatedLine = row
            }
            if (action === 'TRANSFER') row.monthId = destinationId
            if (action === 'DELETE') row.monthId = 0
          }
          return send({ changed: items.length, line: updatedLine })
        }
      }
      return send([])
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

    await page.goto(`${origin}/configuracoes/repasses?version=V2`)
    await page.getByLabel('Convênio', { exact: true }).selectOption('1')
    await page.getByLabel('Mês inicial').selectOption('-1')
    await page.getByLabel('Dia inicial').selectOption('16')
    await page.getByLabel('Dia final').selectOption('15')
    await page.getByLabel('Prévia para o mês').fill('2026-11')
    await page.getByText('16/10/2026 a 15/11/2026', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Salvar período do convênio' }).click()
    await page.getByText('Período do convênio salvo.').waitFor()

    await page.goto(`${origin}/financeiro/repasses?version=V2`)
    await page.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
    const generate = page.getByRole('dialog', { name: 'Gerar repasse mensal' })
    await generate.getByLabel('Mês de referência').fill('2026-11')
    for (const label of ['Fisio executor', 'Fisio indicador', insurer.name]) await generate.getByRole('checkbox', { name: label }).check()
    await generate.getByText(/16\/10\/2026 a 15\/11\/2026/).waitFor()
    const generating = page.getByRole('progressbar', { name: 'Gerando repasse…' })
    assert.equal(await generating.count(), 0)
    await generate.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
    await generating.waitFor({ state: 'visible' })
    assert.equal(await generating.getAttribute('value'), null)
    finishV2Generation()
    await page.waitForURL('**/financeiro/repasses/2')
    await generating.waitFor({ state: 'detached' })
    const people = page.getByRole('region', { name: 'Profissionais' })
    const attendance = page.getByRole('region', { name: 'Atendimentos' })
    const professionalRow = label => people.getByRole('row').filter({ has: page.getByRole('cell', { name: label, exact: true }) })
    const selectProfessional = async label => professionalRow(label).getByRole('cell').nth(1).click()
    await attendance.getByRole('cell', { name: 'Paciente fictício 1', exact: true }).waitFor()
    if (process.env.REALMED_TRANSFER_QA_SCREENSHOT) await page.screenshot({ path: process.env.REALMED_TRANSFER_QA_SCREENSHOT })
    assert.equal(await people.locator('tbody tr').count(), 4)
    await people.getByRole('button', { name: 'Próxima página' }).click()
    await professionalRow('Profissional 8').waitFor()
    assert.equal(await people.locator('tbody tr').count(), 4)
    await people.getByRole('button', { name: 'Página anterior' }).click()
    await people.getByRole('button', { name: 'Total', exact: true }).click()
    assert.equal(await people.getByRole('columnheader', { name: 'Total', exact: true }).getAttribute('aria-sort'), 'ascending')
    await people.getByRole('button', { name: 'Profissional', exact: true }).click()
    await people.getByRole('button', { name: 'Profissional', exact: true }).click()
    const sorted = page.waitForRequest(req => req.url().includes('/lines?') && new URL(req.url()).searchParams.get('sort') === 'patient')
    await attendance.getByRole('button', { name: 'Paciente', exact: true }).click()
    await sorted
    assert.equal(await attendance.getByRole('columnheader', { name: 'Paciente' }).getAttribute('aria-sort'), 'ascending')
    const currentValue = attendance.getByRole('button', { name: /^Editar valor de Paciente fictício 1:/ })
    assert.equal(await attendance.getByRole('button', { name: /^Histórico do valor/ }).count(), 0)
    await currentValue.click()
    const editor = attendance.getByLabel('Valor do repasse (R$) de Paciente fictício 1', { exact: true })
    assert.equal(await editor.count(), 0)
    await currentValue.dblclick()
    await editor.waitFor()
    assert.equal(await editor.evaluate(element => document.activeElement === element), true)
    await editor.fill('55,00')
    await editor.press('Enter')
    await attendance.locator('.is-adjusted').waitFor()
    await attendance.getByRole('button', { name: 'Histórico do valor de Paciente fictício 1' }).click()
    const log = page.getByRole('dialog', { name: 'Histórico do valor' })
    await log.getByText(/40,00.*55,00/).waitFor()
    await log.getByRole('button', { name: 'Fechar', exact: true }).click()
    await currentValue.click({ button: 'right' })
    await page.getByRole('button', { name: 'Histórico', exact: true }).click()
    await log.getByRole('button', { name: 'Fechar', exact: true }).click()
    await attendance.getByRole('cell', { name: 'Paciente fictício 1', exact: true }).dblclick()
    const calculation = page.getByRole('dialog', { name: 'Cálculo do atendimento' })
    await calculation.getByText(/Valor calculado:.*40,00.*55,00/).waitFor()
    await calculation.getByRole('button', { name: /^Editar Valor unitário/ }).click()
    const unit = calculation.getByRole('textbox', { name: /^Valor unitário/ })
    await unit.fill('150,00')
    await unit.press('Enter')
    await calculation.getByRole('button', { name: /^Editar Valor atual do repasse:.*60,00/ }).waitFor()
    await calculation.getByRole('button', { name: /^Editar Percentual principal/ }).click()
    const rateEditor = calculation.getByRole('textbox', { name: /^Percentual principal/ })
    await rateEditor.fill('50')
    await rateEditor.press('Enter')
    await calculation.getByRole('button', { name: /^Editar Valor atual do repasse:.*75,00/ }).waitFor()
    await calculation.getByRole('button', { name: 'Fechar' }).click()
    await attendance.getByRole('button', { name: /^Editar valor de Paciente fictício 1:.*75,00/ }).waitFor()
    if (width >= 1024) assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), true)
    assert.equal(await page.getByRole('button', { name: 'Imprimir relatório' }).count(), 0)
    async function checkPdfTab(button) {
      const popup = page.waitForEvent('popup')
      await button.click()
      const viewer = await popup
      await viewer.waitForURL(url => url.protocol === 'blob:', { waitUntil: 'commit' })
      await viewer.close()
    }
    const monthPdf = attendance.getByRole('toolbar', { name: 'Exportações do repasse' }).getByRole('button', { name: 'Abrir PDF' })
    await checkPdfTab(monthPdf)
    assert.equal(await page.locator('body').getAttribute('data-print-requested'), null)
    await page.evaluate(() => { document.body.dataset.blockPdfTab = 'true' })
    const fallback = page.waitForEvent('download')
    await monthPdf.click()
    assert.equal((await fallback).suggestedFilename(), 'repasse-v2-2026-11-2.pdf')
    await page.evaluate(() => { delete document.body.dataset.blockPdfTab })

    async function selectBoth() {
      await selectProfessional('Fisio executor')
      const checkPage = attendance.getByRole('checkbox', { name: 'Selecionar todos os atendimentos desta página' })
      await checkPage.check()
      const first = attendance.getByRole('checkbox', { name: /Selecionar atendimento de Paciente fictício 1/ })
      assert.equal(await first.isChecked(), true)
      await checkPage.uncheck()
      assert.equal(await first.isChecked(), false)
      await checkPage.check()
      await selectProfessional('Fisio indicador')
      assert.equal(await professionalRow('Fisio indicador').getAttribute('aria-selected'), 'true')
      await page.getByRole('checkbox', { name: /Selecionar atendimento de Paciente fictício 2/ }).check()
    }
    await selectBoth()
    await page.getByRole('button', { name: 'Transferir selecionados', exact: true }).click()
    const move = page.getByRole('dialog', { name: 'Transferir atendimentos' })
    await move.getByLabel('Repasse de destino').selectOption('1')
    await move.getByRole('button', { name: 'Transferir selecionados', exact: true }).click()
    await page.getByText('Atendimentos transferidos.').waitFor()
    await page.goBack()
    await page.waitForURL('**/financeiro/repasses?version=V2')
    await page.getByRole('cell', { name: '12/2026', exact: true }).dblclick()
    await page.waitForURL('**/financeiro/repasses/1')
    await selectBoth()
    await page.getByRole('button', { name: 'Excluir selecionados', exact: true }).click()
    await page.getByRole('dialog', { name: 'Excluir atendimentos do repasse' }).getByRole('button', { name: 'Excluir selecionados', exact: true }).click()
    await page.getByText('Atendimentos excluídos do repasse.').waitFor()
    assert.equal(lines.filter(row => row.monthId === 0).length, 2)
    await page.goto(`${origin}/financeiro/repasses`)
    assert.equal(await page.getByRole('link', { name: 'Repasse V1', exact: true }).getAttribute('aria-current'), 'page')
    await page.getByText('Nenhum repasse gerado.').waitFor()
    await page.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
    const legacyGenerate = page.getByRole('dialog', { name: 'Gerar repasse V1' })
    await legacyGenerate.getByLabel('Mês de referência').fill('2026-11')
    for (const label of [...stenciProfessionals.map(person => person.full_name), insurer.name]) {
      await legacyGenerate.getByRole('checkbox', { name: label }).check()
    }
    const legacyAccepted = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/financial-transfer-months' && response.status() === 202)
    await legacyGenerate.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
    await legacyAccepted
    await generating.waitFor({ state: 'visible' })
    await page.waitForURL('**/financeiro/repasses/3')
    await generating.waitFor({ state: 'detached' })
    await page.getByText('20103492 · Sessão V1', { exact: true }).waitFor()
    const legacySorted = page.waitForRequest(req => req.url().includes('/3/lines?') && new URL(req.url()).searchParams.get('sort') === 'legacy')
    await attendance.getByRole('button', { name: 'Procedimento', exact: true }).click()
    await legacySorted
    await attendance.getByRole('button', { name: /^Editar valor de Paciente fictício V1:/ }).dblclick()
    const legacyEditor = attendance.getByLabel('Valor do repasse (R$) de Paciente fictício V1')
    await legacyEditor.fill('-12,50')
    await legacyEditor.press('Enter')
    await attendance.getByRole('button', { name: 'Histórico do valor de Paciente fictício V1' }).waitFor()
    await attendance.getByRole('cell', { name: 'Paciente fictício V1', exact: true }).dblclick()
    await calculation.getByText('Sessão V1', { exact: true }).waitFor()
    await calculation.getByRole('button', { name: /^Editar Valor bruto/ }).click()
    const gross = calculation.getByRole('textbox', { name: 'Valor bruto R$' })
    await gross.fill('100')
    await gross.press('Enter')
    await calculation.getByRole('button', { name: /^Editar Valor atual do repasse:.*30,00/ }).waitFor()
    await calculation.getByRole('button', { name: /^Editar Regra executante/ }).click()
    const rule = calculation.getByRole('textbox', { name: 'Regra executante' })
    await rule.fill('40')
    await rule.press('Enter')
    await calculation.getByRole('button', { name: /^Editar Instituição R\$:.*60,00/ }).waitFor()
    await calculation.getByRole('button', { name: 'Histórico', exact: true }).click()
    await log.getByText(/Cálculo ajustado/).first().waitFor()
    await log.getByText(/Regra executante.*30.*40/).waitFor()
    await log.getByRole('button', { name: 'Fechar', exact: true }).click()
    await calculation.getByRole('button', { name: 'Fechar' }).click()
    await attendance.getByRole('button', { name: /^Editar valor de Paciente fictício V1:.*40,00/ }).waitFor()
    const exportToolbar = attendance.getByRole('toolbar', { name: 'Exportações do profissional' })
    assert.equal(await page.getByRole('button', { name: 'Imprimir relatório' }).count(), 0)
    const professionalPdf = exportToolbar.getByRole('button', { name: 'Abrir PDF', exact: true })
    assert.equal(await professionalPdf.locator('svg').count(), 1)
    await checkPdfTab(professionalPdf)
    const excel = exportToolbar.getByRole('button', { name: 'Baixar Excel', exact: true })
    assert.equal(await excel.locator('svg').count(), 1)
    const downloaded = page.waitForEvent('download')
    await excel.click()
    assert.equal((await downloaded).suggestedFilename(), 'repasse-v1-2026-11-3-1.xlsx')
    const template = lines.find(row => row.id === 3)
    for (let id = 4; id <= 30; id++) {
      const legacy = id === 4 ? { ...template.legacy, raw: { ...template.legacy.raw, 'Regra executante': '5.67 R$' } } : template.legacy
      lines.push({ ...template, id, legacy, patient: `Paciente da paginação ${id}` })
    }
    await attendance.getByRole('button', { name: 'Atualizar atendimentos' }).click()
    await attendance.getByRole('cell', { name: 'Paciente da paginação 4', exact: true }).dblclick()
    await calculation.getByRole('button', { name: /^Editar Regra executante: R\$\s*5,67$/ }).click()
    const fixedRule = calculation.getByRole('textbox', { name: 'Regra executante' })
    assert.equal(await fixedRule.inputValue(), '5,67')
    assert.equal(await calculation.getByRole('combobox', { name: 'Tipo de regra' }).inputValue(), 'fixed')
    await fixedRule.press('Escape')
    await calculation.getByRole('button', { name: 'Fechar' }).click()
    const pageBox = attendance.getByRole('checkbox', { name: 'Selecionar todos os atendimentos desta página' })
    await attendance.getByRole('checkbox', { name: /Selecionar atendimento de Paciente da paginação 4/ }).check()
    assert.equal(await pageBox.evaluate(input => input.indeterminate), true)
    await pageBox.check()
    if (width >= 1024) assert.equal(await attendance.locator('.list-table-viewport').evaluate(element => {
      return element.querySelector('tbody tr:last-child').getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom + 1
        && document.documentElement.scrollHeight <= innerHeight + 2
    }), true)
    await attendance.getByRole('button', { name: 'Próxima página' }).click()
    await attendance.getByRole('cell', { name: 'Paciente da paginação 4', exact: true }).waitFor({ state: 'detached' })
    assert.equal(await pageBox.isChecked(), false)
    await attendance.getByRole('button', { name: 'Página anterior' }).click()
    await attendance.getByRole('cell', { name: 'Paciente da paginação 4', exact: true }).waitFor()
    assert.equal(await pageBox.isChecked(), true)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true)
    await page.getByRole('button', { name: 'Editar repasse', exact: true }).click()
    const editRun = page.getByRole('dialog', { name: 'Editar repasse' })
    await editRun.getByRole('checkbox', { name: 'Profissional de outra unidade' }).uncheck()
    assert.equal(await editRun.getByRole('checkbox', { name: insurer.name }).isChecked(), true)
    assert.equal(await editRun.getByLabel('Mês de referência').isDisabled(), true)
    await editRun.getByLabel('Identificação').fill('Matriz')
    await editRun.getByRole('button', { name: 'Recalcular repasse' }).click()
    await editRun.getByRole('progressbar', { name: 'Recalculando repasse…' }).waitFor({ state: 'visible' })
    await editRun.waitFor({ state: 'hidden' })
    await page.getByRole('heading', { name: /Matriz/ }).waitFor()
    assert.equal(lines.find(row => row.id === 3).amountCents, 4000)
    await page.goto(`${origin}/financeiro/repasses`)
    await page.getByRole('cell', { name: 'Matriz', exact: true }).waitFor()
    const prompt = page.getByRole('dialog', { name: 'Incluir itens de outros repasses?' })
    async function generateWithOverlap() {
      await page.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
      await legacyGenerate.getByLabel('Mês de referência').fill('2026-11')
      await legacyGenerate.getByText(/Já existe um repasse para 11\/2026/).waitFor()
      await legacyGenerate.getByLabel('Identificação').fill('Unidade Hauer')
      await legacyGenerate.getByRole('checkbox', { name: 'Fisio executor' }).check()
      await legacyGenerate.getByRole('checkbox', { name: insurer.name }).check()
      await legacyGenerate.getByRole('button', { name: 'Gerar outro repasse' }).click()
      await prompt.getByText('Quer trazer 1 item para este repasse?').waitFor()
      await prompt.getByText(/Matriz.*11\/2026.*1 item/).waitFor()
      assert.equal(overlapTransfers, 0)
    }
    const confirmation = page.getByRole('dialog', { name: 'Excluir repasse' })
    await generateWithOverlap()
    await prompt.getByRole('button', { name: 'Manter nas origens' }).click()
    await page.waitForURL('**/financeiro/repasses/4')
    assert.equal(overlapTransfers, 0)
    await page.goBack()
    const hauer = page.getByRole('cell', { name: 'Unidade Hauer', exact: true })
    await hauer.click()
    await page.getByRole('button', { name: 'Excluir repasse', exact: true }).click()
    await confirmation.getByRole('button', { name: 'Excluir repasse', exact: true }).click()
    await hauer.waitFor({ state: 'detached' })
    assert.equal(deletions, 1)
    assert.equal(lines.find(row => row.id === 3).monthId, 3)
    await generateWithOverlap()
    await prompt.getByRole('button', { name: 'Sim, incluir itens' }).click()
    await page.waitForURL('**/financeiro/repasses/4')
    assert.equal(overlapTransfers, 1)
    await page.goBack()
    await page.getByRole('cell', { name: 'Unidade Hauer', exact: true }).waitFor()
    assert.equal(await page.getByRole('cell', { name: '11/2026', exact: true }).count(), 2)
    await page.getByRole('cell', { name: 'Matriz', exact: true }).dblclick()
    await page.waitForURL('**/financeiro/repasses/3')
    await page.goto(`${origin}/financeiro/repasses/4`)
    await page.getByRole('button', { name: 'Excluir repasse', exact: true }).click()
    await confirmation.getByRole('button', { name: 'Cancelar' }).click()
    assert.equal(deletions, 1)
    await page.getByRole('button', { name: 'Excluir repasse', exact: true }).click()
    await confirmation.getByRole('button', { name: 'Excluir repasse', exact: true }).click()
    await page.waitForURL('**/financeiro/repasses?version=V1')
    assert.equal(deletions, 2)
    await page.getByRole('cell', { name: 'Matriz', exact: true }).waitFor()
    assert.equal(await page.getByRole('cell', { name: 'Unidade Hauer', exact: true }).count(), 0)
    await page.goto(`${origin}/configuracoes/repasses`)
    const policy = page.getByRole('checkbox', { name: 'Permitir gerar mais de um repasse no mesmo mês' })
    await policy.and(page.locator(':enabled')).waitFor()
    assert.equal(await policy.isChecked(), true)
    await policy.uncheck()
    const tolerance = page.getByRole('spinbutton', { name: 'Tolerância para valor fora do padrão (%)' })
    assert.equal(await tolerance.inputValue(), '20')
    await tolerance.fill('15')
    await page.getByRole('button', { name: 'Salvar configuração', exact: true }).click()
    await page.getByText('Configuração de geração salva.').waitFor()
    await page.reload()
    await policy.and(page.locator(':enabled')).waitFor()
    assert.equal(await policy.isChecked(), false)
    assert.equal(await tolerance.inputValue(), '15')
    for (const version of ['V1', 'V2']) {
      await page.goto(`${origin}/financeiro/repasses?version=${version}`)
      await page.getByRole('cell', { name: '11/2026', exact: true }).first().waitFor()
      await page.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
      const dialog = version === 'V1' ? legacyGenerate : generate
      await dialog.getByLabel('Mês de referência').fill('2026-11')
      await dialog.getByText(/A configuração permite um fechamento por versão e mês/).waitFor()
      await dialog.getByRole('checkbox', { name: 'Fisio executor' }).check()
      await dialog.getByRole('checkbox', { name: insurer.name }).check()
      const submit = dialog.getByRole('button', { name: 'Gerar repasse', exact: true })
      assert.equal(await submit.isDisabled(), true)
      await dialog.getByLabel('Mês de referência').fill('2026-10')
      assert.equal(await submit.isEnabled(), true)
    }
    lines.find(row => row.id === 4).reviewAlerts = [
      { kind: 'DUPLICATE', message: 'Paciente repetido no código 20103492. 2 ocorrências com a mesma data, nome e valor.' },
      { kind: 'PRICE', message: 'Valor fora do padrão no código 20103492. 25% acima da referência.' },
    ]
    await page.goto(`${origin}/financeiro/repasses/3`)
    const reviewed = attendance.getByRole('cell', { name: /^Paciente da paginação 4 Paciente repetido Valor fora do padrão$/ })
    await reviewed.getByText('Paciente repetido', { exact: true }).waitFor()
    await reviewed.getByText('Valor fora do padrão', { exact: true }).waitFor()
    await reviewed.dblclick()
    await calculation.getByText(/2 ocorrências/).waitFor()
    await calculation.getByText(/25% acima da referência/).waitFor()
    const originSelect = page.getByRole('combobox', { name: 'Gatilho do repasse V2' })
    for (const [value, label] of [['BILLING', 'Cobrança'], ['RECEIPT', 'Recebimento'], ['ATTENDANCE', 'Atendimento']]) {
      await page.goto(`${origin}/configuracoes/repasses`)
      await originSelect.and(page.locator(':enabled')).waitFor()
      await originSelect.selectOption({ label })
      await page.getByRole('button', { name: 'Salvar configuração', exact: true }).click()
      await page.getByText('Configuração de geração salva.').waitFor()
      await page.reload()
      await originSelect.and(page.locator(':enabled')).waitFor()
      assert.equal(await originSelect.inputValue(), value)
      await page.goto(`${origin}/financeiro/repasses?version=V2`)
      await page.getByRole('button', { name: 'Gerar repasse', exact: true }).click()
      await generate.getByLabel('Mês de referência').fill('2026-10')
      await generate.getByRole('checkbox', { name: 'Fisio executor' }).check()
      await generate.getByRole('checkbox', { name: insurer.name }).check()
      if (value !== 'ATTENDANCE') await generate.getByText(`O gatilho ${label} aguarda`, { exact: false }).waitFor()
      assert.equal(await generate.getByRole('button', { name: 'Gerar repasse', exact: true }).isEnabled(), value === 'ATTENDANCE')
    }
    assert.deepEqual(errors, [])
    console.log(`PASS repasses (${width}px): V1/V2, PDF/Excel, período, geração, destaque, histórico, impressão, transferência e exclusão.`)
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
