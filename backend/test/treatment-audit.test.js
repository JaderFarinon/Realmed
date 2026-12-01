const test = require('node:test')
const assert = require('node:assert/strict')
const { analyze, summarize, correctionPlan, resolvePeriod, applyAppointmentAuditActors, reconcileAppointmentChecks } = require('../services/treatmentAudit')
const { buildContext, validateSelection } = require('../services/treatmentAuditScheduling')

const now = new Date('2026-11-23T15:00:00.000Z')
const base = {
  processes: [], coverage: [{ service_date: '2026-11-24', last_success_at: '2026-11-23T12:00:00Z', status: 'COMPLETE' }],
  deadlines: [], scheduleOwners: [{ schedule_id: 'agenda', professional_name: 'Fisio vinculado' }], now,
}
const appointment = (id, status, date, extra = {}) => ({ external_id: id, patient_external_id: 'patient', patient_name: 'Paciente', status,
  service_date: date.slice(0, 10), start_at: date, schedule_id: 'agenda', schedule_name: 'Agenda', is_session: true, is_evaluation: false, ...extra })

test('flags only evidence-backed operational delays and keeps the Stenci event limitation explicit', () => {
  const result = analyze({ ...base, processes: [
    { id: 1, stage: 'preparation', patient_name: 'A', evaluation_completed_at: '2026-11-20T10:00:00Z' },
    { id: 2, stage: 'ready', patient_name: 'B', central_completed_at: '2026-11-21T10:00:00Z' },
  ] })
  assert.ok(result.alerts.some(row => row.type === 'GUIDE_CENTER_OVERDUE'))
  assert.ok(result.alerts.some(row => row.type === 'AUTHORIZATION_PENDING_OVERDUE'))
  assert.ok(result.limitations.some(text => /auditoria individual/.test(text)))
})

test('flags explicit Stenci fit-ins and sessions with more than six patients', () => {
  const starts = ['08:00', '08:00', '08:01', '08:02', '08:03', '08:04', '08:05']
  const appointments = starts.map((time, index) => appointment(`capacity-${index}`, 'scheduled', `2026-11-23T${time}:00-03:00`, {
    patient_external_id: `patient-${index}`,
    patient_name: `Paciente ${index}`,
    is_fit_in: index === 1,
    schedule_memberships: JSON.stringify([{ id: 'agenda', name: 'Agenda' }]),
  }))
  const capacitySnapshots = [{
    service_date: '2026-11-23', schedule_id: 'agenda', schedule_name: 'Agenda',
    slots: JSON.stringify(['08:00', '08:01', '08:02', '08:03', '08:04', '08:05'].map(time => `2026-11-23T${time}:00-03:00`)),
  }]
  const result = analyze({ ...base, appointments, capacitySnapshots })
  const fitIn = result.alerts.find(row => row.type === 'FIT_IN_APPOINTMENT')
  const over = result.alerts.find(row => row.type === 'SESSION_OVER_CAPACITY')
  assert.equal(fitIn.patientName, 'Paciente 1')
  assert.equal(fitIn.stage, 'capacity')
  assert.equal(over.evidence.patientCount, 7)
  assert.equal(over.evidence.limit, 6)
  assert.equal(over.agendaReference, 'Fisio vinculado')
  applyAppointmentAuditActors([fitIn, over], new Map([[fitIn.appointmentId, { events: [{ type: 'status', value: 'scheduled', at: '2026-11-23T10:00:00Z', by: { id: 'u1', name: 'Recepção' } }] }]]))
  assert.equal(fitIn.responsibleUser, 'Recepção')
  assert.equal(correctionPlan(over).mode, 'MANUAL_STENCI')
})

test('misses and reschedules use creation time in patient history and move to corrected only for a new compatible appointment', () => {
  const result = analyze({ ...base, appointments: [
    appointment('miss', 'missed', '2026-11-10T10:00:00Z', { bundle_current: 3, bundle_total: 10 }),
    appointment('rescheduled', 'rescheduled', '2026-11-11T10:00:00Z'),
  ] })
  assert.equal(result.appointmentChecks.length, 2)
  const services = [{ type: 'session', code: '50000001' }]
  const histories = new Map([['patient', { collectedAt: now, items: [
    { appointmentId: 'miss', patientId: 'patient', status: 'missed', startDate: '2026-11-10T10:00:00Z', updatedAt: '2026-11-10T10:05:00Z', scheduleId: 'agenda', services },
    { appointmentId: 'rescheduled', patientId: 'patient', status: 'rescheduled', startDate: '2026-11-11T10:00:00Z', updatedAt: '2026-11-11T10:05:00Z', scheduleId: 'agenda', services },
    { appointmentId: 'old-future', patientId: 'patient', status: 'confirmed', startDate: '2026-11-25T10:00:00Z', createdAt: '2026-11-01T10:00:00Z', scheduleId: 'agenda', services },
    { appointmentId: 'new-miss', patientId: 'patient', status: 'scheduled', startDate: '2026-11-26T10:00:00Z', createdAt: '2026-11-10T10:06:00Z', scheduleId: 'agenda', services },
  ] }]])
  const firstPass = reconcileAppointmentChecks(result.appointmentChecks, histories)
  assert.equal(firstPass.corrected.length, 1, 'one new appointment cannot correct two occurrences')
  assert.equal(firstPass.corrected[0].type, 'MISS_WITHOUT_REPLACEMENT')
  assert.equal(firstPass.corrected[0].correctionAppointmentId, 'new-miss')
  assert.equal(firstPass.open[0].type, 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT')
  histories.get('patient').items.push({ appointmentId: 'new-reschedule', patientId: 'patient', status: 'confirmed', startDate: '2026-11-27T10:00:00Z', createdAt: '2026-11-11T10:07:00Z', scheduleId: 'agenda', services })
  const fixed = reconcileAppointmentChecks(result.appointmentChecks, histories)
  assert.equal(fixed.open.length, 0)
  assert.equal(fixed.corrected.length, 2)
})

test('flags a finalized session after a 30-day gap and an unconfirmed appointment only with fresh day-before coverage', () => {
  const result = analyze({ ...base, appointments: [
    appointment('old', 'finished', '2026-10-01T10:00:00Z'),
    appointment('gap', 'finished', '2026-11-10T10:00:00Z'),
    appointment('tomorrow', 'scheduled', '2026-11-24T10:00:00Z'),
  ] })
  assert.ok(result.alerts.some(row => row.type === 'SESSION_AFTER_30_DAY_GAP'))
  assert.equal(result.alerts.some(row => row.type === 'TREATMENT_WITHOUT_AUTHORIZATION'), false, 'agenda without one explicit open Realmed cycle is not proof of missing authorization')
  assert.ok(result.alerts.some(row => row.type === 'UNCONFIRMED_DAY_BEFORE'))
  const stale = analyze({ ...base, coverage: [], appointments: [appointment('tomorrow', 'scheduled', '2026-11-24T10:00:00Z')] })
  assert.equal(stale.alerts.some(row => row.type === 'UNCONFIRMED_DAY_BEFORE'), false)
})

test('evaluation outside management is limited to the recent operational window', () => {
  const recent = appointment('evaluation-recent', 'finished', '2026-11-22T10:00:00Z', { is_session: false, is_evaluation: true })
  const old = appointment('evaluation-old', 'finished', '2026-10-01T10:00:00Z', { is_session: false, is_evaluation: true })
  const result = analyze({ ...base, appointments: [recent, old] })
  assert.ok(result.alerts.some(row => row.appointmentId === recent.external_id && row.type === 'STENCI_EVALUATION_WITHOUT_TREATMENT'))
  assert.equal(result.alerts.some(row => row.appointmentId === old.external_id), false)
})

test('authorization uses configured recommended and maximum deadlines and weekly summary is deterministic', () => {
  const result = analyze({ ...base, deadlines: [{ authorization_item_id: 7, requested_at: '2026-11-10', process_id: 1, patient_name: 'Paciente',
    procedure_description: 'Fisioterapia', authorization_recommended_days: 5, authorization_max_days: 10 }] })
  assert.ok(result.alerts.some(row => row.type === 'AUTHORIZATION_MAX_OVERDUE'))
  const summary = summarize(result.alerts)
  assert.equal(summary.total, 1)
  assert.equal(summary.byWeek[0].label, '2026-11-16')
})

test('separates the Stenci event actor from the reference agenda in alerts and dashboard', () => {
  const result = analyze({ ...base, appointments: [
    appointment('miss', 'missed', '2026-11-23T10:00:00Z', { bundle_current: 3, bundle_total: 10 }),
    appointment('finished', 'finished', '2026-11-23T11:00:00Z'),
  ], processes: [{ id: 7, created_at: '2026-11-01T00:00:00Z', patient_external_id: 'patient', authorization_status: 'READY', billing_status: 'READY', insurance_name: 'Convênio' }] })
  const audits = new Map([
    ['miss', { events: [{ type: 'status', value: 'missed', at: '2026-11-23T10:05:00Z', by: { id: 'u1', name: 'Recepção' } }] }],
    ['finished', { events: [{ type: 'status', value: 'finished', at: '2026-11-23T11:05:00Z', by: { id: 'u2', name: 'Fisioterapeuta' } }] }],
  ])
  applyAppointmentAuditActors([...result.alerts, ...result.appointmentChecks], audits)
  const miss = result.appointmentChecks.find(row => row.type === 'MISS_WITHOUT_REPLACEMENT')
  assert.equal(miss.responsibleUser, 'Recepção')
  assert.equal(miss.agendaReference, 'Fisio vinculado')
  assert.equal(miss.responsibilityKind, 'ORIGIN_EVENT')
  assert.match(miss.responsibilityBasis, /ausência da reposição/)
  const treatment = result.alerts.find(row => row.type === 'TREATMENT_WITHOUT_AUTHORIZATION')
  assert.equal(treatment.responsibleUser, 'Fisioterapeuta')
  assert.equal(treatment.responsibilityKind, 'DIRECT_ACTION')
  const summary = summarize([...result.alerts, ...result.appointmentChecks])
  assert.ok(summary.byResponsibleUser.some(row => row.label === 'Recepção'))
  assert.ok(summary.byAgenda.some(row => row.label === 'Fisio vinculado'))
})

test('provides safe correction plans and enables only the captured rescheduling write', () => {
  const central = correctionPlan({ type: 'GUIDE_CENTER_OVERDUE' })
  assert.equal(central.mode, 'REALMED_ASSISTED')
  assert.equal(central.action, 'OPEN_CENTRAL')
  assert.equal(central.canAutoCorrect, false)
  const absence = correctionPlan({ type: 'MISS_WITHOUT_REPLACEMENT' })
  assert.equal(absence.mode, 'MANUAL_STENCI')
  assert.equal(absence.action, null)
  assert.match(absence.steps.join(' '), /Stenci/)
  const reschedule = correctionPlan({ type: 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT' })
  assert.equal(reschedule.action, 'SUGGEST_APPOINTMENT')
  assert.equal(reschedule.canAutoCorrect, true)
})

test('uses the patient history to suggest the next recurring day and separates normal slots from fit-ins', async () => {
  const source = { external_id: 'a'.repeat(24), patient_external_id: 'b'.repeat(24), schedule_id: 'c'.repeat(24), schedule_name: 'Agenda A', service_date: '2026-11-23', start_at: '2026-11-23T11:00', status: 'rescheduled' }
  const rows = [
    ['1', '2026-11-16T11:00', 'finished'], ['2', '2026-11-18T11:00', 'finished'], ['3', '2026-11-20T11:00', 'finished'], ['a', '2026-11-23T11:00', 'rescheduled'],
  ].map(([id, startDate, status]) => ({ appointmentId: id.repeat(24), patientId: 'b'.repeat(24), scheduleId: 'c'.repeat(24), scheduleName: 'Agenda A', professionalId: 'd'.repeat(24), professionalName: 'Fisio A', startDate, endDate: startDate.replace(/:00$/, ':01'), status, planId: 'plan' }))
  const normalConnector = {
    history: async () => ({ items: rows }),
    availability: async () => [{ date: '2026-11-25', scheduleId: 'c'.repeat(24), items: [{ startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:01', status: 'available', isSlot: false, occupied: false, planIds: ['plan'], professionals: [{ id: 'd'.repeat(24), name: 'Fisio A' }] }] }],
  }
  const normal = await buildContext(normalConnector, source, { now })
  assert.equal(normal.suggestedDate, '2026-11-25')
  assert.equal(normal.normalSlots.length, 1)
  assert.equal(normal.fitIn, null)
  assert.equal(validateSelection(normal, { mode: 'NORMAL', ...normal.normalSlots[0] }).target.startDate, '2026-11-25T11:00')
  const fitConnector = {
    history: normalConnector.history,
    availability: async () => [{ date: '2026-11-25', scheduleId: 'c'.repeat(24), items: [{ id: 'e'.repeat(24), startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:01', status: 'scheduled', isSlot: false, occupied: true, professionalId: 'd'.repeat(24), planIds: [], professionals: [] }] }],
  }
  const fit = await buildContext(fitConnector, source, { now })
  assert.equal(fit.normalSlots.length, 0)
  assert.equal(fit.fitIn.time, '11:00')
  assert.equal(validateSelection(fit, { mode: 'FIT_IN', ...fit.fitIn }).mode, 'FIT_IN')
})

test('audit period defaults to the server day and validates an inclusive range of up to 366 days', () => {
  assert.deepEqual(resolvePeriod({}, now), { from: '2026-11-23', to: '2026-11-23', today: '2026-11-23', criterion: 'EVIDENCE_DATE' })
  assert.deepEqual(resolvePeriod({ dateFrom: '2026-11-01', dateTo: '2026-11-23' }, now), { from: '2026-11-01', to: '2026-11-23', today: '2026-11-23', criterion: 'EVIDENCE_DATE' })
  assert.throws(() => resolvePeriod({ dateFrom: '2026-11-24', dateTo: '2026-11-23' }, now), /inicial/)
  assert.throws(() => resolvePeriod({ dateFrom: '2026-02-30' }, now), /datas válidas/)
})
