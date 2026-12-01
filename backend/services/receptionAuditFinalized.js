const { dateText } = require('./billingAgendaCollection')
const { reportPeriod } = require('./receptionAuditCollection')
const { modalitiesFor, withModality } = require('./receptionAudit')
const { normalize } = require('./procedureCodeService')
const { fail, parseJson } = require('./whatsappAutomation')
const { joinAppointmentEvolution } = require('./physioClinicalContext')

async function insurerCodes(db) {
  const rows = await db('insurance_procedures as link')
    .join('procedures as procedure', 'procedure.id', 'link.procedure_id')
    .join('insurance_providers as insurance', 'insurance.id', 'link.insurance_provider_id')
    .where({ 'insurance.external_source': 'STENCI', 'insurance.active': true, 'link.active': true, 'procedure.active': true })
    .whereNotNull('insurance.external_id').select('insurance.external_id', 'procedure.code')
  const catalog = new Map()
  for (const row of rows) {
    const code = normalize(row.code)
    if (!code) continue
    if (!catalog.has(row.external_id)) catalog.set(row.external_id, new Set())
    catalog.get(row.external_id).add(code)
  }
  return catalog
}

function assess(row, codesByInsurer, record = {}) {
  if (row?.status !== 'finished') return null
  const issues = []
  const codes = row.procedureCodes ?? (row.hasExpenses === false ? [] : null)
  const recordedCodes = Array.isArray(codes) ? [...new Set(codes.filter(code => normalize(code)))] : []
  const allowed = codesByInsurer.get(row.insuranceId)
  const invalidCodes = allowed ? recordedCodes.filter(code => !allowed.has(normalize(code))) : []
  if (!Array.isArray(codes)) issues.push('Procedimentos não confirmados pela coleta')
  else if (!codes.length) issues.push('Sem procedimentos no Stenci')
  else {
    if (codes.some(code => !normalize(code))) issues.push('Procedimento sem código registrado')
    if (invalidCodes.length) issues.push('Procedimento fora do cadastro do convênio')
    if (recordedCodes.length && !allowed) issues.push('Sem códigos ativos do convênio para conferir')
  }

  if (row.physio && !row.evaluation) {
    const matches = record.patientId === row.patientId && record.scheduleId === row.scheduleId
    if (!matches || !record.linked) issues.push('Registro da evolução não confirmado')
    else if (record.state !== 'FINISHED') issues.push('Evolução vinculada sem conclusão confirmada')
  }
  return issues.length ? { issues, recordedCodes, invalidCodes, insuranceName: row.insuranceName } : null
}

async function finalizedIssuesInPeriod(db, branchId, input, now = new Date()) {
  const range = reportPeriod(input, now)
  const page = Number(input.page ?? 1), pageSize = Number(input.page_size ?? 10)
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100)
    throw fail('Informe uma paginação válida.', 422, 'RECEPTION_PAGINATION_INVALID')
  const [catalog, modalities] = await Promise.all([insurerCodes(db), modalitiesFor(db, branchId)])
  const query = joinAppointmentEvolution(db, db('reception_audit_appointments as a'))
    .where({ 'a.branch_id': branchId, 'a.status': 'finished' })
    .whereBetween('a.service_date', [range.from, range.to])
  const search = typeof input.search === 'string' ? input.search.trim().slice(0, 180) : ''
  if (search) query.andWhere(builder => {
    builder.whereRaw("LOCATE(LOWER(?), LOWER(JSON_UNQUOTE(JSON_EXTRACT(a.snapshot, '$.patientName')))) > 0", [search])
      .orWhereRaw("LOCATE(LOWER(?), LOWER(JSON_UNQUOTE(JSON_EXTRACT(a.snapshot, '$.scheduleName')))) > 0", [search])
  })
  const start = (page - 1) * pageSize
  const items = [], tail = []
  let cursor, total = 0
  for (;;) {
    const next = query.clone()
    if (cursor) next.andWhere(builder => {
      builder.where('a.service_date', '<', cursor.date).orWhere(n =>
        n.where('a.service_date', '=', cursor.date).where('a.appointment_id', '<', cursor.id))
    })
    const rows = await next.select('a.snapshot', 'a.service_date', 'a.appointment_id', 'e.state',
      'e.patient_external_id as recordPatientId', 'e.schedule_external_id as recordScheduleId',
      db.raw('e.stenci_record_id IS NOT NULL AS recordLinked'))
      .orderBy('a.service_date', 'desc').orderBy('a.appointment_id', 'desc').limit(500)
    for (const item of rows) {
      const snapshot = parseJson(item.snapshot)
      if (!snapshot) continue
      const [row] = withModality([snapshot], modalities)
      const finalized = assess(row, catalog, { state: item.state, patientId: item.recordPatientId,
        scheduleId: item.recordScheduleId, linked: Boolean(item.recordLinked) })
      if (!finalized) continue
      const alert = {
        key: 'finalized:' + row.id, type: 'FINALIZED', anchorId: null, action: null,
        patientName: row.patientName || 'Paciente sem nome', detail: finalized.issues.join(' · '), finalized,
        row: { id: row.id, date: row.date, startAt: row.startAt, scheduleName: row.scheduleName },
      }
      if (total >= start && total < start + pageSize) items.push(alert)
      tail[total % pageSize] = alert
      total++
    }
    if (rows.length < 500) break
    const last = rows.at(-1)
    cursor = { date: dateText(last.service_date), id: last.appointment_id }
  }
  const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)))
  return { items: current === page ? items : tail.slice(0, total % pageSize || pageSize), total, page: current, pageSize }
}

module.exports = { assess, finalizedIssuesInPeriod }
