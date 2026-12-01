const test = require('node:test')
const assert = require('node:assert/strict')
const { projectDay } = require('../../integrations/stenci/receptionAgendaRead')
const { absenceContact, absenceEpisode, seriesBalance } = require('../services/receptionAuditRules')
const { hasConsecutiveAbsences, patientAlerts } = require('../services/receptionAudit')
const { recurrence, pickSlot, fitInOption } = require('../services/receptionAuditSlots')
const { nextDates, period, reportPeriod, daysToBackfill, coveredForHistory } = require('../services/receptionAuditCollection')
const { daysBetween } = require('../services/billingAgendaCollection')
const { assess } = require('../services/receptionAuditFinalized')

const id = n => n.toString(16).padStart(24, '0')
const now = new Date('2026-11-27T12:00:00-03:00')
const dates = daysBetween('2026-11-01', '2026-12-30')
const configuration = { absenceMinimumMisses: 3, absenceResponseWaitingHours: 48 }
const window = { today: '2026-11-27', from: dates[0], through: dates.at(-1) }
const series = (items, base = 1) => items.map(([date, status, time = '09:00'], index) => ({
  id: id(base + index), bundleId: id(base), patientId: id(500), patientName: 'Paciente teste', scheduleId: id(3000), scheduleName: 'Fisioterapia',
  professionalId: id(21), specialty: '223605', planId: id(22), date, status, startAt: date + 'T' + time,
  endAt: date + 'T09:10', physio: true, hasExpenses: false,
  current: index + 1, total: items.length,
}))
const runReport = (rows, guides = [], cases = [], covered = dates) => patientAlerts(rows, guides, cases, new Map(), configuration, window, now, new Set(covered))

test('finished audit distinguishes absent procedures, non-billable codes and unconfirmed evolution records', () => {
  const [row] = series([[dates[15], 'finished']])
  const insurer = id(74)
  const catalog = new Map([[insurer, new Set(['A12'])]])
  const linked = { linked: true, state: 'FINISHED', patientId: row.patientId, scheduleId: row.scheduleId }
  assert.equal(assess({ ...row, insuranceId: insurer, procedureCodes: ['a-12'] }, catalog, linked), null)
  const wrong = assess({ ...row, insuranceId: insurer, procedureCodes: ['a-12', 'BAD', null] }, catalog)
  assert.deepEqual(wrong.invalidCodes, ['BAD'])
  assert.deepEqual(wrong.issues, ['Procedimento sem código registrado', 'Procedimento fora do cadastro do convênio', 'Registro da evolução não confirmado'])
  assert.deepEqual(assess({ ...row, procedureCodes: [] }, catalog, linked).issues, ['Sem procedimentos no Stenci'])
  assert.deepEqual(assess({ ...row, hasExpenses: true }, catalog, linked).issues, ['Procedimentos não confirmados pela coleta'])
  assert.deepEqual(assess({ ...row, procedureCodes: ['BAD'] }, catalog, linked).issues, ['Sem códigos ativos do convênio para conferir'])
  assert.equal(assess({ ...row, status: 'scheduled' }, catalog), null)
})

test('date filters preserve the normal window and queue only older dates within a valid requested range', () => {
  const window = period(now)
  assert.deepEqual(reportPeriod({}, now).defaults, { from: window.today, to: window.through })
  const range = reportPeriod({ date_from: '2026-07-28', date_to: '2026-08-01' }, now)
  assert.deepEqual(daysToBackfill(window, range), ['2026-07-28', '2026-07-29'])
  assert.equal(coveredForHistory({ collected_at: '2026-07-30T10:00:00Z' }, '2026-07-30', window.today, now), true)
  assert.equal(coveredForHistory(undefined, '2026-07-30', window.today, now), false)
  for (const input of [
    { date_from: '2026-02-30', date_to: '2026-03-01' },
    { date_from: '2026-11-25' },
    { date_from: '2026-11-25', date_to: '2026-11-24' },
    { date_from: '2025-11-25', date_to: '2026-11-27' },
    { date_from: '2026-11-25', date_to: '2030-01-01' },
  ]) assert.throws(() => reportPeriod(input, now), { code: 'RECEPTION_PERIOD_INVALID' })
})

test('counts seven historical misses plus six futures as missing four and never auto-replenishes during absence outreach', () => {
  const rows = series([
    ...dates.slice(8, 15).map(date => [date, 'missed']),
    ...dates.slice(27, 33).map(date => [date, 'scheduled']),
  ])
  const alerts = runReport(rows)
  const absence = alerts.find(row => row.type === 'ABSENCE'), balance = alerts.find(row => row.type === 'BALANCE')
  assert.equal(absence.misses.length, 7)
  assert.equal(absence.future.length, 6)
  assert.equal(absence.contact.sentAt, null)
  assert.equal(absence.action, 'CANCEL')
  assert.equal(balance.balance.deficit, 4)
  assert.equal(balance.action, 'REPLACE')
  assert.equal(balance.needsContinuity, true)
  const continued = runReport(rows, [], [{ ids: rows.slice(0, 3).map(x => x.id), choice: 'CONTINUE_TREATMENT', respondedAt: now.toISOString() }])
  assert.equal(continued.find(row => row.type === 'BALANCE').action, 'REPLACE')
  assert.equal(continued.find(row => row.type === 'ABSENCE').action, null)
  assert.equal(runReport(rows, [], [], dates.filter(x => x !== '2026-11-15')).some(row => row.type === 'ABSENCE'), false)
})

test('three replaced occurrences preserve 10 actual sessions in a 13-position series', () => {
  const rows = series(dates.slice(27, 40).map((date, position) => [date, ['missed', 'patient_canceled', 'rescheduled'][position] || 'scheduled']))
  const balance = seriesBalance(rows, null, now)
  assert.equal(balance.target, 10)
  assert.equal(balance.reserved, 10)
  assert.equal(balance.deficit, 0)
  assert.equal(balance.excess, 0)
})

test('automatic correction lists the attendance pattern separately from replication eligibility', () => {
  const rows = series([
    ...dates.slice(14, 20).map((date, index) => [date, index === 1 || index === 3 ? 'missed' : 'finished']),
    ...dates.slice(28, 32).map(date => [date, 'confirmed']),
  ])
  const evaluation = { ...rows[0], id: id(301), bundleId: null, date: dates[12], startAt: dates[12] + 'T09:00',
    endAt: dates[12] + 'T09:10', evaluation: true, physio: false }
  const classify = (sessions, guides = [], cases = []) => runReport([evaluation, ...sessions], guides, cases)
  assert.equal(classify(rows).find(alert => alert.type === 'AUTOMATIC').balance.deficit, 2)
  assert.equal(classify(rows).find(alert => alert.type === 'AUTOMATIC').action, 'REPLACE')
  const short = rows.slice(0, 9).map(row => ({ ...row, total: 9 }))
  assert.equal(classify(short, [{ bundleId: rows[0].bundleId, authorizedSessions: 9 }]).some(alert => alert.type === 'AUTOMATIC'), false)
  const onePlace = rows.map((row, index) => ({ ...row, placeId: index === 0 ? id(555) : null }))
  assert.equal(classify(onePlace).find(alert => alert.type === 'AUTOMATIC').action, 'REPLACE')
  const differentPlaces = onePlace.map((row, index) => index === 6 ? { ...row, placeId: id(556) } : row)
  assert.equal(classify(differentPlaces).find(alert => alert.type === 'AUTOMATIC').action, null)
  assert.equal(classify(rows).find(alert => alert.type === 'BALANCE').action, 'REPLACE')
  const guide = { id: 11, bundleId: rows[0].bundleId, authorizedSessions: 9, treatmentStatus: 'IN_PROGRESS' }
  assert.equal(classify(rows, [guide]).find(alert => alert.type === 'BALANCE').balance.deficit, 1)
  for (const variant of [guide, { ...guide, authorizedSessions: 12 }, { ...guide, treatmentStatus: 'COMPLETED', authorizationStatus: 'DENIED' }]) {
    const candidate = classify(rows, [variant]).find(alert => alert.type === 'AUTOMATIC')
    assert.equal(candidate.balance.target, 10)
    assert.equal(candidate.balance.deficit, 2)
    assert.equal(candidate.action, 'REPLACE')
  }
  const unlinked = classify(rows, [{ ...guide, bundleId: null }])
  assert.equal(unlinked.some(alert => alert.type === 'REVIEW'), true)
  assert.equal(unlinked.find(alert => alert.type === 'AUTOMATIC').action, 'REPLACE')
  assert.equal(runReport(rows).some(alert => alert.type === 'AUTOMATIC'), false)
  const pastOpen = classify(rows.map((row, index) => index === 1 ? { ...row, status: 'scheduled' } : row))
  assert.equal(pastOpen.find(alert => alert.type === 'AUTOMATIC').action, 'REPLACE')
  assert.equal(pastOpen.find(alert => alert.type === 'AUTOMATIC').balance.inferredMisses, 1)
  assert.deepEqual(pastOpen.find(alert => alert.type === 'AUTOMATIC').automaticPlan.markMissed, [rows[1].startAt])
  assert.equal(pastOpen.find(alert => alert.type === 'AUTOMATIC').automaticPlan.unfinishedDays, 2)
  assert.equal(pastOpen.find(alert => alert.type === 'PAST').row.status, 'scheduled')
  const financial = classify(rows.map((row, index) => index === 0 ? { ...row, hasExpenses: true } : row))
  assert.equal(financial.find(alert => alert.type === 'AUTOMATIC').action, 'REPLACE')
  assert.equal(financial.find(alert => alert.type === 'AUTOMATIC').automaticIssue, null)
  const consecutive = rows.map((row, index) => index === 4 ? { ...row, status: 'scheduled' } :
    index === 5 ? { ...row, status: 'missed' } : row)
  const pending = classify(consecutive)
  assert.equal(pending.find(alert => alert.type === 'ABSENCE').misses.length, 3)
  assert.equal(pending.some(alert => alert.type === 'AUTOMATIC'), false)
  const continued = classify(consecutive, [], [{ ids: consecutive.slice(3, 6).map(row => row.id),
    choice: 'CONTINUE_TREATMENT', respondedAt: now.toISOString() }])
  assert.equal(continued.some(alert => alert.type === 'AUTOMATIC'), false)
  assert.equal(continued.find(alert => alert.type === 'BALANCE').action, 'REPLACE')
  const otherSeries = series([['2026-11-16', 'missed'], ['2026-11-18', 'missed'], ['2026-11-20', 'missed'],
    ['2026-11-30', 'confirmed']], 700).map(row => ({ ...row, scheduleId: id(3001) }))
  assert.equal(classify([...rows, ...otherSeries]).some(alert => alert.type === 'AUTOMATIC'), false)
  assert.equal(hasConsecutiveAbsences([...rows, ...otherSeries], { ...configuration, absenceMinimumMisses: 4 }, now), false)
  assert.equal(hasConsecutiveAbsences([...rows, ...otherSeries.slice(0, -1)], configuration, now), false)
  const unbundledEpisode = series([['2026-11-22', 'missed'], ['2026-11-23', 'missed'], ['2026-11-24', 'missed']], 710)
    .map((row, index) => ({ ...row, bundleId: null, scheduleId: id(3010 + index) }))
  const fallback = classify([...rows, ...unbundledEpisode])
  assert.equal(fallback.find(alert => alert.type === 'ABSENCE').key, 'absence:patient:' + rows[0].patientId)
  assert.equal(fallback.some(alert => alert.type === 'AUTOMATIC'), false)
  const interrupted = classify(rows, [], [{ ids: [rows[1].id], choice: 'STOP_TREATMENT', respondedAt: now.toISOString() }])
  assert.equal(interrupted.find(alert => alert.type === 'AUTOMATIC').action, null)
  assert.match(interrupted.find(alert => alert.type === 'AUTOMATIC').automaticIssue, /interromper/)
})

test('old booked rows stay in a separate queue and a linked guide changes the target', () => {
  const rows = series([
    ...dates.slice(0, 10).map(date => [date, 'finished']),
    ['2026-11-19', 'confirmed'],
    ['2026-11-28', 'scheduled'],
    ['2026-11-30', 'scheduled'],
  ])
  const continuation = { bundleId: null, id: 34, treatmentStatus: 'IN_PROGRESS', authorizedSessions: 12 }
  const guides = runReport(rows, [continuation])
  assert.equal(guides.find(row => row.type === 'REVIEW').action, 'GUIDE')
  const linked = runReport(rows, [{ ...continuation, bundleId: rows[0].bundleId }])
  assert.equal(linked.find(row => row.type === 'PAST').row.status, 'confirmed')
  assert.equal(linked.some(row => row.type === 'BALANCE'), false)
  const ordinary = runReport(rows).find(row => row.type === 'BALANCE')
  assert.equal(ordinary.balance.excess, 2)
  assert.equal(ordinary.action, 'EXCESS')
  assert.equal(ordinary.balance.inferredMisses, 1)
  assert.equal(runReport(rows.filter(row => row.date < window.today)).length, 0)
})

test('a recorded contact unlocks silence only at the deadline for the same streak, and a later response blocks it', () => {
  const rows = series([['2026-11-18', 'missed'], ['2026-11-19', 'rescheduled'], ['2026-11-20', 'missed'], ['2026-11-22', 'missed'], ['2026-11-28', 'confirmed']])
  const misses = absenceEpisode(rows, now, 3)
  const sent = { ids: misses.map(row => row.id), sentAt: '2026-11-25T12:00:00-03:00', choice: 'PENDING' }
  assert.equal(absenceContact(misses, [sent], 48, new Date(+now - 1)).canCancel, false)
  assert.equal(absenceContact(misses, [sent], 48, now).canCancel, true)
  assert.equal(absenceContact(misses, [{ ...sent, ids: [id(999)] }], 48, now).canCancel, false)
  assert.equal(absenceContact(misses, [sent, { ...sent, choice: 'CONTINUE_TREATMENT', respondedAt: now }], 48, now).canCancel, false)
  const overdue = { ...rows[0], id: id(70), date: '2026-11-25', startAt: '2026-11-25T09:00', endAt: '2026-11-25T09:10', status: 'scheduled' }
  assert.equal(absenceEpisode([...rows, overdue], now, 3).length, 4)
  assert.deepEqual(absenceEpisode([...rows, { ...overdue, arrived: true }], now, 3), [])
  assert.equal(runReport(rows, [], [sent]).find(row => row.type === 'ABSENCE').action, 'CANCEL')
  const recent = runReport(rows, [], [{ ...sent, sentAt: now.toISOString() }]).find(row => row.type === 'ABSENCE')
  assert.equal(recent.contact.canCancel, false)
  assert.equal(recent.action, 'CANCEL')
  assert.equal(runReport(rows.filter((_, index) => index !== 1), [], [sent]).find(row => row.type === 'ABSENCE').action, null)
})

test('previous-day open bookings count toward the streak and the deficit without rewriting Stenci', () => {
  const rows = series([['2026-11-18', 'missed'], ['2026-11-20', 'scheduled'], ['2026-11-22', 'confirmed'], ['2026-11-28', 'scheduled']])
  const alerts = runReport(rows)
  assert.equal(alerts.find(row => row.type === 'ABSENCE').misses.length, 3)
  assert.equal(alerts.find(row => row.type === 'BALANCE').balance.inferredMisses, 2)
  assert.equal(alerts.find(row => row.type === 'BALANCE').balance.deficit, 9)
  assert.equal(alerts.filter(row => row.type === 'PAST').length, 2)
  assert.deepEqual(rows.map(row => row.status), ['missed', 'scheduled', 'confirmed', 'scheduled'])
  const advice = runReport(rows.map(row => ({ ...row, hasExpenses: true }))).find(row => row.type === 'BALANCE')
  assert.equal(advice.action, 'REPLACE')
  assert.equal(advice.needsContinuity, true)
})

test('ended bookings appear in the manual queue on the same day; future bookings and current visits do not', () => {
  const rows = series([['2026-11-27', 'scheduled'], ['2026-11-27', 'waiting'], ['2026-11-28', 'confirmed']])
  const alerts = runReport(rows)
  assert.deepEqual(alerts.filter(row => row.type === 'PAST').map(row => row.anchorId), [rows[0].id])
  assert.equal(alerts.find(row => row.type === 'BALANCE').balance.inferredMisses, 0)
})

test('manual balance can use the only future anchor as a weekly reference', () => {
  const rows = series([['2026-12-01', 'confirmed']])
  assert.throws(() => recurrence(rows, now), { code: 'RECEPTION_PATTERN_UNKNOWN' })
  const dates = recurrence(rows, now, { allowReference: true })
  assert.deepEqual(dates.slice(0, 2).map(row => row.date), ['2026-12-08', '2026-12-15'])
})

test('recurrence handles minute variation and only selects an available matching professional and plan', () => {
  const rows = series([['2026-11-09', 'missed', '09:00'], ['2026-11-16', 'finished', '09:02'], ['2026-11-23', 'finished', '09:01']])
    .map(row => ({ ...row, endAt: row.startAt.slice(0, -2) + String(Number(row.startAt.slice(-2)) + 1).padStart(2, '0') }))
  const candidate = recurrence(rows, now)[0]
  assert.equal(candidate.date, '2026-11-30')
  const slot = { startDate: '2026-11-30T09:01', endDate: '2026-11-30T09:02', status: 'available', isSlot: false,
    available: { insurancePlans: [rows[0].planId], professionals: [{ id: rows[0].professionalId, specialties: ['223605'] }] } }
  const overlaps = row => row.status === 'scheduled'
  assert.equal(pickSlot([slot], rows, candidate, overlaps).startDate, slot.startDate)
  assert.equal(pickSlot([slot, { ...slot, status: 'scheduled', id: id(900) }], rows, candidate, overlaps), null)
  assert.equal(pickSlot([{ ...slot, available: { ...slot.available, insurancePlans: [] } }], rows, candidate, overlaps), null)
  const occupied = { ...slot, status: 'scheduled', id: id(900), patient: { id: id(901) }, professional: { id: rows[0].professionalId } }
  assert.equal(fitInOption([occupied], rows[0], candidate, () => false).startDate, slot.startDate)
  assert.equal(fitInOption([occupied], rows[0], candidate, () => true), null)
  assert.equal(fitInOption([slot], rows[0], candidate, () => false), null)
})

test('collector keeps failed days incomplete and starts with the closest uncovered dates', () => {
  const selected = nextDates([
    { service_date: '2026-11-27', collected_at: now, error_code: null },
    { service_date: '2026-11-28', collected_at: now, error_code: 'FAILED', retry_at: new Date(+now + 1000) },
  ], window, now, 2)
  assert.deepEqual(selected, ['2026-11-26', '2026-11-29'])
  assert.throws(() => projectDay({ items: [], schedules: [], hasMore: true }, window.today), /integralmente/)
  assert.deepEqual(projectDay({ items: [], schedules: [] }, window.today), [])
})
