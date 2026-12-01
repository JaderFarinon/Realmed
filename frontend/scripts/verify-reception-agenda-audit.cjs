const assert = require('node:assert/strict')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT ||
  'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186'

const row = { id: 'appointment-1', date: '2026-12-08', startAt: '2026-12-08T09:15', scheduleName: 'Agenda Teste' }
const alert = {
  key: 'missing-1', patientName: 'Paciente Teste', detail: 'Falta 1 sessão', row, type: 'BALANCE',
  anchorId: row.id, action: 'REPLACE', balance: { target: 10, finished: 6, reserved: 3, deficit: 1, excess: 0, problems: [] },
}
const coverage = { today: '2026-11-27', through: '2027-02-24', futureCovered: 90, futureDays: 90, historyCovered: 121, historicalDays: 121, complete: true }
const automatic = { ...alert, key: 'automatic-1', type: 'AUTOMATIC', patientName: 'Paciente Reposição', automaticPlan: {
  evaluationAt: '2026-11-04T09:00', unfinishedDays: 1,
  markMissed: ['2026-11-10T09:00'], replacements: 1, projected: ['2026-12-14T09:15'],
} }
const blocked = { ...automatic, key: 'automatic-2', anchorId: 'blocked-appt', action: null, patientName: 'Paciente Conferência', automaticIssue: 'O Stenci retornou uma divergência no horário anterior.' }
const unverified = { ...automatic, key: 'automatic-3', anchorId: 'unverified-appt', patientName: 'Paciente Sem Vagas' }
const resolved = { ...automatic, key: 'automatic-4', anchorId: 'resolved-appt', patientName: 'Paciente Corrigido Manualmente' }
const guideReview = { ...blocked, key: 'guide-review', type: 'REVIEW', action: 'GUIDE', detail: 'Conferir qual guia corresponde a esta série.',
  candidates: [{ id: 42, number: 1, date: '2026-11-08', authorizedSessions: 10 }] }
const previous = { ...row, id: 'previous', date: coverage.today, startAt: coverage.today + 'T08:10', arrived: true }
const past = { key: 'past:previous', patientName: 'Paciente Anterior', detail: 'Horário passado ainda agendado.', row: previous, type: 'PAST', anchorId: previous.id, action: 'STATUS' }

async function verifyPagination(browser) {
  const viewport = { width: 1620, height: 900 }
  const page = await browser.newPage({ viewport })
  try {
    await page.addInitScript(() => localStorage.setItem('token', 'reception-pagination-test'))
    const pastRows = Array.from({ length: 60 }, (_, index) => ({ ...past, key: `past-${index}`,
      patientName: `Horário passado ${index + 1}`, action: null }))
    const tallRows = pastRows.map((_, index) => ({ ...blocked, key: `automatic-${index}`,
      anchorId: `automatic-anchor-${index}`, patientName: `Correção automática ${index + 1}` }))
    const requestedSizes = []
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: 1, name: 'Recepção', role: 'user',
        permissionsEnabled: true, permissions: [{ moduleKey: 'reception_audit', canView: true, canEdit: true }] } } })
      if (url.pathname === '/api/reception-audit') return route.fulfill({ json: { coverage, patients: 60, applicationEnabled: true,
        configuration: { minimum: 3, waitingHours: 48 }, alerts: [...tallRows, ...pastRows] } })
      if (url.pathname === '/api/reception-audit/appointments') {
        const pageSize = Number(url.searchParams.get('page_size')), pageNumber = Number(url.searchParams.get('page'))
        requestedSizes.push(pageSize)
        return route.fulfill({ json: { items: pastRows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
          .map(row => ({ ...row, type: 'APPOINTMENT', detail: 'scheduled' })), total: pastRows.length, page: pageNumber } })
      }
      return route.fulfill({ json: { items: [] } })
    })
    const automaticTab = page.getByRole('button', { name: /^Correção automática \(/ })
    const pastTab = page.getByRole('button', { name: /^Horários passados \(/ })
    const fitRows = async () => {
      const result = await page.waitForFunction(() => {
        const table = document.querySelector('.list-table-viewport')
        const header = table?.querySelector('thead')?.getBoundingClientRect()
        const rows = [...(table?.querySelectorAll('tbody tr[aria-selected]') || [])]
        if (!header || !rows.length) return false
        const tallest = Math.max(...rows.map(row => row.getBoundingClientRect().height))
        const capacity = Math.floor((table.clientHeight - header.height - 2) / tallest)
        return rows.length === capacity && rows.at(-1).getBoundingClientRect().bottom <= table.getBoundingClientRect().bottom + 2
          ? capacity : false
      }, null, { timeout: 5000 })
      return result.jsonValue()
    }
    await page.goto(origin + '/recepcao/auditoria')
    await automaticTab.click()
    const tallCapacity = await fitRows()
    await pastTab.click()
    const pastCapacity = await fitRows()
    assert.ok(pastCapacity > tallCapacity, 'A aba de horários passados deve usar as alturas das suas próprias linhas')
    await page.getByRole('button', { name: 'Próxima página', exact: true }).click()
    await page.getByRole('cell', { name: `Horário passado ${pastCapacity + 1}`, exact: true }).waitFor()
    await page.setViewportSize({ width: 1480, height: 780 })
    assert.ok(await fitRows() < pastCapacity)
    await page.setViewportSize(viewport)
    assert.equal(await fitRows(), pastCapacity)
    await automaticTab.click()
    assert.equal(await fitRows(), tallCapacity)
    await pastTab.click()
    assert.equal(await fitRows(), pastCapacity)
    await page.getByRole('button', { name: /^Atendimentos/ }).click()
    const pagedCapacity = await fitRows()
    assert.equal(requestedSizes[0], pastCapacity, 'A consulta ao entrar na aba deve usar a capacidade já calculada')
    assert.equal(requestedSizes.at(-1), pagedCapacity)
    assert.ok(requestedSizes.length <= 2)
    console.log('PASS paginação da recepção: capacidade por aba, página seguinte, alteração de tamanho da janela e consulta paginada.')
  } finally { await page.close() }
}

async function verify() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.REALMED_BROWSER_EXECUTABLE ? { executablePath: process.env.REALMED_BROWSER_EXECUTABLE } : {}),
  })
  try {
    const width = Number(process.env.REALMED_RECEPTION_TEST_WIDTH || 390)
    if (width >= 768) await verifyPagination(browser)
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    await page.addInitScript(() => localStorage.setItem('token', 'reception-test-only'))
    let proposalCalls = 0, applyCalls = 0, results = 0, batchCalls = 0, batchReads = 0, liveCalls = 0, batchDone = false, editedStatus = false
    let auditedAnchors = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname
      const send = (json, status = 200) => route.fulfill({ json, status })
      if (pathname === '/api/auth/me') return send({ user: { id: 1, name: 'Recepcionista Teste', role: 'user',
        permissionsEnabled: true, permissions: [{ moduleKey: 'reception_audit', canView: true, canEdit: true }] } })
      if (pathname === '/api/reception-audit') return send({ coverage, patients: 1, applicationEnabled: true,
        configuration: { minimum: 3, waitingHours: 48 }, alerts: [...(results ? [] : [alert]), resolved, blocked, ...(batchDone ? [] : [automatic]), unverified, guideReview, past] })
      if (pathname === '/api/reception-audit/appointments') return send({
        items: [{ ...past, type: 'APPOINTMENT', detail: editedStatus ? 'finished' : 'scheduled', action: editedStatus ? null : 'STATUS' }], total: 1, page: 1,
      })
      if (pathname === '/api/reception-audit/finalized-issues') return send({
        items: [{ key: 'finalized-test', type: 'FINALIZED', patientName: 'Paciente Pendência Finalizada', anchorId: null, action: null, row,
          detail: 'Procedimento fora do cadastro do convênio · Registro da evolução não confirmado',
          finalized: { issues: ['Procedimento fora do cadastro do convênio', 'Registro da evolução não confirmado'],
            recordedCodes: ['ABC123', 'XYZ999'], invalidCodes: ['XYZ999'], insuranceName: 'Convênio teste' } }], total: 1, page: 1,
      })
      if (pathname.endsWith('/history')) return send({ items: [] })
      const series = { seriesKnown: true, complete: true, hasExpenses: true, insuranceName: 'Convênio teste', items: [
        { ...row, id: 'evaluation', startAt: '2026-11-04T09:00', position: null, evaluation: true, status: 'finished' },
        { ...row, id: 'finished', startAt: '2026-11-06T09:00', position: 1, status: 'finished' },
        { ...row, id: 'missed', startAt: '2026-11-08T09:00', position: 2, status: 'missed' },
        { ...row, id: 'overdue', startAt: '2026-11-10T09:00', position: 3, status: 'scheduled', overdue: true, provisionalMiss: true },
        { ...row, id: 'future', position: 4, status: 'scheduled', selected: true },
      ] }
      if (pathname.endsWith('/series')) {
        if (new URL(request.url()).searchParams.get('live') !== 'automatic') return send(series)
        liveCalls++
        if (pathname.includes(resolved.anchorId)) return send({ candidate: false, changed: true, series,
          balance: { ...alert.balance, deficit: 0 }, issue: 'A série atual já não atende aos critérios da correção automática.' })
        if (pathname.includes(blocked.anchorId)) return send({ candidate: true, changed: false, series, balance: alert.balance,
          plan: automatic.automaticPlan, issue: blocked.automaticIssue })
        return send({ candidate: true, changed: true, series, balance: alert.balance, plan: automatic.automaticPlan,
          rows: [{ startAt: '2026-12-14T09:15' }], issue: null })
      }
      const stamp = '2026-11-27T19:00:12.000Z'
      const checking = { patientName: automatic.patientName, scheduleName: row.scheduleName, phase: 'SLOTS', position: 1,
        startedAt: '2026-11-27T19:00:00.000Z', updatedAt: stamp, progress: { date: '2026-12-14', index: 1, total: 6, found: 0, needed: 1 } }
      const validation = { checking: null, entries: [
        { anchorId: automatic.anchorId, patientName: automatic.patientName, position: 1, phase: 'PROPOSAL', outcome: 'INCLUDED', replacements: 1 },
        { anchorId: unverified.anchorId, patientName: unverified.patientName, position: 2, phase: 'SLOTS', outcome: 'EXCLUDED', detail: 'Sem vagas suficientes.' },
      ].filter(entry => auditedAnchors.includes(entry.anchorId)) }
      const batch = { id: 'fake-batch', total: auditedAnchors.length, prepared: auditedAnchors.length, processed: 0, applied: 0, checkedAt: stamp, validation,
        skipped: [{ anchorId: unverified.anchorId, patientName: unverified.patientName, detail: 'Sem vagas suficientes.',
          code: 'RECEPTION_FIT_IN_REVIEW', fitIns: [{ startDate: '2026-12-16T09:15' }] }], items: [{
        anchorId: automatic.anchorId, appointment: automatic.row, patientName: automatic.patientName, scheduleName: row.scheduleName, result: null, preservesExpenses: true,
        rows: [{ ...row, id: 'replica-first', startAt: '2026-12-14T09:15', after: 'scheduled' },
          { ...row, id: 'replica-second', startAt: '2026-12-16T09:15', after: 'scheduled' }],
      }] }
      if (pathname === '/api/reception-audit/batches') {
        batchCalls++
        const input = request.postDataJSON()
        assert.equal(input.execute, true)
        auditedAnchors = input.anchorIds
        const expected = [blocked, blocked, automatic, unverified, unverified][batchCalls - 1]
        assert.deepEqual(auditedAnchors, [expected?.anchorId])
        if (expected === blocked) return send({ ...batch, status: 'EMPTY', items: [],
          skipped: [{ anchorId: blocked.anchorId, patientName: blocked.patientName, detail: blocked.automaticIssue }] }, 202)
        if (expected === unverified) return send({ ...batch, status: 'EMPTY', items: [] }, 202)
        return send({ ...batch, total: auditedAnchors.length, status: 'PENDING', prepared: 0, items: [], skipped: [], validation: { checking, entries: [] } }, 202)
      }
      if (pathname === '/api/reception-audit/batches/fake-batch/apply') {
        throw new Error('A correção direta não deve chamar um segundo endpoint de aceite.')
      }
      if (pathname === '/api/reception-audit/batches/fake-batch') {
        if (++batchReads === 1) return send({ ...batch, status: 'PENDING', skipped: [] })
        if (batchReads === 2) return send({ ...batch, status: 'PENDING', applied: 1, skipped: [],
          items: batch.items.map(item => ({ ...item, confirmed: 1, slotReceipts: ['CONFIRMED', 'PENDING'] })) })
        if (batchReads === 3) return send({ ...batch, status: 'UNCERTAIN', applied: 1, skipped: [],
          items: batch.items.map(item => ({ ...item, confirmed: 1, slotReceipts: ['CONFIRMED', 'PENDING'] })) })
        batchDone = true
        return send({ ...batch, status: 'PARTIAL', processed: 1, applied: 1, skipped: [],
          items: batch.items.map(item => ({ ...item, result: { status: 'PARTIAL', applied: 1, markedMissed: 1, detail: 'Confira a segunda vaga no Stenci.' } })) })
      }
      if (pathname === '/api/reception-audit/proposals') {
        if (request.postDataJSON().action === 'STATUS') {
          assert.equal(request.postDataJSON().appointmentId, previous.id)
          assert.equal(request.postDataJSON().status, 'finished')
          return send({ id: 'previous-proposal', action: 'STATUS', rows: [{ ...previous, before: 'scheduled', after: 'finished' }] }, 201)
        }
        assert.equal(request.postDataJSON().action, 'REPLACE')
        proposalCalls++
        return send({ id: 'test-proposal', action: 'REPLACE', target: 10, finished: 6, reserved: 3,
          rows: [{ ...row, startAt: '2026-12-11T09:15', after: 'scheduled' }] }, 201)
      }
      if (pathname === '/api/reception-audit/proposals/test-proposal/apply') {
        assert.deepEqual(request.postDataJSON(), { confirmed: true })
        applyCalls++
        return send({ status: 'PENDING' }, 202)
      }
      if (pathname === '/api/reception-audit/proposals/test-proposal/result') {
        results++
        return send({ status: 'SUCCEEDED', applied: 1, intended: 1 })
      }
      if (pathname === '/api/reception-audit/proposals/previous-proposal/apply') {
        assert.deepEqual(request.postDataJSON(), { confirmed: true })
        editedStatus = true
        return send({ status: 'SUCCEEDED', applied: 1, intended: 1 })
      }
      return send({ items: [] })
    })
    await page.goto(origin + '/recepcao/auditoria')
    await page.getByRole('heading', { name: 'Auditoria da Agenda' }).waitFor()
    await page.getByRole('button', { name: 'Saldo de sessões (1)' }).click()
    await page.getByRole('cell', { name: 'Paciente Teste', exact: true }).click()
    await page.getByRole('button', { name: 'Conferir pendência', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Propor reposições' }).click()
    await dialog.getByText(/11\/12\/2026/).waitFor()
    assert.equal(proposalCalls, 1)
    assert.equal(applyCalls, 0)
    assert.equal(await dialog.getByRole('button', { name: 'Aceitar e aplicar' }).isDisabled(), true)
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: 'Aceitar e aplicar' }).click()
    await page.getByText('Correção aplicada e conferida.').waitFor()
    await page.getByRole('button', { name: 'Saldo de sessões (0)' }).waitFor()
    assert.equal(applyCalls, 1)
    assert.equal(results, 1)
    await page.getByRole('button', { name: 'Conferir séries e guias (1)' }).click()
    await page.getByRole('cell', { name: blocked.patientName, exact: true }).click()
    await page.getByRole('button', { name: 'Conferir pendência', exact: true }).click()
    const review = page.getByRole('dialog', { name: 'Detalhes da agenda' })
    await review.getByRole('heading', { name: 'Sessões da série' }).waitFor()
    await review.getByRole('cell', { name: /Avaliação/ }).waitFor()
    await review.getByText('Sessão 4').waitFor()
    await review.getByText('Conta como falta', { exact: true }).waitFor()
    await review.getByRole('heading', { name: 'Problemas encontrados' }).waitFor()
    await review.getByRole('heading', { name: 'Sugestão de correção' }).waitFor()
    await review.getByText(/Vincule a guia correspondente/).waitFor()
    assert.equal(await review.getByRole('button', { name: 'Propor reposições' }).count(), 0)
    assert.equal(await review.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 2), true)
    if (process.env.REALMED_RECEPTION_QA_SCREENSHOT) await page.screenshot({ path: process.env.REALMED_RECEPTION_QA_SCREENSHOT })
    await review.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: /^Correção automática/ }).click()
    await page.getByRole('button', { name: 'Correção automática (4)' }).waitFor()
    assert.equal(batchCalls, 0, 'Entering the tab must not trigger the live scan')
    const automaticSummary = page.getByRole('dialog', { name: 'Detalhes da agenda' })
    const batchDialog = page.getByRole('dialog', { name: 'Correção automática em lote' })
    await page.getByRole('cell', { name: blocked.patientName, exact: true }).click()
    await page.getByText(`Correção bloqueada. ${blocked.automaticIssue}`).waitFor()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    await batchDialog.getByText(blocked.automaticIssue, { exact: true }).waitFor()
    await batchDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: 'Ver resumo' }).click()
    await automaticSummary.getByText(blocked.automaticIssue, { exact: true }).waitFor()
    await automaticSummary.getByText('Série conferida no Stenci.').waitFor()
    assert.equal(await automaticSummary.getByRole('button', { name: 'Conferir guia' }).count(), 0)
    await automaticSummary.getByRole('button', { name: 'Corrigir', exact: true }).click()
    await batchDialog.getByText(blocked.automaticIssue, { exact: true }).waitFor()
    await batchDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('cell', { name: resolved.patientName, exact: true }).click()
    assert.equal(liveCalls, 1)
    assert.equal(batchCalls, 2)
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.getByRole('button', { name: 'Ver resumo' }).click()
    await automaticSummary.getByText('Dados atualizados pelo Stenci. A série saiu da fila de candidatas.').waitFor()
    await automaticSummary.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    assert.equal(await page.getByRole('cell', { name: resolved.patientName, exact: true }).count(), 0)
    await page.getByRole('cell', { name: automatic.patientName, exact: true }).click()
    await page.getByRole('button', { name: 'Ver resumo' }).click()
    await automaticSummary.getByRole('heading', { name: 'Plano de correção' }).waitFor()
    await automaticSummary.getByRole('heading', { name: 'Problemas encontrados' }).waitFor()
    await automaticSummary.getByText(/O Stenci trouxe dados atualizados/).waitFor()
    await automaticSummary.getByText(/Vagas normais encontradas:.*14\/12\/2026/).waitFor()
    assert.equal(batchCalls, 2)
    await automaticSummary.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    await batchDialog.getByText('2 vagas planejadas', { exact: true }).waitFor()
    assert.equal(await batchDialog.getByText('Confirmada no Stenci', { exact: false }).count(), 0)
    await batchDialog.getByRole('button', { name: 'Consultar situação' }).click()
    await batchDialog.getByRole('listitem').filter({ hasText: /14\/12\/2026.*Confirmada no Stenci/ }).waitFor()
    await batchDialog.getByRole('listitem').filter({ hasText: /16\/12\/2026.*Em processamento/ }).waitFor()
    await batchDialog.getByText(/A execução foi interrompida/).waitFor()
    await batchDialog.getByRole('listitem').filter({ hasText: /16\/12\/2026.*Pendente de confirmação no Stenci/ }).waitFor()
    await batchDialog.getByRole('button', { name: 'Consultar situação' }).click()
    await batchDialog.getByText('1 de 2 reposições confirmadas no Stenci.').waitFor()
    await batchDialog.getByRole('listitem').filter({ hasText: /14\/12\/2026.*Confirmada no Stenci/ }).waitFor()
    await batchDialog.getByRole('listitem').filter({ hasText: /16\/12\/2026.*Sem confirmação/ }).waitFor()
    await batchDialog.getByText('Confira a segunda vaga no Stenci.').waitFor()
    await batchDialog.getByText('Procedimentos, quantidades e valores conferidos no Stenci.').waitFor()
    assert.equal(await batchDialog.getByRole('checkbox').count(), 0)
    await batchDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: 'Ver resultado da correção' }).waitFor()
    await page.getByRole('cell', { name: automatic.patientName, exact: true }).waitFor({ state: 'hidden' })
    await page.getByRole('cell', { name: unverified.patientName, exact: true }).click()
    await page.getByRole('button', { name: 'Ver resumo' }).click()
    await automaticSummary.getByRole('button', { name: 'Corrigir', exact: true }).click()
    await batchDialog.getByText('Sem vagas suficientes.').waitFor()
    await batchDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: 'Corrigir todos' }).click()
    await batchDialog.getByText('Sem vagas suficientes.').waitFor()
    await batchDialog.getByText(/Possíveis encaixes:.*16\/12\/2026/).waitFor()
    await batchDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('cell', { name: unverified.patientName, exact: true }).waitFor()
    assert.equal(batchCalls, 5)
    assert.equal(liveCalls, 4)
    await page.getByRole('button', { name: /Horários passados/ }).click()
    await page.getByRole('row', { name: /Paciente Anterior/ }).click()
    const statusDialog = page.getByRole('dialog', { name: 'Corrigir status do atendimento' })
    await statusDialog.waitFor()
    assert.equal(await statusDialog.locator('option[value=missed]').count(), 0)
    await statusDialog.getByRole('button', { name: 'Fechar', exact: true }).last().click()
    await page.getByRole('button', { name: /^Atendimentos/ }).click()
    await page.getByRole('row', { name: /Paciente Anterior/ }).click()
    await statusDialog.getByLabel('Situação conferida').selectOption('finished')
    await statusDialog.getByLabel('Motivo da correção').fill('Presença conferida')
    await statusDialog.getByRole('button', { name: 'Ver proposta' }).click()
    const statusPlan = page.getByRole('dialog', { name: 'Proposta de correção' })
    assert.equal(await statusPlan.getByRole('button', { name: 'Aceitar e aplicar' }).isDisabled(), true)
    await statusPlan.getByRole('checkbox').check()
    await statusPlan.getByRole('button', { name: 'Aceitar e aplicar' }).click()
    await page.getByRole('row', { name: /Paciente Anterior.*Finalizado/ }).waitFor()
    assert.equal(editedStatus, true)
    await page.getByRole('button', { name: /^Finalizados com pendências/ }).click()
    await page.getByRole('button', { name: 'Finalizados com pendências (1)' }).waitFor()
    await page.getByRole('row', { name: /Paciente Pendência Finalizada/ }).click()
    await page.getByRole('button', { name: 'Conferir pendência' }).click()
    const finalized = page.getByRole('dialog', { name: 'Conferir pendência' })
    await finalized.getByText('Fora dos códigos ativos em Cadastros → Convênios: XYZ999').waitFor()
    await finalized.getByText('Registro da evolução não confirmado', { exact: true }).waitFor()
    assert.equal(await finalized.getByRole('button', { name: /Corrigir|aplicar/i }).count(), 0)
    assert.deepEqual(errors, [])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
    console.log(`PASS recepção (${width}px): seleção, resumo ao vivo, correção direta, alerta de encaixe e aceite das ações assistidas.`)
  } finally { await browser.close() }
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
