const crypto = require('node:crypto')
const { fail, parseJson, audit } = require('./whatsappAutomation')

const token = () => crypto.randomBytes(24).toString('hex')
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const localDateTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value)
const dateTimeText = value => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(value)) return value.slice(0, 16).replace(' ', 'T')
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date).replace(' ', 'T')
}
const targetFrom = plan => ({ scheduleId: plan.schedule_id, professionalId: plan.professional_id, startDate: dateTimeText(plan.start_date), endDate: dateTimeText(plan.end_date) })
const sourceFrom = value => ({ appointmentId: value.appointmentId, date: String(value.startDate).slice(0, 10), scheduleId: value.scheduleId })

const planOutput = row => ({
  id: Number(row.id), status: row.status, revision: Number(row.revision),
  startDate: dateTimeText(row.start_date), endDate: dateTimeText(row.end_date),
  scheduleId: row.schedule_id, scheduleName: row.schedule_name, professionalId: row.professional_id, professionalName: row.professional_name,
  notes: row.notes, impactedTotal: Number(row.impacted_total), resolvedTotal: Number(row.resolved_total),
  stenciBlockAppointmentId: row.stenci_block_appointment_id || null,
  createdAt: row.created_at, blockedAt: row.blocked_at, releasedAt: row.released_at,
  activatedAt: row.activated_at,
})
const caseOutput = row => ({
  caseToken: row.case_token, appointmentId: row.source_appointment_id, patientId: row.patient_external_id,
  patientName: row.patient_name, phone: row.phone, contactStatus: row.contact_status,
  choice: row.choice, executionStatus: row.execution_status, source: parseJson(row.source_snapshot),
  target: parseJson(row.target_snapshot), respondedAt: row.responded_at, resolvedAt: row.resolved_at, revision: Number(row.revision),
})

async function recalculate(trx, planId) {
  const [{ total, resolved }] = await trx('whatsapp_schedule_block_cases').where({ plan_id: planId }).select(trx.raw('COUNT(*) AS total'), trx.raw("SUM(CASE WHEN execution_status = 'CONFIRMED' THEN 1 ELSE 0 END) AS resolved"))
  const impacted = Number(total || 0), completed = Number(resolved || 0)
  const plan = await trx('whatsapp_schedule_block_plans').where({ id: planId }).forUpdate().first()
  const nextStatus = impacted === completed && !['BLOCKED', 'RELEASED', 'CANCELED'].includes(plan.status) ? 'READY_TO_BLOCK' : plan.status === 'READY_TO_BLOCK' ? 'AWAITING_PATIENTS' : plan.status
  await trx('whatsapp_schedule_block_plans').where({ id: planId }).update({ impacted_total: impacted, resolved_total: completed, status: nextStatus, updated_at: trx.fn.now() })
  return { impacted, completed, status: nextStatus }
}

async function preparePlan(connector, input = {}) {
  const destination = { scheduleId: text(input.scheduleId, 120), professionalId: text(input.professionalId, 120), startDate: text(input.startDate, 16), endDate: text(input.endDate, 16) }
  const notes = text(input.notes, 500)
  if (!localDateTime(destination.startDate) || !localDateTime(destination.endDate) || !notes) throw fail('Informe agenda, período e motivo do bloqueio.', 422, 'SCHEDULE_BLOCK_PLAN_INVALID')
  const snapshot = await connector.inspectSchedulePeriod(destination)
  if (snapshot.blocked.length) throw fail('Já existe um bloqueio no período informado.', 409, 'SCHEDULE_BLOCK_ALREADY_EXISTS')
  return { destination, notes, snapshot }
}

async function persistPlan(trx, branchId, { destination, notes, snapshot }, actorId, option) {
    const [id] = await trx('whatsapp_schedule_block_plans').insert({
      branch_id: branchId, schedule_id: destination.scheduleId, schedule_name: option.scheduleName || null,
      professional_id: destination.professionalId, professional_name: option.professionalName || null,
      start_date: destination.startDate, end_date: destination.endDate, notes,
      status: snapshot.appointments.length ? 'AWAITING_PATIENTS' : 'READY_TO_BLOCK', impacted_total: snapshot.appointments.length,
      created_by: actorId, activated_at: snapshot.appointments.length ? trx.fn.now() : null,
    })
    for (const item of snapshot.appointments) await trx('whatsapp_schedule_block_cases').insert({
      plan_id: id, case_token: token(), source_appointment_id: item.appointmentId, patient_external_id: item.patientId,
      patient_name: item.patientName, phone: item.phone || null,
      source_snapshot: JSON.stringify(item), contact_status: item.phone ? 'PENDING' : 'NEEDS_HUMAN',
      execution_status: item.phone ? 'PENDING' : 'NEEDS_HUMAN',
    })
    await audit(trx, 'SCHEDULE_BLOCK_PLAN_CREATED', 'schedule_block_plan', id, { actorId, metadata: { impacted: snapshot.appointments.length } })
    return planOutput(await trx('whatsapp_schedule_block_plans').where({ id, branch_id: branchId }).first())
}

async function createPlan(db, connector, branchId, input = {}, actorId = null, option = {}) {
  const prepared = await preparePlan(connector, input)
  return db.transaction(trx => persistPlan(trx, branchId, prepared, actorId, option))
}

async function listPlans(db, branchId, { page = 1, pageSize = 20 } = {}) {
  const query = db('whatsapp_schedule_block_plans').where({ branch_id: branchId })
  const [{ total }] = await query.clone().count({ total: 'id' })
  const rows = await query.select('*').orderBy('id', 'desc').limit(pageSize).offset((page - 1) * pageSize)
  return { items: rows.map(planOutput), pagination: { page, pageSize, total: Number(total) } }
}

async function getPlan(db, id, branchId) {
  const row = await db('whatsapp_schedule_block_plans').where({ id, branch_id: branchId }).first()
  if (!row) throw fail('Planejamento de bloqueio não encontrado.', 404, 'SCHEDULE_BLOCK_PLAN_NOT_FOUND')
  return row
}

async function listCases(db, planId, branchId) {
  await getPlan(db, planId, branchId)
  return (await db('whatsapp_schedule_block_cases').where({ plan_id: planId }).orderBy('id')).map(caseOutput)
}

async function listPending(db, branchId) {
  const plans = await db('whatsapp_schedule_block_plans').where({ branch_id: branchId }).whereIn('status', ['AWAITING_PATIENTS', 'READY_TO_BLOCK']).orderBy('start_date').orderBy('id')
  return { items: await Promise.all(plans.map(async row => ({ ...planOutput(row), patientsEndpoint: `/api/integrations/whatsapp/v1/schedule-block-plans/${row.id}/patients` }))) }
}

async function recordResponse(db, planId, caseToken, branchId, input = {}) {
  const choice = String(input.choice || '').toUpperCase()
  if (!['SUBSTITUTE', 'SAME_PROFESSIONAL', 'HUMAN_ASSISTANCE'].includes(choice)) throw fail('Escolha do paciente inválida.', 422, 'SCHEDULE_BLOCK_CHOICE_INVALID')
  const externalEventId = text(input.externalEventId, 160)
  if (!externalEventId) throw fail('Informe externalEventId para registrar a resposta.', 422, 'EXTERNAL_EVENT_REQUIRED')
  return db.transaction(async trx => {
    const row = await trx('whatsapp_schedule_block_cases as c').join('whatsapp_schedule_block_plans as p', 'p.id', 'c.plan_id').where({ 'c.case_token': caseToken, 'c.plan_id': planId, 'p.branch_id': branchId }).select('c.*').forUpdate().first()
    if (!row) throw fail('Paciente do bloqueio não encontrado.', 404, 'SCHEDULE_BLOCK_CASE_NOT_FOUND')
    if (row.execution_status === 'CONFIRMED') return { ...caseOutput(row), repeated: true }
    if (externalEventId) {
      const repeated = await trx('whatsapp_schedule_block_cases').where({ plan_id: planId, external_event_id: externalEventId }).first()
      if (repeated && repeated.id !== row.id) throw fail('O evento externo já foi usado para outro paciente.', 409, 'EXTERNAL_EVENT_CONFLICT')
    }
    await trx('whatsapp_schedule_block_cases').where({ id: row.id }).update({
      choice, contact_status: 'RESPONDED', execution_status: choice === 'HUMAN_ASSISTANCE' ? 'NEEDS_HUMAN' : 'PENDING',
      external_event_id: externalEventId || row.external_event_id, responded_at: trx.fn.now(), revision: Number(row.revision) + 1, updated_at: trx.fn.now(),
    })
    await audit(trx, 'SCHEDULE_BLOCK_PATIENT_RESPONDED', 'schedule_block_case', row.id, { externalEventId, metadata: { choice } })
    return { ...caseOutput(await trx('whatsapp_schedule_block_cases').where({ id: row.id }).first()), repeated: false }
  })
}

async function patientOptions(db, connector, planId, caseToken, branchId, input = {}) {
  const plan = await getPlan(db, planId, branchId)
  const row = await db('whatsapp_schedule_block_cases').where({ plan_id: planId, case_token: caseToken }).first()
  if (!row) throw fail('Paciente do bloqueio não encontrado.', 404, 'SCHEDULE_BLOCK_CASE_NOT_FOUND')
  const mode = String(input.mode || '').toUpperCase()
  if (!['SUBSTITUTE', 'SAME_PROFESSIONAL'].includes(mode)) throw fail('Tipo de alternativa inválido.', 422, 'SCHEDULE_BLOCK_OPTION_MODE_INVALID')
  if(mode==='SAME_PROFESSIONAL')return {mode,...await connector.replacementOptions(sourceFrom(parseJson(row.source_snapshot)),input)}
  const snapshot=parseJson(row.source_snapshot),sourceDate=String(snapshot.startDate).slice(0,10)
  const dates = Array.isArray(input.dates) ? [...new Set(input.dates.map(value => String(value)))] : [sourceDate]
  if (!dates.length || dates.length > 20 || dates.some(value => !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00-03:00`)))) throw fail('Informe de 1 a 20 datas válidas.', 422, 'SCHEDULE_BLOCK_OPTION_DATES_INVALID')
  if(dates.some(d=>d!==sourceDate))throw fail('A primeira alternativa usa o mesmo dia e horário da origem.',422,'SCHEDULE_BLOCK_SUBSTITUTE_SAME_TIME')
  const links = await db('physiotherapy_rotation_agendas as a').join('professionals as p', 'p.id', 'a.professional_id').where({ 'p.active': 1 }).whereNotNull('p.external_id')
    .modify(query => mode === 'SAME_PROFESSIONAL' ? query.where('p.external_id', plan.professional_id) : query.whereNot('p.external_id', plan.professional_id))
    .select('a.schedule_id', 'a.schedule_name', 'p.external_id as professional_id', 'p.full_name as professional_name').orderBy('p.full_name').orderBy('a.schedule_name')
  const catalog=await connector.scheduleCatalog(),place=snapshot.placeId||catalog.find(s=>s.scheduleId===plan.schedule_id)?.placeId
  if(!place)throw fail('Confira a unidade da agenda antes de oferecer substituto.',409,'SCHEDULE_BLOCK_LOCATION_REQUIRED')
  const allowed = new Map(links.filter(item=>catalog.some(s=>s.scheduleId===String(item.schedule_id)&&s.placeId===place)).map(item => [String(item.schedule_id), item]))
  const hasSelectedSchedules = Array.isArray(input.scheduleIds) && input.scheduleIds.length
  if (!hasSelectedSchedules && allowed.size > 10) return { mode, dates, schedules: links, requiresScheduleSelection: true, items: [] }
  const requested = hasSelectedSchedules ? [...new Set(input.scheduleIds.map(String))] : [...allowed.keys()]
  if (!requested.length) return { mode, dates, schedules: [], items: [] }
  if (requested.length > 10 || requested.some(scheduleId => !allowed.has(scheduleId))) throw fail('Selecione até 10 agendas permitidas para consultar.', 422, 'SCHEDULE_BLOCK_OPTION_SCHEDULES_INVALID')
  const patient = await connector.patient(row.patient_external_id)
  const calendars = await connector.availability(dates, requested)
  const location=await db('whatsapp_locations').where({branch_id:branchId,place_id:place}).first()
  const items = []
  for (const calendar of calendars) for (const item of calendar.items) {
    if (item.status !== 'available' || item.occupied || item.isSlot !== false || !item.startDate || !item.endDate) continue
    if(item.startDate!==snapshot.startDate||item.endDate!==snapshot.endDate)continue
    if (patient.planId && (!item.planIds.length || !item.planIds.includes(patient.planId))) continue
    const link = allowed.get(String(calendar.scheduleId))
    const professional = item.professionals.find(candidate => String(candidate.id) === String(link.professional_id))
    if (!professional) continue
    items.push({ date: calendar.date, scheduleId: calendar.scheduleId, scheduleName: link.schedule_name, professional: { id: link.professional_id, name: link.professional_name }, startDate: item.startDate, endDate: item.endDate,location:{placeId:place,name:location?.name||null,address:location?.address||null} })
  }
  return { mode, dates, schedules: requested.map(scheduleId => allowed.get(scheduleId)), items, checkedAt: new Date().toISOString() }
}

async function rescheduleCase(db, connector, writes, planId, caseToken, branchId, operationKey, input = {}) {
  const plan = await getPlan(db, planId, branchId)
  if (!['AWAITING_PATIENTS', 'READY_TO_BLOCK'].includes(plan.status)) throw fail('Este planejamento não aceita novas alterações.', 409, 'SCHEDULE_BLOCK_PLAN_CLOSED')
  const row = await db('whatsapp_schedule_block_cases').where({ plan_id: planId, case_token: caseToken }).first()
  if (!row) throw fail('Paciente do bloqueio não encontrado.', 404, 'SCHEDULE_BLOCK_CASE_NOT_FOUND')
  if (!['SUBSTITUTE', 'SAME_PROFESSIONAL'].includes(row.choice)) throw fail('Registre primeiro a escolha do paciente.', 409, 'SCHEDULE_BLOCK_CHOICE_REQUIRED')
  const sourceSnapshot = parseJson(row.source_snapshot) || {}
  const source = sourceFrom(sourceSnapshot)
  const destination = { scheduleId: text(input.targetScheduleId || input.scheduleId, 120), professionalId: text(input.professionalId, 120), startDate: text(input.startDate, 16), endDate: text(input.endDate, 16) }
  if(row.choice==='SUBSTITUTE')throw fail('A transferência preservando a série aguarda contrato Stenci. A equipe pode executar e conferir a solução manual.',409,'SCHEDULE_BLOCK_TRANSFER_CONTRACT_REQUIRED')
  const result = await writes.execute({ db, branchId, operationKey, kind:'SERIES_REPLACEMENT', input: { planId, caseToken, source, destination,sourceStatus:'rescheduled' }, targetKey: `${branchId}:${destination.scheduleId}:${destination.startDate}`, sourceAppointmentId: source.appointmentId,oncePerSource:true, executor: () => connector.replicateAppointment(source, destination,row.patient_external_id,{sourceStatus:'rescheduled'}) })
  await db.transaction(async trx => {
    const current = await trx('whatsapp_schedule_block_cases').where({ id: row.id, plan_id: planId }).forUpdate().first()
    if (current.execution_status !== 'CONFIRMED') {
      await trx('whatsapp_schedule_block_cases').where({ id: current.id }).update({ execution_status: 'CONFIRMED', contact_status: 'COMPLETED', target_snapshot: JSON.stringify({ ...destination, operation: result }), result_operation_key: operationKey, resolved_at: trx.fn.now(), revision: Number(current.revision) + 1, updated_at: trx.fn.now() })
      await audit(trx, 'SCHEDULE_BLOCK_PATIENT_RESOLVED', 'schedule_block_case', current.id, { externalEventId: operationKey, metadata: { choice: current.choice } })
    }
    await recalculate(trx, planId)
  })
  return { caseToken, executionStatus: 'CONFIRMED', operation: result }
}

async function resolveCase(db, connector, planId, caseToken, branchId, input = {}, actorId = null) {
  const plan = await getPlan(db, planId, branchId)
  const row = await db('whatsapp_schedule_block_cases').where({ plan_id: planId, case_token: caseToken }).first()
  if (!row) throw fail('Paciente do bloqueio não encontrado.', 404, 'SCHEDULE_BLOCK_CASE_NOT_FOUND')
  if (row.execution_status === 'CONFIRMED') return { ...caseOutput(row), repeated: true }
  const resolution = String(input.resolution || '').toUpperCase()
  let evidence
  if (resolution === 'MANUAL_RESCHEDULE') {
    const target = { appointmentId: text(input.targetAppointmentId, 64), date: text(input.targetDate, 10), scheduleId: text(input.targetScheduleId, 120) }
    const appointment = await connector.readAppointment(target)
    if (appointment.patientId !== row.patient_external_id || !['scheduled', 'confirmed'].includes(appointment.status)) throw fail('O novo agendamento não pertence ao paciente ou não está ativo.', 409, 'SCHEDULE_BLOCK_MANUAL_TARGET_INVALID')
    const period = targetFrom(plan), start = Date.parse(`${period.startDate}:00-03:00`), end = Date.parse(`${period.endDate}:00-03:00`)
    const targetStart = Date.parse(String(appointment.startDate).length === 16 ? `${appointment.startDate}:00-03:00` : appointment.startDate), targetEnd = Date.parse(String(appointment.endDate).length === 16 ? `${appointment.endDate}:00-03:00` : appointment.endDate)
    if (target.scheduleId===plan.schedule_id&&targetStart < end && targetEnd > start) throw fail('O novo agendamento ainda está dentro do período que será bloqueado.', 409, 'SCHEDULE_BLOCK_MANUAL_TARGET_OVERLAP')
    const origin=await connector.readAppointment(sourceFrom(parseJson(row.source_snapshot)))
    if(origin.patientId!==row.patient_external_id||!['rescheduled','professional_canceled','patient_canceled'].includes(origin.status))throw fail('Confira também a remoção do horário original.',409,'SCHEDULE_BLOCK_SOURCE_NOT_REMOVED')
    if(origin.bundleId&&origin.bundleId!==appointment.bundleId)throw fail('O novo horário não preservou a série da origem.',409,'SCHEDULE_BLOCK_MANUAL_SERIES_MISMATCH')
    evidence = { resolution, appointment }
  } else if (resolution === 'REMOVED') {
    const history = await connector.history(row.patient_external_id)
    const source = history.items.find(item => item.appointmentId === row.source_appointment_id)
    if (!source || !['professional_canceled', 'patient_canceled', 'rescheduled'].includes(source.status)) throw fail('O Stenci ainda não confirma a remoção do agendamento original.', 409, 'SCHEDULE_BLOCK_SOURCE_NOT_REMOVED')
    evidence = { resolution, source }
  } else throw fail('Informe se o caso foi remarcado manualmente ou removido.', 422, 'SCHEDULE_BLOCK_RESOLUTION_INVALID')
  return db.transaction(async trx => {
    const current = await trx('whatsapp_schedule_block_cases').where({ id: row.id, plan_id: planId }).forUpdate().first()
    if (current.execution_status !== 'CONFIRMED') {
      await trx('whatsapp_schedule_block_cases').where({ id: current.id }).update({ execution_status: 'CONFIRMED', contact_status: 'COMPLETED', choice: current.choice === 'PENDING' ? 'HUMAN_ASSISTANCE' : current.choice, target_snapshot: JSON.stringify(evidence), resolved_at: trx.fn.now(), revision: Number(current.revision) + 1, updated_at: trx.fn.now() })
      await audit(trx, 'SCHEDULE_BLOCK_PATIENT_MANUALLY_RESOLVED', 'schedule_block_case', current.id, { actorId, metadata: { resolution } })
    }
    await recalculate(trx, planId)
    return { ...caseOutput(await trx('whatsapp_schedule_block_cases').where({ id: row.id }).first()), repeated: false }
  })
}

async function finalizePlan(db, connector, writes, planId, branchId, operationKey, actorId = null) {
  const plan = await getPlan(db, planId, branchId)
  if (plan.status === 'BLOCKED') return { ...planOutput(plan), repeated: true }
  if (plan.status !== 'READY_TO_BLOCK') throw fail('Ainda existem pacientes pendentes neste período.', 409, 'SCHEDULE_BLOCK_PATIENTS_PENDING')
  const destination = targetFrom(plan)
  const fresh = await connector.inspectSchedulePeriod(destination)
  if (fresh.appointments.length) {
    // Refresh only the local plan; a newly occupied period must never be blocked.
    await db.transaction(async trx => {
      const current = await trx('whatsapp_schedule_block_plans').where({ id: planId, branch_id: branchId }).forUpdate().first()
      if (!current || !['AWAITING_PATIENTS', 'READY_TO_BLOCK'].includes(current.status)) throw fail('Este planejamento não aceita novas alterações.', 409, 'SCHEDULE_BLOCK_PLAN_CLOSED')
      let added = 0, reopened = 0
      for (const item of fresh.appointments) {
        const existing = await trx('whatsapp_schedule_block_cases').where({ plan_id: planId, source_appointment_id: item.appointmentId }).forUpdate().first()
        if (!existing) {
          await trx('whatsapp_schedule_block_cases').insert({
            plan_id: planId, case_token: token(), source_appointment_id: item.appointmentId, patient_external_id: item.patientId,
            patient_name: item.patientName, phone: item.phone || null, source_snapshot: JSON.stringify(item),
            contact_status: item.phone ? 'PENDING' : 'NEEDS_HUMAN', execution_status: item.phone ? 'PENDING' : 'NEEDS_HUMAN',
          })
          added++
        } else if (existing.execution_status === 'CONFIRMED') {
          await trx('whatsapp_schedule_block_cases').where({ id: existing.id }).update({
            execution_status: 'NEEDS_HUMAN', contact_status: 'NEEDS_HUMAN', resolved_at: null,
            revision: Number(existing.revision) + 1, updated_at: trx.fn.now(),
          })
          reopened++
        }
      }
      await recalculate(trx, planId)
      if (added || reopened) {
        await trx('whatsapp_schedule_block_plans').where({ id: planId }).update({ revision: Number(current.revision) + 1 })
        await audit(trx, 'SCHEDULE_BLOCK_PLAN_REFRESHED', 'schedule_block_plan', planId, { actorId, metadata: { added, reopened } })
      }
    })
    throw fail('A agenda ainda possui pacientes no período. Consulte novamente os pacientes do planejamento antes de bloquear.', 409, 'SCHEDULE_BLOCK_PATIENTS_REMAIN')
  }
  const operation = await writes.execute({ db, branchId, operationKey, kind: 'SCHEDULE_BLOCK', input: { planId, destination, notes: plan.notes }, targetKey: `${branchId}:${destination.scheduleId}:${destination.startDate}`, actorId, executor: () => connector.block(destination, plan.notes) })
  const appointmentId = operation.result?.appointmentId
  await db.transaction(async trx => {
    await trx('whatsapp_schedule_block_plans').where({ id: planId, branch_id: branchId }).update({ status: 'BLOCKED', block_operation_key: operationKey, stenci_block_appointment_id: appointmentId || null, blocked_at: trx.fn.now(), revision: Number(plan.revision) + 1, updated_at: trx.fn.now() })
    await audit(trx, 'SCHEDULE_BLOCK_CONFIRMED', 'schedule_block_plan', planId, { actorId, externalEventId: operationKey, metadata: { appointmentId } })
  })
  return { ...planOutput(await getPlan(db, planId, branchId)), operation }
}

async function releasePlan(db, connector, writes, planId, branchId, operationKey, actorId = null) {
  const plan = await getPlan(db, planId, branchId)
  if (plan.status === 'RELEASED') return { ...planOutput(plan), repeated: true }
  if (plan.status !== 'BLOCKED' || !plan.stenci_block_appointment_id) throw fail('Este planejamento não possui bloqueio confirmado para remover.', 409, 'SCHEDULE_BLOCK_NOT_RELEASEABLE')
  const locator = { appointmentId: plan.stenci_block_appointment_id, date: String(plan.start_date).slice(0, 10), scheduleId: plan.schedule_id }
  const operation = await writes.execute({ db, branchId, operationKey, kind: 'SCHEDULE_BLOCK_RELEASE', input: { planId, locator }, targetKey: `${branchId}:appointment:${locator.appointmentId}`, sourceAppointmentId: locator.appointmentId, actorId, executor: () => connector.releaseBlock(locator) })
  await db.transaction(async trx => {
    await trx('whatsapp_schedule_block_plans').where({ id: planId, branch_id: branchId }).update({ status: 'RELEASED', release_operation_key: operationKey, released_at: trx.fn.now(), revision: Number(plan.revision) + 1, updated_at: trx.fn.now() })
    await audit(trx, 'SCHEDULE_BLOCK_RELEASED', 'schedule_block_plan', planId, { actorId, externalEventId: operationKey })
  })
  return { ...planOutput(await getPlan(db, planId, branchId)), operation }
}

module.exports = { createPlan, preparePlan, persistPlan, listPlans, getPlan, listCases, listPending, recordResponse, patientOptions, rescheduleCase, resolveCase, finalizePlan, releasePlan, planOutput }
