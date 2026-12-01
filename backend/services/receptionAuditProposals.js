const { randomUUID } = require('node:crypto')
const audit = require('./receptionAudit')
const rules = require('./receptionAuditRules')
const recovery = require('./receptionAuditRecovery')
const writes = require('./whatsappAppointmentWrites')
const { localToday } = require('./billingAgendaCollection')
const { fail, parseJson, audit: record } = require('./whatsappAutomation')
const { settings } = require('./whatsappHandoff')
const { timestamp, externalId } = require('../../integrations/stenci/receptionAgendaRead')
const { expenseAssessment, expensePlan } = require('../../integrations/stenci/receptionExpenseTerms')

const locator = row => ({ appointmentId: row.id, date: row.date, scheduleId: row.scheduleId })
const members = (rows, trackExpenses = false) => rows.map(row => ({
  id: row.id, startAt: row.startAt, endAt: row.endAt, status: row.status, scheduleId: row.scheduleId,
  professionalId: row.professionalId, planId: row.planId, specialty: row.specialty, placeId: row.placeId, hasExpenses: row.hasExpenses,
  ...(trackExpenses ? { expenseRevision: row.expenseRevision } : {}),
})).sort((a, b) => a.id.localeCompare(b.id))
const changed = () => fail('A agenda ou a regra mudou. Gere uma nova proposta antes de aplicar.', 409, 'RECEPTION_PROPOSAL_CHANGED')
const invalid = message => fail(message, 422, 'RECEPTION_PROPOSAL_INVALID')
const contactVersion=value=>writes.digest([value.caseId,value.caseToken,value.choice,value.sentAt,value.respondedAt,value.eligibleAt])
const reasonFrom = input => {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason || reason.length > 400) throw invalid('Informe o motivo da correção, com até 400 caracteres.')
  return reason
}
const pastStatuses = ['finished', 'missed', 'rescheduled', 'patient_canceled', 'professional_canceled']
const proposalId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

async function readSeries(stenci, anchor, checkActive, inspect) {
  const read = row => stenci.receptionSeries(locator(row), anchor.patientId, anchor.bundleId, checkActive)
  try {
    return await read(anchor)
  } catch (error) {
    if (!inspect || error.code !== 'STENCI_APPOINTMENT_NOT_FOUND') throw error
    const history = await stenci.receptionHistory(anchor.patientId, checkActive)
    const reference = history.find(row => row.id === anchor.bundleId)
    if (!reference) throw error
    return read(reference)
  }
}

async function seriesState(db, stenci, branchId, anchor, now, checkActive, automatic = false) {
  if (!anchor.bundleId) throw invalid('A série deste agendamento precisa ser conferida no Stenci.')
  const [rows, guides, cases, modalities, configuration] = await Promise.all([
    readSeries(stenci, anchor, checkActive, automatic),
    automatic ? null : audit.guidesFor(db, branchId, [anchor.patientId]),
    audit.casesFor(db, branchId, [anchor.patientId]),
    audit.modalitiesFor(db, branchId),
    settings(db, branchId),
  ])
  const series = audit.withModality(rows, modalities).sort(rules.ordered)
  const activeTherapy = series.some(row => row.date >= localToday(now) && rules.active.has(row.status)) &&
    series.every(row => row.physio && !row.evaluation)
  if (!rules.completeSeries(series) || (!automatic && !activeTherapy))
    throw invalid('A série ativa ou o tipo de atendimento não pôde ser confirmado.')
  const context = audit.guideContext(series, guides?.get(anchor.patientId) || [])
  const patientCases = cases.get(anchor.patientId) || []
  const absence = audit.absenceState(series, patientCases, configuration, now)
  return { series, context, configuration, absence, cases: patientCases, modalities, balance: rules.seriesBalance(series, context.guide, now) }
}

const projection = (row, newStatus) => ({
  id: row.id, startAt: row.startAt, scheduleName: row.scheduleName,
  professionalName: row.professionalName, before: row.status, after: newStatus,
})

async function pastState(stenci, anchor, input, now, history = null) {
  const row = await stenci.receptionAppointment(locator(anchor))
  if (!row || !rules.sameScope(row, anchor) || !rules.canCorrectPastStatus(row, now)) throw changed()
  if (!pastStatuses.includes(input.status)) throw invalid('Escolha a situação verificada deste atendimento.')
  if (input.status === 'missed' && row.arrived) throw invalid('O Stenci registra chegada neste atendimento. Confira a situação antes de marcar falta.')
  let destination = null
  if (input.status === 'rescheduled') {
    history ||= await stenci.receptionHistory(anchor.patientId)
    const other = history.find(item => item.id === input.destinationId && rules.booked.has(item.status) && rules.inFuture(item, now))
    if (!row.bundleId || !other || other.id === row.id || other.scheduleId !== row.scheduleId) throw invalid('Selecione o agendamento que já substitui este horário.')
    destination = await stenci.receptionAppointment(locator(other))
    if (!destination || !rules.sameScope(destination, other) || destination.bundleId !== row.bundleId) throw changed()
  }
  return { row, destination }
}

async function historyForAudit(db, stenci, branchId, anchorId, now = new Date()) {
  const anchor = await audit.getAnchor(db, branchId, anchorId)
  const [history, snapshots] = await Promise.all([
    stenci.receptionHistory(anchor.patientId),
    db('reception_audit_appointments').where({ branch_id: branchId, patient_id: anchor.patientId }).select('snapshot'),
  ])
  const today = localToday(now)
  const cached = new Map(snapshots.map(item => {
    const row = parseJson(item.snapshot)
    return [row.id, row]
  }))
  const futuresByBundle = new Map()
  const displayRow = row => ({ id: row.id, date: row.date, startAt: row.startAt, scheduleId: row.scheduleId, scheduleName: row.scheduleName, status: row.status })
  for (const row of history.filter(item => rules.booked.has(item.status) && rules.inFuture(item, now))) {
    const snapshot = cached.get(row.id)
    if (!snapshot?.bundleId || !rules.sameScope(snapshot, row)) continue
    const group = futuresByBundle.get(snapshot.bundleId) || []
    group.push(displayRow(row))
    futuresByBundle.set(snapshot.bundleId, group)
  }
  return history.filter(row => row.date < today || rules.past(row, now)).sort((a, b) => rules.ordered(b, a)).map(row => {
    const snapshot = cached.get(row.id)
    const bundleId = snapshot && rules.sameScope(snapshot, row) ? snapshot.bundleId : null
    return { ...displayRow(row), editable: rules.canCorrectPastStatus(row, now), arrived: row.arrived,
      provisionalMiss: rules.provisionalMiss(row, today), sameSeries: Boolean(anchor.bundleId && bundleId === anchor.bundleId),
      destinations: bundleId ? (futuresByBundle.get(bundleId) || []).filter(item => item.scheduleId === row.scheduleId) : [] }
  })
}

async function statusChanges(stenci, anchor, edits, now, previous = null) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 12 || edits.some(edit => !externalId(edit?.id)) ||
      new Set(edits.map(edit => edit.id)).size !== edits.length)
    throw invalid('Escolha de 1 a 12 atendimentos anteriores distintos.')
  const history = await stenci.receptionHistory(anchor.patientId)
  const entries = []
  const destinations = new Set()
  for (const edit of edits) {
    const row = history.find(item => item.id === edit.id && item.patientId === anchor.patientId)
    const prior = previous?.find(entry => entry.row.id === edit.id)
    if (!row || (prior && !rules.sameScope(row, prior.row))) throw changed()
    const result = await pastState(stenci, row, edit, now, history)
    if (prior && (prior.row.bundleId !== result.row.bundleId ||
        (prior.destination && (!result.destination || !rules.sameScope(result.destination, prior.destination))))) throw changed()
    if (result.destination) {
      if (destinations.has(result.destination.id)) throw invalid('Use um horário de substituição diferente em cada remarcação.')
      destinations.add(result.destination.id)
    }
    entries.push({ ...result, status: edit.status })
  }
  return entries
}

function conflictsWith(target, period) {
  const start = timestamp(target.startDate), end = timestamp(target.endDate)
  const otherStart = timestamp(period.startDate), otherEnd = timestamp(period.endDate)
  return Number.isFinite(otherEnd) && otherEnd > otherStart ? start < otherEnd && otherStart < end : otherStart >= start && otherStart < end
}

async function automaticState(stenci, anchor, state, now, previous, checkActive, inspect = false) {
  const history = audit.withModality(await stenci.receptionHistory(anchor.patientId, checkActive), state.modalities)
  const seriesIds = new Set(state.series.map(row => row.id))
  const appointments = [...history.filter(row => !seriesIds.has(row.id)), ...state.series]
  if (audit.hasConsecutiveAbsences(appointments, state.configuration, now)) {
    const issue = rules.AUTOMATIC_ABSENCE_ISSUE
    if (inspect) return { eligible: null, history, issue }
    throw fail(issue, 409, 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE')
  }
  const eligible = rules.automaticReplacement(state.series, state.balance, history, state.cases, state.absence, now, previous)
  if (!eligible || eligible.issue) {
    if (inspect) return { eligible, history }
    if (eligible) throw invalid(eligible.issue)
    throw fail(state.balance.deficit ? 'A série atual já não atende aos critérios da correção automática.' :
      'O Stenci já registra o saldo completo da série.', 409, 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE')
  }
  const occupied = history.filter(row => rules.active.has(row.status) && !rules.past(row, now))
    .map(row => ({ startDate: row.startAt, endDate: row.endAt }))
  const after = occupied.reduce((latest, row) => Math.max(latest, timestamp(row.endDate || row.startDate)), +now)
  return { ...eligible, eligible, history, after, conflicts: target => occupied.some(row => conflictsWith(target, row)) }
}

function balanceAllowed(state) {
  if (state.context.ambiguous) throw invalid('Confirme o vínculo da guia antes de corrigir o saldo.')
  if (state.balance.problems.length) throw invalid(state.balance.problems[0])
}

function refillAllowed(state, confirmed) {
  balanceAllowed(state)
  if (!rules.canRefillBalance(state.absence, confirmed)) throw invalid(state.absence.contact.choice === 'STOP_TREATMENT'
    ? 'O paciente informou que quer interromper o tratamento.'
    : 'Confirme que o paciente vai continuar o tratamento.')
}

async function replacementSlots(stenci, plan, state, root, count, now, automatic, batch) {
  const excluded = target => automatic?.conflicts(target) || batch?.targets.some(row =>
    (row.scheduleId === target.scheduleId || row.professionalId === target.professionalId || row.patientId === plan.anchor.patientId) && conflictsWith(target, row))
  await batch?.onPhase?.('SLOTS')
  const fitInOptions = []
  const targets = await stenci.receptionSlots([root, ...state.series.filter(row => row.id !== root.id)], count, now, excluded, {
    allowReference: !plan.automatic,
    after: automatic?.after,
    onProgress: batch?.onPhase ? progress => batch.onPhase('SLOTS', progress) : undefined,
    checkActive: batch?.checkActive,
    onFitIn: plan.automatic ? option => fitInOptions.push(option) : undefined,
  })
  if (targets.some(excluded)) throw changed()
  const missing = count - targets.length
  const normalDates = new Set(targets.map(row => row.date))
  const fitIns = fitInOptions.filter(row => !normalDates.has(row.date)).slice(0, missing)
  const rows = targets.map(target => ({ id: target.startDate, startAt: target.startDate,
    scheduleName: target.scheduleName, professionalName: target.professionalName, after: 'scheduled' }))
  return { targets, rows, fitIns, missing }
}

function fitInNotice(missing, count) {
  return `Faltam ${missing} de ${count} vagas normais. Um eventual encaixe precisa de aprovação e conferência da recepção no Stenci.`
}

async function automaticReview(db, stenci, branchId, anchorId, now = new Date()) {
  const anchor = await audit.getAnchor(db, branchId, anchorId)
  const state = await seriesState(db, stenci, branchId, anchor, now, undefined, true)
  const { series, balance } = state
  let previous = await rules.replacementOperations(db, branchId, series.map(row => row.id))
  let recoveryIssue = null
  if (previous.some(row => row.status !== 'SUCCEEDED' && recovery.replacementParent(row.operation_key))) {
    try {
      const checked = await recovery.reconcile(db, stenci, branchId, null, anchor, series, previous, now, { readOnly: true })
      previous = previous.flatMap(row => {
        const result = checked.get(row.operation_key)
        return result?.status === 'FAILED' ? [] : [{ ...row, status: result?.status || row.status }]
      })
    } catch (error) {
      if (error.code !== 'RECEPTION_REPLACEMENT_RECOVERY_UNVERIFIED') throw error
      recoveryIssue = error.message
    }
  }
  const live = await automaticState(stenci, anchor, state, now, previous, undefined, true)
  const eligible = live.eligible
  const currentSeries = audit.seriesReview(anchor, series, eligible?.evaluation, now)
  const collectedSeries = await audit.seriesForAudit(db, branchId, anchorId, now)
  const review = {
    candidate: Boolean(eligible),
    series: currentSeries,
    changed: writes.digest(currentSeries) !== writes.digest(collectedSeries),
    balance: { ...balance, stale: balance.stale.length, lost: balance.lost.length },
  }
  if (!eligible) return { ...review, issue: live.issue || 'A série atual já não atende aos critérios da correção automática.' }
  const plan = rules.automaticPlan(series, eligible.evaluation, balance, eligible.misses, now, live.history)
  if (eligible.issue || recoveryIssue) return { ...review, plan, issue: recoveryIssue || eligible.issue }
  const finance = expenseAssessment(series, now)
  if (finance.problem) return { ...review, plan, issue: finance.problem }
  try {
    const slots = await replacementSlots(stenci, { anchor, automatic: true }, state, rules.replicationRoot(series), balance.deficit, now, live)
    return { ...review, plan, rows: slots.rows, fitIns: slots.fitIns, issue: slots.missing ? fitInNotice(slots.missing, balance.deficit) : null }
  } catch (error) {
    if (error.code !== 'RECEPTION_PATTERN_UNKNOWN') throw error
    return { ...review, plan, issue: error.message }
  }
}

async function propose(db, stenci, branchId, actorId, input, now = new Date(), batch = null) {
  if (!['STATUS', 'STATUS_BATCH', 'CANCEL', 'EXCESS', 'REPLACE', 'GUIDE'].includes(input.action)) throw invalid('Ação de auditoria inválida.')
  const anchor = await audit.getAnchor(db, branchId, input.appointmentId)
  const reason = ['STATUS', 'STATUS_BATCH', 'CANCEL', 'EXCESS', 'GUIDE'].includes(input.action) ? reasonFrom(input) : null
  const plan = { action: input.action, anchor, reason }
  let display
  if (input.action === 'STATUS') {
    const state = await pastState(stenci, anchor, input, now)
    Object.assign(plan, { source: state.row, status: input.status, destinationId: state.destination?.id || null, destination: state.destination })
    display = { rows: [projection(state.row, plan.status)], destination: state.destination ? projection(state.destination, state.destination.status) : null }
  } else if (input.action === 'STATUS_BATCH') {
    plan.statusChanges = await statusChanges(stenci, anchor, input.edits, now)
    display = { rows: plan.statusChanges.map(({ row, status, destination }) => ({
      ...projection(row, status), replacementAt: destination?.startAt || null,
    })) }
  } else {
    const state = await seriesState(db, stenci, branchId, anchor, now, batch?.checkActive, input.action === 'REPLACE' && input.automatic === true)
    const { series, context, balance, absence, configuration } = state
    Object.assign(plan, { expected: members(series), settingsRevision: configuration.revision, guide: context.guide })
    if (input.action === 'GUIDE') {
      const candidate = context.candidates.find(item => item.id === Number(input.guideId))
      if (context.guide || !candidate) throw invalid('Escolha uma guia disponível do mesmo paciente.')
      plan.candidate = candidate
      display = { guide: candidate, target: candidate.authorizedSessions || 10, rows: series.map(row => projection(row, row.status)) }
    } else if (input.action === 'CANCEL') {
      if (!absence.misses.length || !rules.canCancelAbsenceInReception(absence.contact) || !absence.future.length) throw invalid('O caso não permite cancelar os horários reservados.')
      const withoutPatientConfirmation = absence.contact.choice !== 'STOP_TREATMENT'
      Object.assign(plan, { contact: absence.contact, missIds: absence.misses.map(row => row.id), sources: absence.future,
        status: withoutPatientConfirmation ? 'professional_canceled' : 'patient_canceled' })
      display = { rows: plan.sources.map(row => projection(row, plan.status)), contact: absence.contact, misses: plan.missIds.length, withoutPatientConfirmation }
    } else if (input.action === 'EXCESS') {
      balanceAllowed(state)
      const sources = series.filter(row => rules.booked.has(row.status) && rules.inFuture(row, now))
        .sort((a, b) => rules.ordered(b, a)).slice(0, balance.excess).sort(rules.ordered)
      if (!sources.length) throw invalid('O excesso não está em horários futuros que possam ser cancelados.')
      Object.assign(plan, { sources, status: 'professional_canceled' })
      display = { rows: sources.map(row => projection(row, plan.status)), target: balance.target, finished: balance.finished, reserved: balance.reserved }
    } else {
      plan.automatic = input.automatic === true
      if (plan.automatic) plan.automaticPolicy = rules.AUTOMATIC_POLICY
      if (batch) plan.batchId = batch.id
      plan.continueTreatment = input.continueTreatment === true
      plan.contact = absence.contact
      if (!plan.automatic) refillAllowed(state, plan.continueTreatment)
      await batch?.onPhase?.('HISTORY')
      const seriesIds = series.map(row => row.id)
      let previous = await rules.replacementOperations(db, branchId, seriesIds)
      if (plan.automatic && batch?.execute) {
        const resolved = await recovery.reconcile(db, stenci, branchId, actorId, anchor, series, previous, now)
        if (resolved.size) {
          if ([...resolved.values()].some(entry => entry.result?.appointmentId)) await remember(db, branchId, series)
          previous = await rules.replacementOperations(db, branchId, seriesIds)
        }
      }
      const automatic = plan.automatic ? await automaticState(stenci, anchor, state, now, previous, batch?.checkActive) : null
      if (!balance.deficit || context.guide?.treatmentStatus === 'COMPLETED') throw invalid('A série não tem saldo aberto para reposição.')
      const root = rules.replicationRoot(series)
      if (!root) throw invalid('A agenda, o profissional e o plano da série precisam de conferência antes de replicar.')
      await batch?.onPhase?.('PROCEDURE')
      const finance = expenseAssessment(series, now)
      if (finance.problem) throw invalid(finance.problem)
      plan.expenseTerms = finance.terms
      if (plan.expenseTerms) plan.expected = members(series, true)
      if (previous.some(row => row.status !== 'SUCCEEDED')) throw invalid('Existe uma gravação anterior desta série aguardando conferência.')
      const count = Math.min(balance.deficit, 12)
      const claimed = rules.claimedReplacements(previous)
      if (automatic) plan.missedSources = series.filter(row => rules.provisionalMiss(row, localToday(now)))
      const origins = automatic?.sources || rules.replacementSources(series, claimed, count, now)
      const sources = origins.map(source => ({
        source, appendOnly: false, preservePastSource: !automatic && rules.provisionalMiss(source, localToday(now)),
      }))
      // A série completa pode conter cancelamentos da clínica e horários já repostos.
      // A diferença continua sendo apurada pelo saldo, sem reescrever essas ocorrências.
      while (!plan.automatic && sources.length < count) sources.push({ source: root, appendOnly: true })
      const { targets, rows, fitIns, missing } = await replacementSlots(stenci, plan, state, root, count, now, automatic, batch)
      if (plan.automatic && missing) throw Object.assign(
        fail('Não foi possível repor todo o saldo. ' + fitInNotice(missing, count), 409, 'RECEPTION_FIT_IN_REVIEW'),
        { rows, fitIns },
      )
      if (!targets.length) throw invalid('O Stenci não apresentou vagas compatíveis no horário da série.')
      plan.steps = targets.map((target, index) => ({ ...sources[index], target }))
      display = { rows, target: balance.target, finished: balance.finished, reserved: balance.reserved, remaining: balance.deficit - targets.length,
         missedSources: plan.missedSources?.map(row => projection(row, 'missed')),
         preservesPastStatuses: plan.steps.some(step => step.preservePastSource), preservesExpenses: Boolean(plan.expenseTerms) }
    }
  }
  const id = randomUUID(), expires = batch?.expires || new Date(+now + 10 * 60000)
  await batch?.onPhase?.('PROPOSAL')
  await db('reception_audit_proposals').insert({ id, branch_id: branchId, actor_id: actorId, snapshot: JSON.stringify(plan), expires_at: expires })
  const notifications=require('./whatsappPatientNotifications')
  const notification=plan.action==='CANCEL' && plan.contact.canCancel
    ? {message:(plan.contact.choice==='STOP_TREATMENT'?notifications.stoppedMessage:notifications.message)(anchor.patientName),configuration:{enabled:(await notifications.settings(db,branchId)).enabled}}
    : null
  return { id, action: plan.action, patientName: anchor.patientName, reason, expiresAt: expires.toISOString(), ...display, notification,
    ...(batch ? { targets: plan.steps.map(step => ({ ...step.target, patientId: anchor.patientId })) } : {}) }
}

async function remember(db, branchId, rows) {
  const affected = [...new Set(rows.map(row => row.date))].sort()
  await db.transaction(async trx => {
    for (const date of affected) await trx('reception_audit_days').insert({ branch_id: branchId, service_date: date })
      .onConflict(['branch_id', 'service_date']).ignore()
    await trx('reception_audit_days').where({ branch_id: branchId }).whereIn('service_date', affected).orderBy('service_date').forUpdate()
    for (let offset = 0; offset < rows.length; offset += 100) {
      await trx('reception_audit_appointments').insert(rows.slice(offset, offset + 100).map(({ expenseRevision, expenseTerms, expenseCopyable, ...row }) => ({
        branch_id: branchId, service_date: row.date, appointment_id: row.id, patient_id: row.patientId, status: row.status, snapshot: JSON.stringify(row),
      }))).onConflict(['branch_id', 'appointment_id']).merge()
    }
    await trx('reception_audit_days').where({ branch_id: branchId }).whereIn('service_date', affected)
      .update({ collected_at: new Date(), retry_at: null, error_code: 'RECEPTION_REFRESH_REQUIRED' })
  })
}

async function apply(db, stenci, branchId, actorId, id, confirmed, now = new Date(), batch = null) {
  if (!proposalId.test(id) || confirmed !== true) throw invalid('Confirme a proposta exibida antes de aplicar.')
  const saved = await db('reception_audit_proposals').where({ id, branch_id: branchId, actor_id: actorId }).first()
  if (!saved) throw fail('Proposta não encontrada para esta conta.', 404, 'RECEPTION_PROPOSAL_NOT_FOUND')
  const plan = parseJson(saved.snapshot)
  if (!plan.anchor || (plan.batchId || null) !== (batch?.id || null)) throw invalid('Confirme esta correção na proposta correspondente.')
  const operationKey = 'reception:' + id
  const prior = await writes.getOperation(db, branchId, operationKey).catch(error => {
    if (error.code !== 'STENCI_OPERATION_NOT_FOUND') throw error
    return null
  })
  if (prior?.status === 'SUCCEEDED') return prior.result
  if (plan.automatic && plan.automaticPolicy !== rules.AUTOMATIC_POLICY) throw changed()
  if (+new Date(saved.expires_at) <= +(batch?.approvedAt || now)) throw changed()
  await require('./whatsappPatientNotifications').prepare(db,branchId,id,plan)
  const result = await writes.execute({
    db, branchId, actorId, operationKey, kind: 'RECEPTION_' + plan.action,
    input: { proposalId: id, action: plan.action, reason: plan.reason },
    targetKey: branchId + ':reception-patient:' + plan.anchor.patientId, executor: async () => {
      if (plan.action === 'STATUS') {
        const state = await pastState(stenci, plan.source, plan, now)
        if (plan.destination && (!state.destination || !rules.sameScope(plan.destination, state.destination))) throw changed()
        return applyStatuses(db, stenci, branchId, actorId, operationKey, plan, [state.row], 'past')
      }
      if (plan.action === 'STATUS_BATCH') {
        const edits = plan.statusChanges.map(entry => ({
          id: entry.row.id, status: entry.status, destinationId: entry.destination?.id || null,
        }))
        const states = await statusChanges(stenci, plan.anchor, edits, now, plan.statusChanges)
        return applyStatuses(db, stenci, branchId, actorId, operationKey, { ...plan, statusChanges: states }, states.map(entry => entry.row), 'past')
      }
      const state = await seriesState(db, stenci, branchId, plan.anchor, now, undefined, plan.automatic === true)
      if (writes.digest(members(state.series, Boolean(plan.expenseTerms))) !== writes.digest(plan.expected) ||
          writes.digest(state.context.guide) !== writes.digest(plan.guide) ||
          state.configuration.revision !== plan.settingsRevision) throw changed()
      if (plan.action === 'GUIDE') return linkGuide(db, branchId, actorId, plan, state.context, now)
      if (plan.action === 'CANCEL') {
        if (!rules.canCancelAbsenceInReception(state.absence.contact) || contactVersion(state.absence.contact) !== contactVersion(plan.contact) ||
            writes.digest(state.absence.future.map(row => row.id)) !== writes.digest(plan.sources.map(row => row.id)) ||
            writes.digest(state.absence.misses.map(row => row.id)) !== writes.digest(plan.missIds)) throw changed()
        return applyStatuses(db, stenci, branchId, actorId, operationKey, plan, plan.sources, 'future')
      }
      if (plan.contact && contactVersion(plan.contact) !== contactVersion(state.absence.contact)) throw changed()
      if (plan.action === 'EXCESS') {
        balanceAllowed(state)
        if (state.balance.excess < plan.sources.length || plan.sources.some(row => !rules.inFuture(row, now))) throw changed()
        return applyStatuses(db, stenci, branchId, actorId, operationKey, plan, plan.sources, 'future')
      }
      refillAllowed(state, plan.continueTreatment === true)
      if (state.balance.deficit < plan.steps.length || state.context.guide?.treatmentStatus === 'COMPLETED') throw changed()
      const finance = expensePlan(state.series, now)
      if (!finance || finance.terms !== (plan.expenseTerms || null)) throw changed()
      const previous = await rules.replacementOperations(db, branchId, state.series.map(row => row.id))
      if (previous.some(row => row.status !== 'SUCCEEDED')) throw changed()
      if (plan.automatic) {
        if (state.balance.deficit !== plan.steps.length) throw changed()
        const eligible = await automaticState(stenci, plan.anchor, state, now, previous)
        if (plan.steps.some((step, index) => step.source.id !== eligible.sources[index]?.id ||
          timestamp(step.target.startDate) < eligible.after || eligible.conflicts(step.target))) throw changed()
        if (plan.missedSources && plan.missedSources.some(source =>
          !state.series.some(row => rules.sameScope(source, row) && rules.provisionalMiss(row, localToday(now)))))
          throw changed()
      }
      const root = rules.replicationRoot(state.series)
      if (!root) throw changed()
      await stenci.receptionVerifySlots([root], plan.steps.map(step => step.target))
      const missed = plan.missedSources || []
      if (!missed.length) return applySteps(db, stenci, branchId, actorId, operationKey, plan, state.series)
      const marked = await applyStatuses(db, stenci, branchId, actorId, operationKey,
        { ...plan, status: 'missed', reason: 'Falta identificada na correção automática da série.' }, missed, 'past')
      if (marked.status !== 'SUCCEEDED') return { ...marked, applied: 0, intended: plan.steps.length, markedMissed: marked.applied }
      const markedIds = new Set(missed.map(row => row.id))
      const updated = state.series.map(row => markedIds.has(row.id) ? { ...row, status: 'missed' } : row)
      try {
        const result = await applySteps(db, stenci, branchId, actorId, operationKey,
          { ...plan, expected: members(updated, Boolean(plan.expenseTerms)) }, updated)
        return { ...result, markedMissed: marked.applied }
      } catch (error) {
        return { status: 'PARTIAL', applied: 0, intended: plan.steps.length, markedMissed: marked.applied,
          errorCode: error.code || 'RECEPTION_PARTIAL', detail: error.status ? error.message : 'Confira as faltas registradas e as reposições no Stenci.' }
      }
    },
  })
  await require('./whatsappPatientNotifications').complete(db,branchId,id,result.result)
  return result.result
}

async function linkGuide(db, branchId, actorId, plan, context, now) {
  const candidate = context.candidates.find(row => row.id === plan.candidate.id)
  if (!candidate || writes.digest(candidate) !== writes.digest(plan.candidate)) throw changed()
  await db.transaction(async trx => {
    const process = await trx('guide_processes as g').join('patients as p', 'p.id', 'g.patient_id')
      .where({ 'g.id': candidate.id, 'p.external_source': 'STENCI', 'p.external_id': plan.anchor.patientId }).whereNull('g.deleted_at')
      .select('g.id', 'g.authorized_sessions', 'g.authorization_status').forUpdate().first()
    if (!process || (Number(process.authorized_sessions) || null) !== candidate.authorizedSessions || process.authorization_status !== candidate.authorizationStatus ||
        await trx('reception_audit_guide_links').where({ branch_id: branchId }).andWhere(query => query.where('bundle_id', plan.anchor.bundleId).orWhere('process_id', candidate.id)).first()) throw changed()
    await trx('reception_audit_guide_links').insert({ branch_id: branchId, bundle_id: plan.anchor.bundleId, process_id: candidate.id, linked_by: actorId, linked_at: now })
    await record(trx, 'RECEPTION_GUIDE_LINKED', 'guide_process', candidate.id, { actorId, metadata: { bundleId: plan.anchor.bundleId, reason: plan.reason } })
  })
  return { status: 'SUCCEEDED', applied: 1, intended: 1 }
}

async function applyStatuses(db, stenci, branchId, actorId, operationKey, plan, rows, mode) {
  let applied = 0
  for (const row of rows) {
    try {
      const edit = plan.statusChanges?.find(entry => entry.row.id === row.id)
      const status = edit?.status || plan.status
      const destinationId = edit?.destination?.id || plan.destinationId || null
      const entry = await writes.execute({
        db, branchId, actorId, operationKey: operationKey + ':status:' + row.id, kind: 'RECEPTION_APPOINTMENT_STATUS',
        input: { appointmentId: row.id, status, reason: plan.reason, destinationId },
        targetKey: branchId + ':appointment:' + row.id, sourceAppointmentId: row.id,
        executor: async () => {
          if (plan.action === 'CANCEL') {
            const cases = await audit.casesFor(db, branchId, [row.patientId])
            const configuration = await settings(db, branchId)
            const contact = rules.absenceContact(plan.missIds.map(id => ({ id })), cases.get(row.patientId) || [], configuration.absenceResponseWaitingHours, new Date())
            if (!rules.canCancelAbsenceInReception(contact) || configuration.revision !== plan.settingsRevision || contactVersion(contact) !== contactVersion(plan.contact)) throw changed()
          }
          const value = await stenci.receptionSetStatus(row, status, mode)
          return { id: value.id, status: value.status }
        },
      })
      applied++
      await remember(db, branchId, [{ ...row, status: entry.result.status }])
    } catch (error) {
      if (!applied && error.code !== 'STENCI_WRITE_AMBIGUOUS') throw error
      return { status: 'PARTIAL', applied, intended: rows.length, errorCode: error.code || 'RECEPTION_PARTIAL', detail: error.status ? error.message : 'Atualize a auditoria e confira o resultado no Stenci.' }
    }
  }
  return { status: 'SUCCEEDED', applied, intended: rows.length }
}

async function applySteps(db, stenci, branchId, actorId, operationKey, plan, series) {
  const expected = [...plan.expected], root = series.find(row => row.id === plan.anchor.bundleId)
  const verified = [...series]
  let applied = 0
  for (const [index, step] of plan.steps.entries()) {
    try {
      const { source, target, appendOnly, preservePastSource } = step
      const result = await writes.execute({
        db, branchId, actorId, operationKey: operationKey + ':replace:' + index,
        kind: appendOnly ? 'RECEPTION_SERIES_APPEND' : 'SERIES_REPLACEMENT',
        input: { source: locator(source), target, proposalId: operationKey },
        targetKey: branchId + ':' + target.scheduleId + ':' + target.startDate,
        sourceAppointmentId: source.id, oncePerSource: !appendOnly,
        executor: async () => {
          const [guides, cases, configuration] = await Promise.all([
            plan.automatic ? null : audit.guidesFor(db, branchId, [source.patientId]),
            audit.casesFor(db, branchId, [source.patientId]), settings(db, branchId),
          ])
          const context = audit.guideContext(series, guides?.get(source.patientId) || [])
          const absence = audit.absenceState(series, cases.get(source.patientId) || [], configuration, new Date())
          if (context.ambiguous || writes.digest(context.guide) !== writes.digest(plan.guide) || configuration.revision !== plan.settingsRevision ||
              (plan.contact && contactVersion(plan.contact) !== contactVersion(absence.contact)) ||
              !rules.canRefillBalance(absence, plan.continueTreatment === true)) throw changed()
          return stenci.replicateAppointment(locator(source), target, source.patientId,
            { expectedMembers: expected, appendOnly, preservePastSource, expectedExpenseTerms: plan.expenseTerms })
        },
      })
      const value = result.result
      const created = { ...root, id: value.appointmentId, status: value.status, startAt: value.startDate, endAt: value.endDate, date: target.date, current: value.bundle.current, total: value.total, arrived: false, createdAt: null,
        ...(Object.hasOwn(value, 'placeId') ? { placeId: value.placeId } : {}),
        ...(plan.expenseTerms ? { expenseRevision: value.expenseRevision } : {}) }
      expected.push(members([created], Boolean(plan.expenseTerms))[0])
      verified.push(created)
      applied++
      await remember(db, branchId, verified.map(row => ({ ...row, total: value.total })))
    } catch (error) {
      if (!applied && error.code !== 'STENCI_WRITE_AMBIGUOUS') throw error
      const detail = plan.automatic && error.code === 'STENCI_WRITE_AMBIGUOUS'
        ? 'O Stenci ainda não confirmou esta reposição. O Realmed vai verificar o resultado ao corrigir novamente.'
        : error.status ? error.message : 'Atualize a auditoria e confira o resultado no Stenci.'
      return { status: 'PARTIAL', applied, intended: plan.steps.length, errorCode: error.code || 'RECEPTION_PARTIAL', detail }
    }
  }
  return { status: 'SUCCEEDED', applied, intended: plan.steps.length }
}

async function executionResult(db, branchId, actorId, id) {
  if (!proposalId.test(id)) throw invalid('Proposta inválida.')
  const row = await db('reception_audit_proposals').where({ id, branch_id: branchId, actor_id: actorId })
    .first('execution_state', 'execution_result', 'started_at')
  if (!row) throw fail('Proposta não encontrada para esta conta.', 404, 'RECEPTION_PROPOSAL_NOT_FOUND')
  if(row.execution_result)await require('./whatsappPatientNotifications').complete(db,branchId,id,parseJson(row.execution_result))
  const notification=await require('./whatsappPatientNotifications').forProposal(db,branchId,id)
  if (row.execution_result) return {...parseJson(row.execution_result),notification}
  if (row.execution_state === 'PENDING') {
    const operation = await writes.getOperation(db, branchId, 'reception:' + id).catch(error => {
      if (error.code !== 'STENCI_OPERATION_NOT_FOUND') throw error
      return null
    })
    if (operation?.status === 'SUCCEEDED') return {...operation.result,notification}
    if (operation?.status === 'AMBIGUOUS' || Date.now() - +new Date(row.started_at) > 25 * 60000)
      return { status: 'UNCERTAIN', detail: 'A aplicação precisa ser conferida no Stenci antes de gerar outra correção.' }
  }
  return { status: row.execution_state }
}

async function startApply(db, stenci, branchId, actorId, id, confirmed, now = new Date()) {
  if (!proposalId.test(id) || confirmed !== true) throw invalid('Confirme a proposta exibida antes de aplicar.')
  const scope = { id, branch_id: branchId, actor_id: actorId }
  const claimed = await db('reception_audit_proposals').where(scope).where({ execution_state: 'READY' }).where('expires_at', '>', now)
    .whereRaw("JSON_EXTRACT(snapshot, '$.anchor') IS NOT NULL AND JSON_EXTRACT(snapshot, '$.batchId') IS NULL")
    .update({ execution_state: 'PENDING', started_at: now })
  if (!claimed) {
    const current = await executionResult(db, branchId, actorId, id)
    if (current.status === 'READY') throw changed()
    return current
  }
  void (async () => {
    let result
    try {
      result = await apply(db, stenci, branchId, actorId, id, true, now)
    } catch (error) {
      result = { status: 'FAILED', detail: error.status ? error.message : 'Não foi possível confirmar a aplicação. Confira a auditoria.',
        errorCode: error.code || 'RECEPTION_APPLY_FAILED' }
    }
    await db('reception_audit_proposals').where(scope).update({
      execution_state: result.status, execution_result: JSON.stringify(result),
    })
  })().catch(error => console.error('[Auditoria da recepção]', error.code || error.name))
  return { status: 'PENDING' }
}

module.exports = { propose, apply, members, startApply, executionResult, historyForAudit, automaticReview }
