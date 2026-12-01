const { fail } = require('./whatsappAutomation')
const { localToday } = require('./billingAgendaCollection')
const { provisionalMiss } = require('./receptionAuditRules')
const { projectAppointment } = require('../../integrations/stenci/receptionAgendaRead')
const { expenseProfile, expensePlan } = require('../../integrations/stenci/receptionExpenseTerms')

const externalId = value => typeof value === 'string' && /^[a-f0-9]{24,32}$/i.test(value)
const seriesError = () => fail('Não foi possível conferir a série completa no Stenci. Encaminhe à recepção.', 409, 'STENCI_SERIES_INCOMPLETE')

// The patient history locates every date; the calendar is authoritative for bundleId/counters.
// Never infer a series from the patient name, agenda, or coincident counters.
async function readSeries(service, source, calendar, checkActive) {
  const bundleId = source.bundleId, patientId = source.patient?.id
  if (!externalId(bundleId) || !externalId(patientId)) throw seriesError()
  await checkActive?.()
  const data = await service.client.request('/v1/appointments', { base: 'api', query: { patientId, startDateTime: '2020-01-01', limit: 0, offset: 0 } })
  if (!Array.isArray(data?.items) || data.hasMore || data.items.length > 5000 || (data.total != null && Number(data.total) !== data.items.length)) throw seriesError()
  const history = data.items
  const root = history.find(row => row.id === bundleId)
  if (!root?.startDate || !history.some(row => row.id === source.id)) throw seriesError()
  const located = new Map()
  for (const row of history.filter(row => String(row.startDate) >= root.startDate)) {
    const scheduleId = row.scheduleId || row.schedule?.id, date = String(row.startDate || '').slice(0, 10)
    if (!externalId(row.id) || row.patient?.id !== patientId || !externalId(scheduleId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw seriesError()
    const key = `${date}:${scheduleId}`
    const entry = located.get(key) || { date, scheduleId, ids: [] }
    entry.ids.push(row.id); located.set(key, entry)
  }
  if (!located.size || located.size > 120) throw seriesError()
  const members = new Map()
  for (const entry of located.values()) {
    await checkActive?.()
    const rows = await calendar(service, entry.date, entry.scheduleId)
    if (entry.ids.some(id => !rows.some(row => row.id === id && row.patient?.id === patientId))) throw seriesError()
    for (const row of rows.filter(row => row.bundleId === bundleId)) {
      if (row.patient?.id !== patientId || !externalId(row.id)) throw seriesError()
      members.set(row.id, row)
    }
  }
  if ([...members.values()].some(row => !row.bundle)) throw seriesError()
  const items = [...members.values()].sort((a, b) => a.bundle.current - b.bundle.current), total = items.length
  if (!total || items[0].id !== bundleId || items.some((row, index) => !Number.isSafeInteger(row.bundle?.total) || row.bundle.total !== total || row.bundle.current !== index + 1)) throw seriesError()
  if (!members.has(source.id)) throw seriesError()
  return { bundleId, patientId, items, total, root: items[0], tail: [...items].sort((a, b) => a.startDate.localeCompare(b.startDate)).at(-1) }
}

function membersMatch(rows, expected) {
  if (!expected) return true
  if (rows.length !== expected.length) return false
  const byId = new Map(expected.map(row => [row.id, row]))
  return rows.every(row => {
    const prior = byId.get(row.id)
    if (!prior) return false
    const current = projectAppointment(row)
    if (Object.hasOwn(prior, 'expenseRevision')) current.expenseRevision = expenseProfile(row).expenseRevision
    return Object.keys(prior).every(field => prior[field] === current[field])
  })
}

async function replicate({ service, locator, target, expectedPatientId, sourceStatus, expectedMembers, appendOnly = false, preservePastSource = false, expectedExpenseTerms, appointment, calendar, availableTarget, millis, publicAppointment, now = Date.now }) {
  let source = await appointment(service, locator)
  if (expectedPatientId && source.patient?.id !== expectedPatientId) throw fail('O agendamento não pertence ao paciente deste caso.', 409, 'RESUMPTION_PATIENT_MISMATCH')
  const inactive = ['missed', 'patient_canceled', 'rescheduled']
  const pastSourceValid = row => Boolean(expectedMembers && provisionalMiss(projectAppointment(row), localToday(new Date(now()))))
  if (preservePastSource && !pastSourceValid(source)) throw seriesError()
  if (!appendOnly && !preservePastSource && !inactive.includes(source.status) && !(sourceStatus === 'rescheduled' && ['scheduled', 'confirmed'].includes(source.status))) throw fail('Selecione uma falta, cancelamento ou remarcação para repor.', 409, 'STENCI_REPLACEMENT_SOURCE_INVALID')
  const before = await readSeries(service, source, calendar)
  if (!membersMatch(before.items, expectedMembers) || (appendOnly && (!expectedMembers || source.id !== before.root.id)))
    throw fail('A série mudou após a proposta. Confira antes de aplicar.', 409, 'RECEPTION_PROPOSAL_CHANGED')
  if (target.scheduleId !== locator.scheduleId || target.professionalId !== source.professional?.id) throw fail('Esta reposição deve manter a agenda e o fisioterapeuta da origem.', 409, 'STENCI_REPLICATION_SCHEDULE_MISMATCH')
  if (millis(target.startDate) <= now() || millis(target.startDate) < millis(before.tail.endDate)) throw fail('A reposição precisa ficar no futuro, depois do último atendimento da mesma série.', 409, 'STENCI_REPLICATION_NOT_AT_TAIL')
  if (before.root.professional?.id !== target.professionalId || before.root.scheduleId !== target.scheduleId || before.items.some(row => row.scheduleId !== target.scheduleId)) throw fail('A série envolve outra agenda ou profissional e exige conferência da recepção.', 409, 'STENCI_REPLICATION_MIXED_SERIES')
  const places = new Set((expectedMembers ? before.items : [source]).map(row => projectAppointment(row).placeId).filter(Boolean))
  if (places.size > 1) throw fail('A série envolve mais de uma unidade e precisa de conferência.', 409, 'STENCI_REPLICATION_LOCATION_MISMATCH')
  const placeId = places.values().next().value
  if (expectedExpenseTerms) {
    const current = before.items.map(row => ({ ...projectAppointment(row), ...expenseProfile(row) }))
    if (!expectedMembers?.length || !expectedMembers.every(row => row.expenseRevision) ||
        expensePlan(current, new Date(now()))?.terms !== expectedExpenseTerms)
      throw fail('Os procedimentos ou valores da série mudaram. Confira antes de replicar.', 409, 'RECEPTION_PROPOSAL_CHANGED')
  } else if (before.items.some(row => !Array.isArray(row.expenses) || row.expenses.length)) {
    throw fail('A replicação desta série exige validar o contrato financeiro antes da escrita.', 409, 'STENCI_REPLICATION_EXPENSE_PENDING')
  }
  const planId = source.insurance?.planId || source.insurance?.plan?.id
  if (!planId) throw fail('Confira o plano do agendamento antes da reposição.', 409, 'STENCI_SOURCE_INCOMPLETE')
  const available = await availableTarget(service, target, 120, planId)
  const specialty = source.professional?.specialty
  if (typeof specialty !== 'string' || !available.professional.specialties.includes(specialty)) throw fail('A especialidade da série não foi confirmada no destino.', 409, 'STENCI_REPLICATION_SPECIALTY_INVALID')
  if (placeId && available.placeId && placeId !== available.placeId) throw fail('A reposição não pode trocar de unidade sem nova escolha.', 409, 'STENCI_REPLICATION_LOCATION_MISMATCH')
  const body = {
    addCurrentAppointment: true,
    appointmentId: before.root.id,
    defaultExpense: null,
    items: [{ startDate: target.startDate.replace('T', ' '), endDate: target.endDate.replace('T', ' '), scheduleId: target.scheduleId, professionalId: target.professionalId, specialty, slot: false }],
  }
  const fresh = await appointment(service, locator)
  if (fresh.status !== source.status || fresh.patient?.id !== source.patient?.id || fresh.bundleId !== before.bundleId || fresh.bundle?.total !== before.total || fresh.professional?.id !== source.professional?.id || (fresh.insurance?.planId || fresh.insurance?.plan?.id) !== planId ||
      (preservePastSource && !pastSourceValid(fresh)))
    throw fail('O agendamento ou a série mudou durante a conferência. Atualize antes de repor.', 409, 'STENCI_REPLICATION_SOURCE_CHANGED')
  if (expectedExpenseTerms) {
    const root = before.root.id === source.id ? fresh : await appointment(service, {
      appointmentId: before.root.id, date: before.root.startDate.slice(0, 10), scheduleId: before.root.scheduleId,
    })
    if (!membersMatch([root, ...(root.id !== fresh.id ? [fresh] : [])], expectedMembers.filter(row => row.id === root.id || row.id === fresh.id)))
      throw fail('A origem ou o primeiro atendimento da série mudou.', 409, 'RECEPTION_PROPOSAL_CHANGED')
  }
  source = fresh
  let attempted = false
  try {
    if (!appendOnly && !preservePastSource && !inactive.includes(source.status)) {
      attempted = true
      const updated = await service.client.request(`/v1/appointments/${source.id}`, { base: 'apiX', method: 'PUT', query: { toCalendar: true }, body: { status: 'rescheduled', arrivedAt: null } })
      if (updated?.id !== source.id || updated.status !== 'rescheduled') throw seriesError()
      source = await appointment(service, locator)
      if (source.status !== 'rescheduled') throw seriesError()
    }
    attempted = true
    let response, writeError
    try { response = await service.client.request('/v1/multiple-appointments', { base: 'apiX', method: 'POST', body }) } catch (error) { writeError = error }
    // A successful HTTP response is not enough: the provider returns no created appointment ID.
    const after = await readSeries(service, source, calendar)
    const oldIds = new Set(before.items.map(row => row.id)), added = after.items.filter(row => !oldIds.has(row.id))
    const created = added[0], origin = after.items.find(row => row.id === source.id)
    const createdPlace = created && expectedMembers ? projectAppointment(created).placeId : null
    const createdExpense = expectedExpenseTerms && created ? expenseProfile(created) : null
    if (createdExpense?.expenseTerms === expectedExpenseTerms && expectedExpenseTerms && !createdExpense.expenseCopyable)
      throw fail('O novo agendamento retornou com vínculo financeiro e precisa ser conferido no Stenci. A operação original será preservada para conferência.', 502, 'STENCI_WRITE_AMBIGUOUS')
    const sameExpense = expectedExpenseTerms ? createdExpense?.expenseCopyable && createdExpense.expenseTerms === expectedExpenseTerms :
      Array.isArray(created?.expenses) && created.expenses.length === 0
    const hasDifferentTerms = expectedMembers && (!created ||
      (created.insurance?.planId || created.insurance?.plan?.id) !== planId ||
      created.professional?.specialty !== specialty ||
      !sameExpense || Boolean(placeId && createdPlace && placeId !== createdPlace))
    if (after.total !== before.total + 1 || added.length !== 1 || before.items.some(row => !after.items.some(item => item.id === row.id && item.bundle.current === row.bundle.current)) ||
      (expectedMembers && !membersMatch(after.items.filter(row => oldIds.has(row.id)), expectedMembers)) ||
      hasDifferentTerms ||
      !created || created.bundle.current !== after.total || created.status !== 'scheduled' || created.startDate !== target.startDate || created.endDate !== target.endDate || created.scheduleId !== target.scheduleId || created.professional?.id !== target.professionalId || origin?.status !== source.status ||
      (response && (response.status !== 'OK' || response.bundleId !== before.bundleId))) throw writeError || seriesError()
    return { ...publicAppointment(created), sourceAppointmentId: source.id, sourceStatus: origin.status, bundleId: after.bundleId, bundle: created.bundle, previousTotal: before.total, total: after.total, reconciled: true,
      ...(expectedMembers ? { placeId: createdPlace } : {}),
      ...(createdExpense ? { expenseRevision: createdExpense.expenseRevision } : {}) }
  } catch (error) {
    if (!attempted) throw error
    if (error.code === 'STENCI_WRITE_AMBIGUOUS') throw error
    throw fail('A reposição foi iniciada e precisa de conferência. Consulte a operação e não repita com outra chave.', 502, 'STENCI_WRITE_AMBIGUOUS')
  }
}

module.exports = { readSeries, replicate, membersMatch }
