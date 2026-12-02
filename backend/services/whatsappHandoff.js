const { fail, parseJson, audit } = require('./whatsappAutomation')
const { localToday, dateText, daysBetween } = require('./billingAgendaCollection')
const parameterRules = require('./parameterRules')
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value
const shift = (date, days) => new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10)
const integer = (value, min, max, name) => {
  const result = Number(value)
  if (value == null || value === '' || !Number.isSafeInteger(result) || result < min || result > max) throw fail(`Informe ${name} entre ${min} e ${max}.`)
  return result
}
const pageInput = input => ({ page: integer(input.page ?? 1, 1, 100000, 'página'), pageSize: integer(input.pageSize ?? 100, 1, 200, 'tamanho da página') })
const locationOutput = row => ({ placeId: row.place_id, name: row.name, address: row.address, revision: Number(row.revision) })
async function settings(db, branchId) {
  const row = await db('whatsapp_integration_settings').where({ branch_id: branchId }).first()
  return { conversionEnabled: Boolean(row?.conversion_enabled), conversionWaitingDays: Number(row?.conversion_waiting_days ?? 7), conversionLookbackDays: Number(row?.conversion_lookback_days ?? 90), absenceMinimumMisses:Number(row?.absence_minimum_misses??3),absenceResponseWaitingHours:Number(row?.absence_response_waiting_hours??48), revision: Number(row?.revision || 0), confirmationWithoutResponse: 'PENDING_UNTIL_RESPONSE', timeZone: 'America/Sao_Paulo' }
}
async function saveSettings(db, branchId, input, actorId) {
  if (typeof input.conversionEnabled !== 'boolean') throw fail('Informe se o lembrete de avaliação está habilitado.')
  const waiting = integer(input.conversionWaitingDays, 1, 90, 'prazo após avaliação'), lookback = integer(input.conversionLookbackDays, waiting, 180, 'janela de avaliações'), revision = integer(input.revision, 0, Number.MAX_SAFE_INTEGER, 'revisão')
  return db.transaction(async trx => {
    await trx('whatsapp_integration_settings').insert({ branch_id: branchId, revision: 0 }).onConflict('branch_id').ignore()
    const current = await trx('whatsapp_integration_settings').where({ branch_id: branchId }).forUpdate().first()
    if (Number(current.revision) !== revision) throw fail('A configuração mudou. Recarregue antes de salvar.', 409, 'WHATSAPP_SETTINGS_CONFLICT')
    const minimum=integer(input.absenceMinimumMisses??current.absence_minimum_misses,1,30,'quantidade de faltas consecutivas'),responseHours=integer(input.absenceResponseWaitingHours??current.absence_response_waiting_hours,1,720,'prazo sem resposta ao contato de faltas')
    await trx('whatsapp_integration_settings').where({ branch_id: branchId }).update({ conversion_enabled: input.conversionEnabled, conversion_waiting_days: waiting, conversion_lookback_days: lookback,absence_minimum_misses:minimum,absence_response_waiting_hours:responseHours, revision: revision + 1, updated_at: trx.fn.now() })
    await audit(trx, 'WHATSAPP_SETTINGS_UPDATED', 'whatsapp_settings', branchId, { actorId, metadata: { revision: revision + 1, conversionEnabled: input.conversionEnabled, waitingDays: waiting, lookbackDays: lookback,absenceMinimumMisses:minimum,absenceResponseWaitingHours:responseHours } })
    return settings(trx, branchId)
  })
}

async function locations(db, branchId) {
  return { branchId, items: (await db('whatsapp_locations').where({ branch_id: branchId }).orderBy('name')).map(locationOutput) }
}
async function saveLocation(db, branchId, input, actorId) {
  const placeId = String(input.placeId || ''), name = typeof input.name === 'string' ? input.name.trim() : '', address = typeof input.address === 'string' ? input.address.trim() : ''
  if (!/^[a-f0-9]{24,32}$/i.test(placeId) || !name || name.length > 180 || !address || address.length > 500) throw fail('Informe local Stenci, nome e endereço válidos.')
  const revision = integer(input.revision, 0, Number.MAX_SAFE_INTEGER, 'revisão')
  return db.transaction(async trx => {
    const current = await trx('whatsapp_locations').where({ branch_id: branchId, place_id: placeId }).forUpdate().first()
    if (Number(current?.revision || 0) !== revision) throw fail('O endereço foi alterado. Recarregue antes de salvar.', 409, 'LOCATION_REVISION_CONFLICT')
    const values = { name, address, revision: revision + 1, updated_at: trx.fn.now() }
    if (current) await trx('whatsapp_locations').where({ id: current.id }).update(values)
    else await trx('whatsapp_locations').insert({ branch_id: branchId, place_id: placeId, ...values })
    await audit(trx, 'LOCATION_CONFIGURED', 'whatsapp_location', placeId, { actorId, metadata: { revision: revision + 1 } })
    return locationOutput(await trx('whatsapp_locations').where({ branch_id: branchId, place_id: placeId }).first())
  })
}
function appointmentLocation(row, configured) {
  const links = parseJson(row.schedule_memberships) || []
  const places = [...new Map(links.filter(x => x.place_id).map(x => [String(x.place_id), { placeId: String(x.place_id), name: x.place_name || null }])).values()]
  const location = places.length === 1 ? configured.find(x => x.placeId === places[0].placeId) || { ...places[0], address: null } : null
  return { location, locationConfigured: Boolean(location?.address), locationAmbiguous: places.length > 1 }
}
async function holidays(db, branchId, input = {}) {
  const from = input.from || localToday(), advanceDays = integer(input.advanceDays ?? 10, 0, 90, 'antecedência')
  if (!validDate(from)) throw fail('Data de feriado inválida.')
  const to = shift(from, advanceDays)
  const rows = await db('whatsapp_events').where({ branch_id: branchId, type: 'HOLIDAY', active: 1, status: 'ACTIVE' }).whereNull('deleted_at').where('start_date', '<=', to).where('end_date', '>=', from).orderBy('start_date').orderBy('id')
  return { branchId, from, to, advanceDays, items: rows.map(row => ({ id: Number(row.id), name: row.name, startDate: dateText(row.start_date), endDate: dateText(row.end_date), message: row.message, revision: Number(row.revision), scope: 'CONFIGURED_STENCI_BRANCH' })) }
}
async function absenceCase(db, branchId, caseToken) {
  const row = await db('whatsapp_absence_cases as c').join('whatsapp_absence_batches as b', 'b.id', 'c.batch_id').where({ 'b.branch_id': branchId, 'c.case_token': caseToken }).select('c.*').first()
  if (!row) throw fail('Contato de faltas não encontrado.', 404, 'ABSENCE_CASE_NOT_FOUND')
  return row
}
async function recordContact(db, branchId, caseToken, input = {}, now = new Date()) {
  const eventId = typeof input.externalEventId === 'string' ? input.externalEventId.trim() : ''
  const sent = typeof input.sentAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(input.sentAt) ? new Date(input.sentAt) : null
  if (!eventId || eventId.length > 160 || !sent || !Number.isFinite(+sent) || +sent > +now) throw fail('Informe externalEventId e sentAt com fuso, sem data futura.')
  return db.transaction(async trx => {
    const row = await absenceCase(trx, branchId, caseToken)
    await trx('whatsapp_absence_cases').where({ id: row.id }).forUpdate().first()
    const previous = await trx('whatsapp_absence_contacts').where({ case_id: row.id, external_event_id: eventId }).first()
    if (previous) {
      if (+new Date(previous.sent_at) !== +sent) throw fail('Evento de contato já utilizado com outra data.', 409, 'EXTERNAL_EVENT_CONFLICT')
      return { caseToken, sentAt: sent.toISOString(), repeated: true }
    }
    await trx('whatsapp_absence_contacts').insert({ case_id: row.id, external_event_id: eventId, sent_at: sent })
    await audit(trx, 'ABSENCE_CONTACT_SENT', 'absence_case', row.id, { externalEventId: eventId })
    return { caseToken, sentAt: sent.toISOString(), repeated: false }
  })
}
async function followups(db, branchId, input = {}, now = new Date()) {
  if('waitingHours' in input)throw fail('Altere o prazo em Configurações → Atendimento WhatsApp.',422,'ABSENCE_SETTINGS_ONLY')
  if(Object.keys(input).some(k=>!['page','pageSize'].includes(k)))throw fail('Use somente os filtros de paginação.',422,'ABSENCE_QUERY_INVALID')
  const configuration=await settings(db,branchId)
  const { page, pageSize } = pageInput(input), waitingHours = configuration.absenceResponseWaitingHours
  const firstContact = db('whatsapp_absence_contacts').select('case_id').min({ first_sent_at: 'sent_at' }).groupBy('case_id').as('ct')
  const query = db('whatsapp_absence_cases as c').join('whatsapp_absence_batches as b', 'b.id', 'c.batch_id').join(firstContact, 'ct.case_id', 'c.id').where({ 'b.branch_id': branchId }).whereIn('c.choice', ['PENDING', 'NO_RESPONSE']).where('ct.first_sent_at', '<=', new Date(+now - waitingHours * 3600000))
  const count = await query.clone().count({ total: 'c.id' }).first()
  const rows = await query.select('c.case_token', 'c.patient_external_id', 'c.patient_name', 'c.phone', 'c.choice', 'ct.first_sent_at').orderBy('ct.first_sent_at').orderBy('c.id').limit(pageSize).offset((page - 1) * pageSize)
  return { waitingHours,settingsRevision:configuration.revision, serverTime: now.toISOString(), items: rows.map(x => ({ caseToken: x.case_token, patientId: x.patient_external_id, patientName: x.patient_name, phone: x.phone, choice: x.choice, firstSentAt: new Date(x.first_sent_at).toISOString() })), pagination: { page, pageSize, total: Number(count.total) } }
}
async function futureAppointments(db, connector, branchId, caseToken, now = new Date()) {
  const row = await absenceCase(db, branchId, caseToken), history = await connector.history(row.patient_external_id)
  const items = history.items.filter(x => x.patientId === row.patient_external_id && ['scheduled', 'confirmed'].includes(x.status) && Date.parse(x.startDate.length === 16 ? x.startDate + ':00-03:00' : /(?:Z|[+-]\d{2}:?\d{2})$/.test(x.startDate) ? x.startDate : x.startDate + '-03:00') > +now)
  return { caseToken, patientId: row.patient_external_id, choice: row.choice, fetchedAt: history.fetchedAt, items }
}
async function cancelFuture(db, connector, writes, branchId, caseToken, operationKey, input = {}) {
  const row = await absenceCase(db, branchId, caseToken)
  if (row.choice !== 'STOP_TREATMENT' || input.confirmed !== true) throw fail('Registre a desistência e confirme expressamente os cancelamentos.', 409, 'ABSENCE_STOP_CONFIRMATION_REQUIRED')
  const source = input.appointments
  if (!Array.isArray(source) || !source.length || source.length > 100 || !operationKey) throw fail('Selecione de 1 a 100 agendamentos e envie Idempotency-Key.')
  if (new Set(source.map(x => x.appointmentId)).size !== source.length) throw fail('Agendamento repetido na seleção.')
  const history = await futureAppointments(db, connector, branchId, caseToken)
  const allowed = new Map(history.items.map(x => [x.appointmentId, x]))
  // A retry reads durable results even after the canceled appointments left the active list.
  const results = []
  for (const item of source) {
    const locator = { appointmentId: item.appointmentId, date: item.date, scheduleId: item.scheduleId }
    const match = allowed.get(item.appointmentId)
    const key = `${operationKey}:cancel:${item.appointmentId}`
    if (key.length > 160) throw fail('Idempotency-Key excede o tamanho permitido para cancelamento em lote.')
    try {
      const operation = await writes.execute({ db, branchId, operationKey: key, kind: 'ABSENCE_CANCEL_FUTURE', input: { caseToken, patientId: row.patient_external_id, source: locator }, targetKey: `${branchId}:appointment:${locator.appointmentId}`, sourceAppointmentId: locator.appointmentId, executor: async () => {
        if (!match || match.scheduleId !== item.scheduleId || match.startDate.slice(0, 10) !== item.date) throw fail('Seleção não corresponde aos agendamentos futuros deste paciente.', 409, 'ABSENCE_FUTURE_MISMATCH')
        return connector.setStatus(locator, 'patient_canceled', row.patient_external_id, { futureOnly: true })
      } })
      results.push(operation)
    } catch (error) {
      if (!results.length) throw error
      return { caseToken, status: 'PARTIAL', results, failedAppointmentId: item.appointmentId, errorCode: error.code || 'STENCI_WRITE_FAILED', deletion: false }
    }
  }
  return { caseToken, status: 'SUCCEEDED', results, deletion: false }
}
async function conversionCandidates(db, branchId, input = {}) {
  const configuration = await settings(db, branchId)
  if ('waitingDays' in input || 'lookbackDays' in input) throw fail('O prazo deve ser alterado nas Configurações da Realmed.', 422, 'CONVERSION_SETTINGS_ONLY')
  const date = input.date || localToday(), waitingDays = configuration.conversionWaitingDays
  const { page, pageSize } = pageInput(input)
  if (!validDate(date) || date > localToday()) throw fail('Data de referência inválida.')
  const configured = await parameterRules.list(db, 'whatsapp', branchId, date)
  const enabled = configured.filter(rule => rule.parameters.conversionEnabled)
  if (!configuration.conversionEnabled && !enabled.length) return { enabled: false, settingsRevision: configuration.revision, items: [], pagination: { page, pageSize, total: 0 } }
  const lookbackDays = Math.max(configuration.conversionEnabled ? configuration.conversionLookbackDays : 0,
    ...enabled.map(rule => rule.parameters.conversionLookbackDays))
  const from = shift(date, -lookbackDays)
  const [coverage, rows] = await Promise.all([
    db('billing_collection_days').where({ branch_id: branchId }).whereBetween('service_date', [from, date]),
    db('billing_stenci_appointments as a').leftJoin('patients as p', function () { this.on('p.external_id', '=', 'a.patient_external_id').andOnVal('p.external_source', 'STENCI') }).where({ 'a.branch_id': branchId }).where('a.service_date', '>=', from).select('a.*', 'p.phone').orderBy('a.service_date').orderBy('a.start_at'),
  ])
  const complete = new Set(coverage.filter(x => x.status === 'COMPLETE' && x.last_success_at).map(x => dateText(x.service_date))), missingDates = daysBetween(from, date).filter(x => !complete.has(x))
  if (missingDates.length) throw fail('Histórico incompleto para afirmar que o tratamento não começou.', 409, 'CONVERSION_COVERAGE_INCOMPLETE')
  const evaluations = new Map()
  for (const row of rows) if (row.is_evaluation && row.status === 'finished' && dateText(row.service_date) <= date) evaluations.set(row.patient_external_id, row)
  const agendaIds = [...new Set([...evaluations.values()].map(row => row.schedule_id).filter(Boolean))]
  const owners = configured.some(rule => rule.professionalIds.length) && agendaIds.length
    ? await db('physiotherapy_rotation_agendas').whereIn('schedule_id', agendaIds).select('schedule_id', 'professional_id', 'place_id')
    : []
  const ownerByAgenda = new Map(owners.map(owner => [owner.schedule_id, owner]))
  const latest = new Map()
  for (const row of rows) {
    if (row.is_evaluation || !(row.is_session || row.is_physiotherapy) ||
        !['finished', 'in_attendance', 'waiting', 'scheduled', 'confirmed'].includes(row.status)) continue
    const time = String(row.start_at)
    if (time > (latest.get(row.patient_external_id) || '')) latest.set(row.patient_external_id, time)
  }
  const eligible = []
  for (const evaluation of evaluations.values()) {
    const placeId = appointmentLocation(evaluation, []).location?.placeId
    const owner = ownerByAgenda.get(evaluation.schedule_id)
    const professionalId = owner && owner.place_id === placeId ? owner.professional_id : null
    const rule = parameterRules.resolve(configured, { on: date, placeId, professionalId })
    const effective = rule?.parameters || configuration
    const evaluationDate = dateText(evaluation.service_date)
    if (!effective.conversionEnabled || evaluationDate < shift(date, -effective.conversionLookbackDays) ||
        evaluationDate > shift(date, -effective.conversionWaitingDays) ||
        (latest.get(evaluation.patient_external_id) || '') > String(evaluation.start_at)) continue
    eligible.push({ patientId: evaluation.patient_external_id, patientName: evaluation.patient_name, phone: evaluation.phone || null,
      evaluationAppointmentId: evaluation.external_id, evaluationDate, scheduleId: evaluation.schedule_id, scheduleName: evaluation.schedule_name,
      ...(rule ? { parameterRuleId: rule.id, waitingDays: effective.conversionWaitingDays } : {}) })
  }
  return { enabled: true, settingsRevision: configuration.revision, date, from, waitingDays, lookbackDays, rule: 'FINISHED_EVALUATION_WITHOUT_SUBSEQUENT_ACTIVE_OR_FINISHED_SESSION', coverage: { complete: true, missingDates: [] }, items: eligible.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, total: eligible.length } }
}
async function campaigns(db, branchId, input = {}, now = new Date()) {
  const { page, pageSize } = pageInput(input)
  const query = db('whatsapp_events').where({ branch_id: branchId, type: 'CAMPAIGN', active: 1, status: 'ACTIVE' }).whereNull('deleted_at')
    .whereIn('webhook_status', ['API_READY', 'PENDING', 'FAILED', 'SENDING', 'DELIVERED'])
    .where('send_at', '<=', now).where('send_deadline_at', '>=', now)
  const [{ total }] = await query.clone().count({ total: 'id' })
  const rows = await query.orderBy('send_at').orderBy('id').limit(pageSize).offset((page - 1) * pageSize)
  return { serverTime: now.toISOString(), timeZone: 'America/Sao_Paulo', items: rows.map(e => ({ id: Number(e.id), revision: Number(e.revision), name: e.name, sendAt: new Date(e.send_at).toISOString(), sendDeadlineAt: new Date(e.send_deadline_at).toISOString(), recipientsEndpoint: `/api/integrations/whatsapp/v1/campaigns/${e.id}/recipients?revision=${e.revision}` })), pagination: { page, pageSize, total: Number(total) } }
}
module.exports = { settings, saveSettings, locations, saveLocation, appointmentLocation, holidays, recordContact, followups, futureAppointments, cancelFuture, conversionCandidates, campaigns }
