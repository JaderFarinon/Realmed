const { localToday, dateText, daysBetween } = require('./billingAgendaCollection')
const { normalize } = require('./procedureCodeService')
const { fail, parseJson } = require('./whatsappAutomation')
const { joinAppointmentEvolution } = require('./appointmentEvolutionJoin')

const origin = 'ATTENDANCE'
const transferOrigins = new Set([origin, 'BILLING', 'RECEIPT'])
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString().slice(0, 10) === value
const physiotherapists = db => db('professionals').where({ type: 'PHYSIOTHERAPIST', council: 'CREFITO' })
const linkQuery = db => db('insurance_procedures as link').join('procedures as procedure', 'procedure.id', 'link.procedure_id')
const rates = db => db('insurance_transfer_rates')
const rateColumns = ['effective_from', 'amount_cents', 'regular_bps', 'indication_bps', 'revision']
const rateOutput = row => ({ ...Object.fromEntries(rateColumns.map(key => [key, Number(row[key])])), effective_from: dateText(row.effective_from) })

async function listRates(db, insuranceId, now = new Date()) {
  if (!await db('insurance_providers').where({ id: insuranceId }).first('id')) throw fail('Convênio não encontrado.', 404)
  const links = await linkQuery(db).where('link.insurance_provider_id', insuranceId)
    .select('link.id', 'link.description', 'link.active', 'procedure.code', 'procedure.active as procedure_active').orderBy('procedure.code')
  const byLink = group(await rates(db).whereIn('insurance_procedure_id', links.map(row => row.id))
    .orderBy('effective_from', 'desc'), 'insurance_procedure_id')
  return { today: localToday(now), items: links.map(link => ({ ...link, active: Boolean(link.active && link.procedure_active),
    rates: (byLink.get(link.id) || []).map(rateOutput) })) }
}

async function saveRate(db, insuranceId, linkId, data, actorId) {
  const { effective_from, amount_cents, regular_bps, indication_bps, revision } = data || {}
  if (!validDate(effective_from) || effective_from < '2000-01-01' || !int(amount_cents, 0, 100000000) ||
      !int(regular_bps, 0, 10000) || !int(indication_bps, 0, 10000) || !int(revision, 0, 2147483646))
    throw fail('Informe a vigência, o valor negociado e percentuais de 0 a 100.', 422)
  return db.transaction(async trx => {
    const link = await trx('insurance_procedures').where({ id: linkId, insurance_provider_id: insuranceId }).forUpdate().first('id')
    if (!link) throw fail('Procedimento do convênio não encontrado.', 404)
    const scope = { insurance_procedure_id: link.id, effective_from }
    const existing = await rates(trx).where(scope).first()
    if (Number(existing?.revision || 0) !== revision) throw fail('O valor desta vigência mudou. Recarregue o cadastro antes de salvar.', 409)
    const values = { amount_cents, regular_bps, indication_bps, revision: revision + 1, updated_by: actorId, updated_at: trx.fn.now() }
    if (existing) await rates(trx).where({ id: existing.id }).update(values)
    else await rates(trx).insert({ ...scope, ...values })
    return rateOutput({ ...scope, ...values })
  })
}

async function getSettings(db) {
  const row = await db('financial_transfer_settings').where({ id: 1 }).first('origin', 'allow_multiple_per_month', 'price_deviation_percent')
  if (!row) throw fail('Configuração de repasses indisponível.', 503)
  return { origin: row.origin, allowMultiplePerMonth: Boolean(row.allow_multiple_per_month), priceDeviationPercent: row.price_deviation_percent }
}

async function saveSettings(db, data) {
  const { origin: selectedOrigin, allowMultiplePerMonth, priceDeviationPercent } = data || {}
  if (!transferOrigins.has(selectedOrigin)) throw fail('Selecione Atendimento, Cobrança ou Recebimento.', 422)
  if (allowMultiplePerMonth !== undefined && typeof allowMultiplePerMonth !== 'boolean') {
    throw fail('Informe se é permitido gerar mais de um repasse no mesmo mês.', 422)
  }
  if (priceDeviationPercent !== undefined && !int(priceDeviationPercent, 0, 100)) {
    throw fail('Informe uma tolerância inteira entre 0% e 100%.', 422)
  }
  return db.transaction(async trx => {
    await trx('financial_transfer_settings').where({ id: 1 }).update({ origin: selectedOrigin,
      ...(allowMultiplePerMonth !== undefined ? { allow_multiple_per_month: allowMultiplePerMonth } : {}),
      ...(priceDeviationPercent !== undefined ? { price_deviation_percent: priceDeviationPercent } : {}) })
    return getSettings(trx)
  })
}

function group(rows, key) {
  const result = new Map()
  for (const row of rows) {
    const value = row[key]
    const group = result.get(value) || []
    group.push(row)
    result.set(value, group)
  }
  return result
}

async function options(db, now = new Date()) {
  const today = localToday(now)
  const professionals = await physiotherapists(db).select('id', 'full_name', 'active').orderBy('active', 'desc').orderBy('full_name')
  return { professionals, from: today.slice(0, 7) + '-01', to: today }
}

function cycleStart(row) {
  const value = row.expected_start_date || (row.continuation_of_id ? row.created_at : row.assessment_date || row.created_at)
  return value && dateText(value)
}

function findTreatment(appointment, date, treatments, linkedId) {
  const candidates = treatments.filter(row => row.insurer_external_id === appointment.insuranceId && cycleStart(row) <= date)
  if (linkedId) return candidates.find(row => row.id === linkedId) || null
  if (new Set(candidates.map(row => row.treatment_root_id || row.id)).size !== 1) return null
  return candidates.sort((a, b) => Number(b.guide_number) - Number(a.guide_number))[0]
}

function amountForItem(amountCents, quantity, basisPoints) {
  const product = BigInt(amountCents) * BigInt(quantity) * BigInt(basisPoints)
  return Number((product + (product < 0n ? -5000n : 5000n)) / 10000n)
}

function calculate(appointment, record, treatment, catalog, { executor, referrer }) {
  const issues = new Set()
  const recordMatches = record.state === 'FINISHED' && record.stenci_record_id && record.finalized_at &&
    appointment.id === record.appointment_id && appointment.patientId === record.collected_patient_id && appointment.date === record.date &&
    record.evolution_professional_id && record.evolution_professional_type === 'PHYSIOTHERAPIST' &&
    record.evolution_council === 'CREFITO' && record.patient_external_id === appointment.patientId &&
    record.schedule_external_id === appointment.scheduleId && dateText(record.evolution_date) === record.date &&
    (record.evolution_professional_source !== 'STENCI' || record.evolution_professional_external_id === appointment.professionalId)
  if (!recordMatches) issues.add('Evolução finalizada não confirmada para este atendimento e profissional')
  if (!treatment) issues.add('Tratamento e indicação sem vínculo confirmado')
  if (!Array.isArray(appointment.procedureItems)) issues.add('Procedimentos e quantidades aguardam coleta')
  else if (!appointment.procedureItems.length) issues.add('Atendimento sem procedimentos registrados')

  const procedures = (Array.isArray(appointment.procedureItems) ? appointment.procedureItems : []).map(item => {
    const code = normalize(item.code)
    const matches = catalog.get(code) || []
    const effective = matches.filter(row => row.effective_from <= record.date)
    const ambiguous = new Set(effective.map(row => row.link_id)).size > 1
    const rateForDay = ambiguous ? null : effective[0]
    if (!code) issues.add('Procedimento sem código')
    else if (ambiguous) issues.add(`Mais de um procedimento do convênio corresponde ao código ${code}`)
    else if (!rateForDay) issues.add(`Sem valor negociado vigente para o procedimento ${code}`)
    if (!int(item.quantity, 1, 10000)) issues.add(`Quantidade não confirmada para ${code || 'procedimento sem código'}`)
    const validItem = rateForDay && int(item.quantity, 1, 10000)
    return { code: code || null, quantity: item.quantity, description: rateForDay?.description || null,
      unitCents: rateForDay?.amount_cents ?? null,
      regularBps: executor ? rateForDay?.regular_bps ?? null : null,
      indicationBps: referrer ? rateForDay?.indication_bps ?? null : null,
      regularCents: validItem && executor ? amountForItem(rateForDay.amount_cents, item.quantity, rateForDay.regular_bps) : null,
      indicationCents: validItem && referrer ? amountForItem(rateForDay.amount_cents, item.quantity, rateForDay.indication_bps) : null }
  })
  const regularCents = issues.size ? null : procedures.reduce((sum, item) => sum + (item.regularCents ?? 0), 0)
  const indicationCents = issues.size ? null : procedures.reduce((sum, item) => sum + (item.indicationCents ?? 0), 0)
  return { issues: [...issues], procedures, executor, receivesIndication: referrer, referrer: treatment?.referrer || null,
    regularCents, indicationCents, amountCents: issues.size ? null : regularCents + indicationCents }
}

async function report(db, branchId, input, now = new Date()) {
  const { date_from: from, date_to: to } = input
  const professionalId = Number(input.professional_id), page = Number(input.page ?? 1), pageSize = Number(input.page_size ?? 10)
  if (!validDate(from) || !validDate(to) || from > to || to > localToday(now) || (Date.parse(to) - Date.parse(from)) / 86400000 >= 366 ||
      !int(professionalId, 1, 4294967295) || !int(page, 1, 10000) || !int(pageSize, 1, 100))
    throw fail('Selecione o fisioterapeuta e um período de até 366 dias, até hoje.', 422)
  const professional = await physiotherapists(db).where({ id: professionalId }).first('id', 'full_name', 'external_source', 'external_id')
  if (!professional) throw fail('Fisioterapeuta não encontrado.', 404)
  const config = await getSettings(db)
  if (config.origin !== origin) throw fail('A origem cadastrada ainda não está disponível para cálculo.', 409)
  const scanned = await scan(db, branchId, { from, to, professionals: [professional] })
  const items = scanned.items.map(({ professionalId, ...row }) => row)
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  return { items: items.slice((current - 1) * pageSize, current * pageSize), total: items.length, page: current,
    totalCents: items.reduce((sum, row) => sum + (row.amountCents ?? 0), 0), pending: items.filter(row => row.amountCents === null).length,
    regularCents: items.reduce((sum, row) => sum + (row.regularCents ?? 0), 0),
    indicationCents: items.reduce((sum, row) => sum + (row.indicationCents ?? 0), 0),
    patients: new Set(items.map(row => row.patientId)).size,
    coverage: { days: daysBetween(from, to).length, collected: scanned.collected.length } }
}

async function scan(db, branchId, { from, to, professionals, windows }) {
  const professionalIds = professionals.map(row => row.id)
  const externalIds = new Map(professionals.filter(row => row.external_source === 'STENCI' && row.external_id)
    .map(row => [row.external_id, row.id]))
  const referredPatients = db('guide_processes as gp').join('patients as p', 'p.id', 'gp.patient_id')
    .whereIn('gp.referring_physiotherapist_id', professionalIds).where('p.external_source', 'STENCI')
    .whereNull('gp.deleted_at').whereNotNull('p.external_id').select('p.external_id')

  const [snapshots, collected] = await Promise.all([
    joinAppointmentEvolution(db, db('reception_audit_appointments as a'))
      .leftJoin('professionals as exec', 'exec.id', 'e.professional_id')
      .where({ 'a.branch_id': branchId, 'a.status': 'finished' }).whereBetween('a.service_date', [from, to])
      .where(builder => {
        builder.whereIn('e.professional_id', professionalIds).orWhereIn('a.patient_id', referredPatients)
        if (externalIds.size) builder.orWhereIn(db.raw("JSON_UNQUOTE(JSON_EXTRACT(a.snapshot, '$.professionalId'))"), [...externalIds.keys()])
      }).select('a.appointment_id', 'a.patient_id as collected_patient_id', 'a.service_date', 'a.snapshot', 'e.state', 'e.stenci_record_id', 'e.finalized_at',
        'e.service_date as evolution_date', 'e.professional_id as evolution_professional_id', 'e.patient_external_id', 'e.schedule_external_id',
        'exec.full_name as executor_name', 'exec.type as evolution_professional_type', 'exec.council as evolution_council',
        'exec.external_source as evolution_professional_source', 'exec.external_id as evolution_professional_external_id')
      .orderBy('a.service_date', 'desc').orderBy('a.appointment_id'),
    db('reception_audit_days').where({ branch_id: branchId }).whereBetween('service_date', [from, to])
      .whereNotNull('collected_at').whereNull('error_code').pluck('service_date'),
  ])
  const appointments = snapshots.flatMap(record => {
    const appointment = parseJson(record.snapshot)
    if (!appointment || (!appointment.physio && !record.stenci_record_id)) return []
    const date = dateText(record.service_date)
    const window = windows?.get(appointment.insuranceId)
    if (windows && (!window || date < window.from || date > window.to)) return []
    return [{ appointment, record: { ...record, date } }]
  })
  const distinct = key => [...new Set(appointments.map(({ appointment }) => appointment[key]).filter(Boolean))]
  const [treatments, links, negotiated] = await Promise.all([
    db('guide_processes as gp').join('patients as p', 'p.id', 'gp.patient_id')
      .join('patient_insurances as pi', 'pi.id', 'gp.patient_insurance_id')
      .join('insurance_providers as ip', 'ip.id', 'pi.insurance_provider_id')
      .leftJoin('professionals as ref', 'ref.id', 'gp.referring_physiotherapist_id')
      .where({ 'p.external_source': 'STENCI', 'ip.external_source': 'STENCI' }).whereIn('p.external_id', distinct('patientId'))
      .whereNull('gp.deleted_at').select('gp.id', 'gp.treatment_root_id', 'gp.continuation_of_id', 'gp.guide_number',
        'gp.assessment_date', 'gp.expected_start_date', 'gp.created_at', 'gp.referring_physiotherapist_id',
        'ref.full_name as referrer', 'p.external_id as patient_external_id', 'ip.external_id as insurer_external_id'),
    db('reception_audit_guide_links').where({ branch_id: branchId }).whereIn('bundle_id', distinct('bundleId')).select('bundle_id', 'process_id'),
    linkQuery(db).join('insurance_providers as ip', 'ip.id', 'link.insurance_provider_id')
      .join('insurance_transfer_rates as rate', 'rate.insurance_procedure_id', 'link.id')
      .where({ 'ip.external_source': 'STENCI' }).whereIn('ip.external_id', distinct('insuranceId')).where('rate.effective_from', '<=', to)
      .select('ip.external_id', 'procedure.code', 'link.id as link_id', 'link.description', ...rateColumns.map(column => `rate.${column}`))
      .orderBy('rate.effective_from', 'desc'),
  ])
  const byPatient = group(treatments, 'patient_external_id')
  const byBundle = new Map(links.map(row => [row.bundle_id, row.process_id]))
  const byInsurer = new Map([...group(negotiated, 'external_id')].map(([insurer, rows]) => [insurer,
    group(rows.map(row => ({ ...row, ...rateOutput(row), code: normalize(row.code) })), 'code')]))
  const empty = new Map()
  const selected = new Set(professionalIds)
  const items = appointments.flatMap(({ appointment, record }) => {
    const treatment = findTreatment(appointment, record.date, byPatient.get(appointment.patientId) || [], byBundle.get(appointment.bundleId))
    const executorId = record.evolution_professional_id ?? externalIds.get(appointment.professionalId)
    const referrerId = treatment?.referring_physiotherapist_id
    const catalog = byInsurer.get(appointment.insuranceId) || empty
    return [...new Set([executorId, referrerId])].filter(id => selected.has(id)).map(professionalId => ({
      professionalId, id: record.appointment_id, patientId: appointment.patientId, patient: appointment.patientName, date: record.date,
      startAt: appointment.startAt, insurance: appointment.insuranceName || null,
      ...(windows ? { insuranceId: appointment.insuranceId } : {}), executorName: record.executor_name || appointment.professionalName,
      ...calculate(appointment, record, treatment, catalog, { executor: professionalId === executorId, referrer: professionalId === referrerId }),
    }))
  }).sort((a, b) => String(b.startAt || b.date).localeCompare(String(a.startAt || a.date)) || a.id.localeCompare(b.id))
  return { items, collected: collected.map(dateText) }
}

module.exports = { physiotherapists, listRates, saveRate, getSettings, saveSettings, options, report, scan, calculate, findTreatment, amountForItem }
