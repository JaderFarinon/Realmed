const assert = require('node:assert/strict')
const { chromium } = require('C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { prepare } = require('./verify-screen-pattern.cjs')

const plans = {
  assisted: { mode: 'REALMED_ASSISTED', action: 'OPEN_CENTRAL', actionLabel: 'Abrir Central de Guias', canAutoCorrect: false, summary: 'Completar a etapa.', steps: ['Abrir o tratamento.', 'Conferir os dados.'] },
  manual: { mode: 'MANUAL_STENCI', action: null, actionLabel: null, canAutoCorrect: false, summary: 'Corrigir no Stenci.', steps: ['Conferir a agenda.', 'Criar o novo atendimento.'] },
  schedule: { mode: 'REALMED_ASSISTED', action: 'SUGGEST_APPOINTMENT', actionLabel: 'Sugerir próximo horário', canAutoCorrect: true, summary: 'Criar o próximo horário.', steps: ['Consultar o histórico.', 'Confirmar o horário.'] },
}
const alerts = [
  { id: 'a', type: 'STENCI_EVALUATION_WITHOUT_TREATMENT', stage: 'assessment', severity: 'warning', patientName: 'Paciente Avaliação', title: 'Avaliação fora da Gestão', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T10:00:00Z', correction: plans.manual },
  { id: 'b', type: 'GUIDE_CENTER_OVERDUE', stage: 'preparation', severity: 'critical', processId: 1, patientName: 'Paciente Central', title: 'Central atrasada', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T10:00:00Z', correction: plans.assisted },
  { id: 'c', type: 'AUTHORIZATION_PENDING_OVERDUE', stage: 'ready', severity: 'critical', processId: 2, patientName: 'Paciente Liberação', title: 'Liberação pendente', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T10:00:00Z', correction: { ...plans.assisted, action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação' } },
  { id: 'd', type: 'AUTHORIZATION_RECOMMENDED_OVERDUE', stage: 'authorizing', severity: 'warning', processId: 3, patientName: 'Paciente Convênio', title: 'Prazo excedido', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T10:00:00Z', correction: { ...plans.assisted, mode: 'EXTERNAL_ASSISTED', action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação' } },
  { id: 'e', type: 'MISS_WITHOUT_REPLACEMENT', stage: 'attendance', severity: 'warning', patientName: 'Paciente Atendimento', title: 'Falta sem novo agendamento', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T10:00:00Z', responsibleUser: 'Recepção Stenci', responsibilityBasis: 'Usuário que lançou a falta no Stenci; a ausência da reposição não possui evento próprio', responsibilityAt: '2026-11-23T10:05:00Z', agendaReference: 'Agenda Fisioterapia', correction: plans.manual },
  { id: 'f', type: 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT', stage: 'attendance', severity: 'warning', appointmentId: 'a'.repeat(24), patientName: 'Paciente Remarcação', title: 'Remarcação sem novo agendamento', detail: 'Detalhe', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T11:00:00Z', responsibleUser: 'Recepção Stenci', responsibilityBasis: 'Usuário que lançou a remarcação no Stenci; a ausência do novo horário não possui evento próprio', responsibilityAt: '2026-11-23T12:05:00Z', agendaReference: 'Fisio Teste', evidence: { schedule: 'Agenda Fisioterapia' }, correction: plans.schedule },
  { id: 'h', type: 'FIT_IN_APPOINTMENT', stage: 'capacity', severity: 'warning', appointmentId: 'b'.repeat(24), patientName: 'Paciente Encaixe', title: 'Encaixe realizado', detail: 'O Stenci identificou este atendimento como encaixe temporário na agenda.', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T11:00:00Z', responsibleUser: 'Recepção Stenci', responsibilityBasis: 'Usuário que criou o encaixe no Stenci', responsibilityAt: '2026-11-23T10:05:00Z', agendaReference: 'Agenda Fisioterapia', evidence: { schedule: 'Agenda Fisioterapia', status: 'scheduled', explicitFitIn: true }, correction: plans.manual },
  { id: 'i', type: 'SESSION_OVER_CAPACITY', stage: 'capacity', severity: 'critical', patientName: '7 pacientes', title: 'Horário com mais de 6 pacientes', detail: 'A sessão de 11:00 possui 7 pacientes na mesma agenda.', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T11:00:00Z', agendaReference: 'Agenda Fisioterapia', evidence: { schedule: 'Agenda Fisioterapia', patientCount: 7, limit: 6, sessionStart: '11:00', sessionEnd: '11:45' }, correction: plans.manual },
]
const correctedAlerts = [
  { id: 'g', type: 'MISS_WITHOUT_REPLACEMENT', stage: 'attendance', lifecycleStatus: 'corrected', severity: 'warning', patientName: 'Paciente Corrigido', title: 'Falta com novo agendamento', detail: 'O histórico mostra um novo agendamento criado depois da falta.', evidenceDate: '2026-11-23', occurredAt: '2026-11-23T09:00:00Z', responsibleUser: 'Recepção Stenci', responsibilityBasis: 'Usuário que lançou a falta no Stenci; a ausência da reposição não possui evento próprio', responsibilityAt: '2026-11-23T09:05:00Z', agendaReference: 'Agenda Fisioterapia', correctedAt: '2026-11-23T10:10:00Z', correctionAppointmentAt: '2026-11-27T11:00:00Z', correctionSchedule: 'Agenda Fisioterapia', correctionProfessional: 'Fisio Teste', correction: plans.manual },
]

;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage(), errors = []
    page.on('pageerror', error => errors.push(error.message))
    await prepare(page)
    let auditRequests = 0, schedulingWrites = 0, suggestionRequests = 0
    await page.route('**/api/treatment-audit**', route => {
      const request = route.request(), url = request.url()
      if (url.includes('/suggestion')) { suggestionRequests++; const base = { alertType: 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT', sourceAppointmentId: 'a'.repeat(24), scheduleId: 'b'.repeat(24), scheduleName: 'Agenda Fisioterapia', professionalId: 'c'.repeat(24), professionalName: 'Fisio Teste', suggestedDate: '2026-11-25', preferredTime: '11:00', usualDays: [{ weekday: 'MON', label: 'segunda-feira', occurrences: 3 }, { weekday: 'WED', label: 'quarta-feira', occurrences: 3 }] }; return route.fulfill({ json: suggestionRequests === 1 ? { ...base, normalSlots: [{ scheduleId: base.scheduleId, professionalId: base.professionalId, startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:01', time: '11:00' }], fitIn: null } : { ...base, normalSlots: [], fitIn: { scheduleId: base.scheduleId, professionalId: base.professionalId, startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:00', time: '11:00' } } }) }
      if (request.method() === 'POST' && url.includes('/schedule')) { schedulingWrites++; return route.fulfill({ status: 201, json: { status: 'SUCCEEDED' } }) }
      auditRequests++; return route.fulfill({ json: { alerts, correctedAlerts, summary: { total: alerts.length, critical: 2, byWeek: [{ key: '2026-11-17', label: '2026-11-17', value: 6 }], byType: [{ key: 'MISS_WITHOUT_REPLACEMENT', label: 'Falta sem novo agendamento', value: 1 }], byStage: [{ key: 'attendance', label: 'attendance', value: 2 }], byResponsibleUser: [{ key: 'Recepção Stenci', label: 'Recepção Stenci', value: 1 }], byAgenda: [{ key: 'Agenda Fisioterapia', label: 'Agenda Fisioterapia', value: 2 }] }, coverage: { currentDays: 1, collectedDays: 1 }, limitations: [], period: { from: '2026-11-23', to: '2026-11-23', today: '2026-11-23', criterion: 'EVIDENCE_DATE' } } })
    })
    const origin = process.env.REALMED_UI_TEST_URL || 'http://127.0.0.1:5186'
    await page.goto(origin + '/central-de-guias/auditoria')
    await page.getByRole('tab', { name: /Aguardando Avaliação/ }).waitFor()
    assert.equal(await page.getByRole('tab').count(), 7)
    assert.equal(await page.getByLabel('Data inicial').inputValue(), '2026-11-23')
    assert.equal(await page.getByLabel('Data final').inputValue(), '2026-11-23')
    assert.equal(await page.locator('.list-table tbody tr[aria-selected]').count(), 1)
    assert.ok((await page.locator('.list-table').innerText()).includes('Paciente Avaliação'))
    assert.equal(await page.getByRole('button', { name: 'Corrigir', exact: true }).isDisabled(), true)
    await page.getByRole('tab', { name: /Aguardando Central de Guias/ }).click()
    assert.ok((await page.locator('.list-table').innerText()).includes('Paciente Central'))
    assert.equal((await page.locator('.list-table').innerText()).includes('Paciente Avaliação'), false)
    await page.locator('.list-table tbody tr').filter({ hasText: 'Paciente Central' }).click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    assert.ok((await dialog.innerText()).includes('Assistida pelo Realmed'))
    assert.ok((await dialog.innerText()).includes('A correção exige ação humana'))
    assert.equal(await dialog.getByRole('button', { name: 'Abrir Central de Guias', exact: true }).count(), 1)
    await dialog.locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.getByRole('tab', { name: /Em Atendimento/ }).click()
    assert.ok((await page.locator('.list-table').innerText()).includes('Recepção Stenci'))
    assert.ok((await page.locator('.list-table').innerText()).includes('Agenda Fisioterapia'))
    await page.locator('.list-table tbody tr').filter({ hasText: 'Paciente Atendimento' }).click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    assert.ok((await page.getByRole('dialog').innerText()).includes('Manual no Stenci'))
    assert.ok((await page.getByRole('dialog').innerText()).includes('ausência da reposição não possui evento próprio'))
    assert.equal(await page.getByRole('dialog').getByRole('button', { name: /Abrir/ }).count(), 0)
    assert.equal(await page.getByText('Indicadores de auditoria').count(), 0)
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.locator('.list-table tbody tr').filter({ hasText: 'Paciente Remarcação' }).click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    const rescheduleDialogText = await page.getByRole('dialog').innerText()
    assert.ok(rescheduleDialogText.includes('Agenda no Stenci: Agenda Fisioterapia'))
    assert.ok(rescheduleDialogText.includes('Profissional de referência: Fisio Teste'))
    assert.match(rescheduleDialogText, /Atendimento que foi remarcado: 23\/11\/2026,? 08:00/)
    assert.match(rescheduleDialogText, /Remarcação lançada em: 23\/11\/2026,? 09:05/)
    await page.getByRole('dialog').getByRole('button', { name: 'Sugerir próximo horário', exact: true }).click()
    await page.getByText('Próxima data sugerida:', { exact: false }).waitFor()
    assert.ok((await page.getByRole('dialog').innerText()).includes('25/11/2026'))
    await page.getByLabel('Horário normal disponível').selectOption('2026-11-25T11:00')
    await page.getByText(/Confirmo a data/).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Criar agendamento', exact: true }).click()
    await page.waitForTimeout(50)
    assert.equal(schedulingWrites, 1)
    await page.locator('.list-table tbody tr').filter({ hasText: 'Paciente Remarcação' }).click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sugerir próximo horário', exact: true }).click()
    await page.getByText('Profissional lotado nessa data', { exact: true }).waitFor()
    await page.getByText(/Confirmo a data/).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Criar encaixe', exact: true }).click()
    await page.waitForTimeout(50)
    assert.equal(schedulingWrites, 2)
    await page.getByRole('tab', { name: /Agenda e Encaixes/ }).click()
    const capacityText = await page.locator('.list-table').innerText()
    assert.ok(capacityText.includes('Paciente Encaixe'))
    assert.ok(capacityText.includes('Horário com mais de 6 pacientes'))
    await page.locator('.list-table tbody tr').filter({ hasText: '7 pacientes' }).click()
    await page.getByRole('button', { name: 'Corrigir', exact: true }).click()
    const capacityDialog = await page.getByRole('dialog').innerText()
    assert.ok(capacityDialog.includes('Capacidade da agenda'))
    assert.ok(capacityDialog.includes('11:00–11:45 · 7 pacientes (limite 6)'))
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.getByRole('tab', { name: /Corrigidos/ }).click()
    assert.ok((await page.locator('.list-table').innerText()).includes('Paciente Corrigido'))
    assert.ok((await page.locator('.list-table').innerText()).includes('23/11/2026'))
    await page.locator('.list-table tbody tr').filter({ hasText: 'Paciente Corrigido' }).click()
    await page.getByRole('button', { name: 'Ver correção', exact: true }).click()
    const correctedText = await page.getByRole('dialog').innerText()
    assert.ok(correctedText.includes('Novo agendamento encontrado no histórico'))
    assert.match(correctedText, /Data do novo atendimento: 27\/11\/2026,? 08:00/)
    assert.ok(correctedText.includes('Agenda: Agenda Fisioterapia'))
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.locator('summary').filter({ hasText: 'Filtros' }).click()
    await page.getByLabel('Data inicial').fill('2026-11-01')
    await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
    await page.waitForTimeout(200)
    assert.equal(auditRequests, 4)
    await page.goto(origin + '/dashboard')
    await page.getByRole('tab', { name: 'Auditoria', exact: true }).click()
    await page.getByText('Alertas no período', { exact: true }).waitFor()
    await page.getByText('Por usuário responsável', { exact: true }).waitFor()
    await page.getByText('Por agenda de referência', { exact: true }).waitFor()
    await page.getByRole('button', { name: /Alertas no período/ }).click()
    await page.getByRole('dialog').waitFor()
    assert.ok((await page.getByRole('dialog').innerText()).includes('Paciente Avaliação'))
    assert.ok((await page.getByRole('dialog').innerText()).includes('Paciente Atendimento'))
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.getByRole('button', { name: /Críticos no período/ }).click()
    assert.ok((await page.getByRole('dialog').innerText()).includes('Paciente Central'))
    assert.equal((await page.getByRole('dialog').innerText()).includes('Paciente Atendimento'), false)
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    await page.getByRole('button', { name: 'Falta sem novo agendamento: 1 pendência(s)' }).click()
    assert.ok((await page.getByRole('dialog').innerText()).includes('Paciente Atendimento'))
    assert.equal((await page.getByRole('dialog').innerText()).includes('Paciente Central'), false)
    await page.getByRole('dialog').locator('footer').getByRole('button', { name: 'Fechar', exact: true }).click()
    assert.equal(await page.getByLabel('Data inicial').inputValue(), '2026-11-23')
    assert.equal(await page.getByLabel('Data final').inputValue(), '2026-11-23')
    assert.deepEqual(errors, [])
    console.log('PASS: audit separates Stenci actors/agendas and opens matching pending lists from dashboard cards and chart classifications.')
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
