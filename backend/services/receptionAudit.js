const { dateText, daysBetween, localToday } = require('./billingAgendaCollection')
const { period, reportPeriod, fresh, coveredForHistory } = require('./receptionAuditCollection')
const { parseJson, fail } = require('./whatsappAutomation')
const { settings } = require('./whatsappHandoff')
const rules = require('./receptionAuditRules')
const { externalId, timestamp } = require('../../integrations/stenci/receptionAgendaRead')

const by = (rows, keyFor) => {
  const result = new Map()
  for (const row of rows) {
    const key = keyFor(row)
    if (!result.has(key)) result.set(key, [])
    result.get(key).push(row)
  }
  return result
}

async function casesFor(db, branchId, patientIds) {
  if (!patientIds.length) return new Map()
  const contacts = db('whatsapp_absence_contacts').groupBy('case_id').select('case_id')
    .min({ sent_at: 'sent_at' }).max({ last_sent_at: 'sent_at' }).as('ct')
  const rows = await db('whatsapp_absence_cases as c')
    .join('whatsapp_absence_batches as b', 'b.id', 'c.batch_id')
    .leftJoin(contacts, 'ct.case_id', 'c.id')
    .where('b.branch_id', branchId).whereIn('c.patient_external_id', patientIds)
    .select('c.id','c.case_token','c.patient_name','c.phone','c.response_text', 'c.patient_external_id', 'c.choice', 'c.responded_at', 'c.absence_snapshot','b.report_date', 'ct.sent_at', 'ct.last_sent_at')
    .orderBy('b.report_date', 'desc').orderBy('c.id', 'desc')
  const enriched=await require('./whatsappContactEvents').enrich(db,rows)
  return by(enriched.map(row => ({
    ...row,
    patientId: row.patient_external_id,
    choice: row.choice, sentAt: row.sent_at, lastSentAt: row.last_sent_at,
    respondedAt: row.responded_at ? new Date(row.responded_at).toISOString() : null,
    ids: (parseJson(row.absence_snapshot)?.history || []).map(item => item.id).filter(externalId),
  })), row => row.patientId)
}

async function guidesFor(db, branchId, patientIds) {
  if (!patientIds.length) return new Map()
  const rows = await db('guide_processes as g').join('patients as p', 'p.id', 'g.patient_id')
    .leftJoin('reception_audit_guide_links as l', function () {
      this.on('l.process_id', '=', 'g.id').andOnVal('l.branch_id', '=', branchId)
    }).where('p.external_source', 'STENCI').whereIn('p.external_id', patientIds)
    .whereNull('g.deleted_at')
    .select('p.external_id', 'g.id', 'g.guide_number', 'g.authorized_sessions', 'g.authorization_status',
      'g.treatment_status', 'g.expected_start_date', 'g.assessment_date', 'l.bundle_id')
    .orderBy('g.id', 'desc')
  return by(rows.map(row => ({
    patientId: row.external_id, id: Number(row.id), bundleId: row.bundle_id,
    number: Number(row.guide_number || 1), authorizedSessions: Number(row.authorized_sessions) || null,
    authorizationStatus: row.authorization_status, treatmentStatus: row.treatment_status,
    date: row.expected_start_date ? dateText(row.expected_start_date) : row.assessment_date ? dateText(row.assessment_date) : null,
  })), row => row.patientId)
}

async function modalitiesFor(db, branchId) {
  const rows = await db('whatsapp_service_mappings').where({ branch_id: branchId, active: true }).select('schedule_id', 'modality')
  return new Map(rows.map(row => [row.schedule_id, row.modality]))
}
const physio = (row, modalities) => !row.evaluation &&
  (modalities.has(row.scheduleId) ? modalities.get(row.scheduleId) === 'PHYSIOTHERAPY' : row.physio)
const withModality = (rows, modalities) => rows.map(row => ({ ...row, physio: physio(row, modalities) }))

function guideContext(rows, guides) {
  const bundleId = rows[0]?.bundleId
  const guide = bundleId ? guides.find(row => row.bundleId === bundleId) || null : null
  // An open continuation or a guide starting during this series may account
  // for some of its rows. Do not assign it by patient alone.
  const rootDate = rows.find(row => row.id === bundleId)?.date || rows[0]?.date
  const eligible = guides.filter(row => !row.bundleId &&
    (row.treatmentStatus !== 'COMPLETED' || !row.date || row.date >= rootDate))
  return { guide, candidates: eligible, ambiguous: !guide && eligible.length > 0 }
}

function absenceState(rows, cases, configuration, now) {
  const misses = rules.absenceEpisode(rows, now, configuration.absenceMinimumMisses)
  const contact = rules.absenceContact(misses, cases, configuration.absenceResponseWaitingHours, now)
  return { misses, contact, future: rows.filter(row => rules.booked.has(row.status) && rules.inFuture(row, now)).sort(rules.ordered) }
}

const seriesGroup = row => row.bundleId || 'unlinked:' + row.scheduleId

function hasConsecutiveAbsences(rows, configuration, now) {
  const therapy = rows.filter(row => row.physio)
  const qualifies = sessions => sessions.some(row => rules.booked.has(row.status) && rules.inFuture(row, now)) &&
    rules.absenceEpisode(sessions, now, configuration.absenceMinimumMisses).length > 0
  return qualifies(therapy) || [...by(therapy, seriesGroup).values()].some(qualifies)
}

function patientAlerts(rows, guides, cases, modalities, configuration, window, now, coveredDates, operations = []) {
  const alerts = []
  const active = rows.filter(row => row.date >= window.today && rules.active.has(row.status))
  if (!active.length) return alerts
  const patient = { patientId: active[0].patientId, patientName: active[0].patientName || 'Paciente sem nome' }
  for (const row of rows.filter(row => rules.canCorrectPastStatus(row, now))) {
    alerts.push({ ...patient, key: 'past:' + row.id, type: 'PAST', anchorId: row.id, row, action: 'STATUS',
      future: row.bundleId ? active.filter(item => item.bundleId === row.bundleId && rules.booked.has(item.status) && rules.inFuture(item, now)).sort(rules.ordered) : [],
      detail: 'Horário passado ainda ' + (row.status === 'scheduled' ? 'agendado.' : 'confirmado.') +
        (rules.provisionalMiss(row, window.today) ? ' Conta como falta na Auditoria.' : '') })
  }
  const allRows = withModality(rows, modalities)
  const hasAbsences = hasConsecutiveAbsences(allRows, configuration, now)
  const grouped = by(allRows.map(row => ({ ...row, group: seriesGroup(row) })), row => row.group)
  for (const [group, raw] of grouped) {
    const series = raw.sort(rules.ordered)
    const bundleId = series[0].bundleId
    if (!series.some(row => row.physio && row.date >= window.today && rules.active.has(row.status))) continue
    const therapy = series.filter(row => row.physio)
    const absence = absenceState(therapy, cases, configuration, now)
    const anchor = absence.future[0] || therapy.find(row => row.date >= window.today && rules.active.has(row.status))
    if (!anchor) continue
    const spanCovered = absence.misses.length && daysBetween(absence.misses[0].date, window.today).every(day => coveredDates.has(day))
    if (absence.misses.length && absence.future.length && spanCovered) {
      alerts.push({ ...patient, key: 'absence:' + group + ':' + patient.patientId, type: 'ABSENCE', anchorId: anchor.id, row: anchor,
        misses: absence.misses, future: absence.future, contact: absence.contact,
        action: bundleId && rules.completeSeries(series) && series.every(row => row.physio) && rules.canCancelAbsenceInReception(absence.contact) ? 'CANCEL' : null,
        detail: absence.misses.length + ' faltas consecutivas · ' + absence.future.length + ' horários ocupados' })
    }
    const context = guideContext(series, guides)
    const balance = rules.seriesBalance(series, context.guide, now)
    if (!hasAbsences) {
      const automaticBalance = rules.seriesBalance(series, null, now)
      const seriesIds = new Set(series.map(row => row.id))
      const replacements = operations.filter(row => seriesIds.has(row.source_appointment_id))
      const automatic = rules.automaticReplacement(series, automaticBalance, allRows, cases, absence, now, replacements)
      if (automatic) {
        const count = automaticBalance.deficit
        alerts.push({ ...patient, key: 'automatic:' + bundleId, type: 'AUTOMATIC', anchorId: anchor.id, row: anchor,
          balance: { ...automaticBalance, stale: automaticBalance.stale.length, lost: automaticBalance.lost.length },
          action: automatic.issue && !automatic.recheck ? null : 'REPLACE', automaticIssue: automatic.issue,
          automaticPlan: rules.automaticPlan(series, automatic.evaluation, automaticBalance, automatic.misses, now, allRows),
          detail: `${count} ${count === 1 ? 'sessão a repor' : 'sessões a repor'} após falta ou remarcação` })
      }
    }
    if (context.ambiguous) balance.problems.push('Vincule a guia confirmada antes de corrigir a contagem.')
    const complete = rules.completeSeries(series)
    const noBalance = complete && !balance.deficit && !balance.excess && !context.ambiguous
    if (noBalance) continue
    if (!bundleId || !complete || context.ambiguous) {
      alerts.push({ ...patient, key: 'review:' + group + ':' + patient.patientId, type: 'REVIEW', anchorId: anchor.id, row: anchor,
        candidates: bundleId && complete && !context.guide ? context.candidates : [], action: bundleId && complete && !context.guide && context.candidates.length ? 'GUIDE' : null,
        detail: !bundleId ? 'Agendamento sem série identificável no Stenci.' : !complete ? 'A série precisa de mais dados ou tem posições inconsistentes.' : 'Conferir qual guia corresponde a esta série.' })
      continue
    }
    const needsContinuity = !rules.canRefillBalance(absence)
    const action = balance.problems.length ? null :
      balance.excess ? 'EXCESS' : balance.deficit && rules.canRefillBalance(absence, true) ? 'REPLACE' : null
    if (balance.deficit && absence.contact.choice === 'STOP_TREATMENT') balance.problems.push('O paciente informou que quer interromper o tratamento.')
    alerts.push({ ...patient, key: 'balance:' + bundleId, type: 'BALANCE', anchorId: anchor.id, row: anchor,
      balance: { ...balance, stale: balance.stale.length, lost: balance.lost.length }, guide: context.guide, action, needsContinuity: action === 'REPLACE' && needsContinuity,
      detail: balance.deficit ? 'Faltam ' + balance.deficit + ' sessões' : 'Sobram ' + balance.excess + ' sessões' })
  }
  if (!alerts.some(alert => alert.type === 'ABSENCE')) {
    const absence = absenceState(allRows.filter(row => row.physio), cases, configuration, now)
    if (absence.misses.length && absence.future.length && daysBetween(absence.misses[0].date, window.today).every(day => coveredDates.has(day))) {
      const row = absence.future[0]
      alerts.push({ ...patient, key: 'absence:patient:' + patient.patientId, type: 'ABSENCE', anchorId: row.id, row,
        misses: absence.misses, future: absence.future, contact: absence.contact, action: null,
        detail: absence.misses.length + ' faltas consecutivas · conferir a qual série pertencem os horários reservados' })
    }
  }
  return alerts
}

const inPeriod = (date, range) => date >= range.from && date <= range.to
const applyAuditDates = (query, window, range) => query.andWhere(builder => {
  builder.whereBetween('service_date', [window.from, window.through])
  if (range.custom && range.from < window.from) builder.orWhereBetween('service_date', [range.from, range.to])
})
const contactDate = row => {
  const value = timestamp(row.row.startAt)
  return Number.isFinite(value) ? localToday(new Date(value)) : row.row.date
}

async function report(db, branchId, now = new Date(), input = {}) {
  const window = period(now)
  const range = reportPeriod(input, now)
  const days = await applyAuditDates(db('reception_audit_days').where({ branch_id: branchId }), window, range)
  const coveredDates = new Set(days.filter(row => {
    const date = dateText(row.service_date)
    return fresh(row, date, window.today, now) || (range.custom && inPeriod(date, range) && coveredForHistory(row, date, window.today, now))
  }).map(row => dateText(row.service_date)))
  const patients = await db('reception_audit_appointments').distinct('patient_id')
    .where({ branch_id: branchId }).whereBetween('service_date', [window.today, window.through]).whereIn('status', [...rules.active])
  const ids = patients.map(row => row.patient_id)
  const [configuration, modalities] = await Promise.all([settings(db, branchId), modalitiesFor(db, branchId)])
  const alerts = []
  for (let index = 0; index < ids.length; index += 100) {
    const group = ids.slice(index, index + 100)
    const [snapshots, cases, guides] = await Promise.all([
      applyAuditDates(db('reception_audit_appointments').where({ branch_id: branchId }), window, range).whereIn('patient_id', group).select('snapshot'),
      casesFor(db, branchId, group),
      guidesFor(db, branchId, group),
    ])
    const rows = by(snapshots.map(row => parseJson(row.snapshot)), row => row.patientId)
    const operations = by(await rules.replacementOperations(db, branchId, [...rows.values()].flat().map(row => row.id)), row => row.source_appointment_id)
    for (const [id, history] of rows) alerts.push(...patientAlerts(history, guides.get(id) || [], cases.get(id) || [], modalities,
      configuration, window, now, coveredDates, history.flatMap(row => operations.get(row.id) || [])))
  }
  const futureDays = daysBetween(window.today, window.through)
  const historicalDays = daysBetween(window.from, window.today)
  const dayByDate = new Map(days.map(row => [dateText(row.service_date), row]))
  const futureCovered = futureDays.filter(day => fresh(dayByDate.get(day), day, window.today, now)).length
  const historyCovered = historicalDays.filter(day => fresh(dayByDate.get(day), day, window.today, now)).length
  const selectedDates = daysBetween(range.from, range.to)
  const selectedCovered = selectedDates.filter(day => coveredForHistory(dayByDate.get(day), day, window.today, now)).length
  const selectedPatients = range.custom ? await db('reception_audit_appointments').where({ branch_id: branchId })
    .whereBetween('service_date', [range.from, range.to]).countDistinct({ total: 'patient_id' }).first() : null
  const contactFrom = range.custom && range.from < window.from ? range.from : window.from
  const contactPatients=await db('whatsapp_absence_cases as c').join('whatsapp_absence_batches as b','b.id','c.batch_id')
    .where('b.branch_id',branchId).whereBetween('b.report_date',[contactFrom,window.today]).distinct('c.patient_external_id')
  const contactRows=[]
  for(let offset=0;offset<contactPatients.length;offset+=100){
    const cases=await casesFor(db,branchId,contactPatients.slice(offset,offset+100).map(x=>x.patient_external_id))
    for(const rows of cases.values())for(const row of rows){
      if(dateText(row.report_date)<contactFrom||!row.timeline.length&&!row.respondedAt&&!row.notification)continue
      const snapshot=parseJson(row.absence_snapshot)||{},history=snapshot.history||[],last=history.at(-1)||{}
      const contact=rules.absenceContact(row.ids.map(id=>({id})),[row],configuration.absenceResponseWaitingHours,now)
      contactRows.push({key:'contact:'+row.caseId,type:'CONTACT',anchorId:null,patientName:row.patientName,patientId:row.patientId,action:null,
        detail:row.notification?'Interrupção · aviso ao paciente':contact.choice==='STOP_TREATMENT'?'Paciente informou desistência':'Contato sobre continuidade do tratamento',
        row:{id:'contact:'+row.caseId,date:last.date||window.today,startAt:contact.sentAt||row.respondedAt||row.notification?.createdAt,scheduleName:last.schedule_name||last.scheduleName||null},contact})
    }
  }
  const visibleAlerts = range.custom ? alerts.filter(item => inPeriod(item.row.date, range) ||
    (item.type === 'ABSENCE' && inPeriod(item.misses.at(-1)?.date, range))) : alerts
  return {
    contacts:contactRows.filter(row => !range.custom || inPeriod(contactDate(row), range)).sort((a,b)=>String(b.row.startAt).localeCompare(String(a.row.startAt))),
    alerts: visibleAlerts.sort((a, b) => a.patientName.localeCompare(b.patientName, 'pt-BR') || a.key.localeCompare(b.key)),
    patients: selectedPatients ? Number(selectedPatients.total) : ids.length, configuration: { minimum: configuration.absenceMinimumMisses, waitingHours: configuration.absenceResponseWaitingHours },
    period: { ...range, coveredDays: selectedCovered, days: selectedDates.length, complete: selectedCovered === selectedDates.length },
    coverage: { ...window, futureCovered, futureDays: futureDays.length, historyCovered, historicalDays: historicalDays.length,
      complete: futureCovered === futureDays.length && historyCovered === historicalDays.length, failed: days.filter(row => row.error_code).length },
  }
}

async function appointmentsInPeriod(db, branchId, input, now = new Date()) {
  const range = reportPeriod(input, now)
  const page = Number(input.page ?? 1), pageSize = Number(input.page_size ?? 10)
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)
    throw fail('Informe uma paginação válida.', 422, 'RECEPTION_PAGINATION_INVALID')
  const query = db('reception_audit_appointments').where({ branch_id: branchId }).whereBetween('service_date', [range.from, range.to])
  const search = typeof input.search === 'string' ? input.search.trim().slice(0, 180) : ''
  if (search) query.andWhere(builder => {
    builder.whereRaw("LOCATE(LOWER(?), LOWER(JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.patientName')))) > 0", [search])
      .orWhereRaw("LOCATE(LOWER(?), LOWER(JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.scheduleName')))) > 0", [search])
  })
  const { total } = await query.clone().count({ total: '*' }).first()
  const current = Math.min(page, Math.max(1, Math.ceil(Number(total) / pageSize)))
  const rows = await query.select('snapshot').orderBy('service_date', 'desc')
    .orderByRaw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.startAt')) DESC").orderBy('appointment_id', 'desc')
    .limit(pageSize).offset((current - 1) * pageSize)
  const items = rows.map(({ snapshot }) => {
    const row = parseJson(snapshot)
    const editable = rules.canCorrectPastStatus(row, now)
    return { key: 'appointment:' + row.id, type: 'APPOINTMENT', anchorId: editable ? row.id : null,
      patientName: row.patientName || 'Paciente sem nome', action: editable ? 'STATUS' : null, detail: row.status,
      row: { id: row.id, date: row.date, startAt: row.startAt, scheduleName: row.scheduleName, arrived: row.arrived } }
  })
  return { items, total: Number(total), page: current, pageSize }
}

async function getAnchor(db, branchId, appointmentId) {
  if (!externalId(appointmentId)) throw fail('Agendamento inválido.', 422, 'RECEPTION_APPOINTMENT_INVALID')
  const source = await db('reception_audit_appointments').where({ branch_id: branchId, appointment_id: appointmentId }).first('snapshot')
  if (!source) throw fail('Atualize a auditoria para reabrir esta pendência.', 404, 'RECEPTION_APPOINTMENT_NOT_FOUND')
  return parseJson(source.snapshot)
}

async function seriesForAudit(db, branchId, appointmentId, now = new Date()) {
  const anchor = await getAnchor(db, branchId, appointmentId)
  const snapshots = await db('reception_audit_appointments').where({ branch_id: branchId, patient_id: anchor.patientId }).select('snapshot')
  const history = snapshots.map(row => parseJson(row.snapshot))
  const series = anchor.bundleId ? history.filter(row => row.bundleId === anchor.bundleId).sort(rules.ordered) : [anchor]
  const root = series.find(row => row.id === anchor.bundleId)
  const evaluation = root && !series.some(row => row.evaluation) ? rules.previousEvaluation(history, root) : null
  return seriesReview(anchor, series, evaluation, now)
}

function seriesReview(anchor, series, evaluation, now) {
  const today = localToday(now)
  const display = row => ({
    id: row.id, date: row.date, startAt: row.startAt, scheduleName: row.scheduleName, status: row.status,
    evaluation: row.evaluation, position: anchor.bundleId && row.bundleId === anchor.bundleId ? row.current : null,
    overdue: rules.booked.has(row.status) && row.date < today, provisionalMiss: rules.provisionalMiss(row, today),
    selected: row.id === anchor.id,
  })
  return {
    seriesKnown: Boolean(anchor.bundleId), complete: rules.completeSeries(series), insuranceName: anchor.insuranceName || null,
    hasExpenses: Boolean(anchor.bundleId && series.some(row => row.hasExpenses)),
    items: [...(evaluation ? [evaluation] : []), ...series].sort(rules.ordered).map(display),
  }
}

module.exports = { casesFor, guidesFor, modalitiesFor, withModality, guideContext, absenceState, hasConsecutiveAbsences, patientAlerts, report, appointmentsInPeriod, getAnchor, seriesForAudit, seriesReview }
