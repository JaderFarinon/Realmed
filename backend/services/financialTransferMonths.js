const { localToday, dateText, daysBetween } = require('./billingAgendaCollection')
const { fail, parseJson } = require('./whatsappAutomation')
const transfers = require('./financialTransfers')
const { groupOf, plansForProvider } = require('../../integrations/stenci/financialTransferV1')
const { adjustmentOutput, recalculate } = require('./financialTransferCalculation')
const { reviewTransfers } = require('./financialTransferReview')
const { isDeepStrictEqual } = require('node:util')

const defaultPeriod = { startOffset: 0, startDay: 1, endOffset: 0, endDay: null, revision: 0 }
const maxId = 4294967295
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max
const monthFormat = /^20\d{2}-(0[1-9]|1[0-2])$/
const cents = value => value == null ? null : Number(value)
const insurers = db => db('insurance_providers').where({ external_source: 'STENCI' })
  .whereNotNull('external_id').whereNot('external_id', '')
const key = (professionalId, appointmentId) => professionalId + ':' + appointmentId
const monthTable = 'financial_transfer_months'
const lineTable = 'financial_transfer_lines'
const historyTable = 'financial_transfer_line_history'
const v1ProfessionalTable = 'financial_transfer_v1_professionals'

function resolvePeriod(month, period) {
  if (typeof month !== 'string' || !monthFormat.test(month)) throw fail('Informe um mês de referência válido.', 422)
  function endpoint(offset, day) {
    const [year, monthNumber] = month.split('-').map(Number)
    const last = new Date(Date.UTC(year, monthNumber + offset, 0))
    last.setUTCDate(day == null ? last.getUTCDate() : Math.min(day, last.getUTCDate()))
    return last.toISOString().slice(0, 10)
  }
  const from = endpoint(period.startOffset, period.startDay)
  const to = endpoint(period.endOffset, period.endDay)
  if (from > to) throw fail('O início do período do convênio deve ser anterior ou igual ao fim.', 422)
  return { from, to }
}

function periodOutput(row, group = null) {
  return row ? {
    startOffset: row.start_offset, startDay: row.start_day, endOffset: row.end_offset, endDay: row.end_day, revision: row.revision,
  } : group === 'unimed' ? { startOffset: 0, startDay: 16, endOffset: 1, endDay: 15, revision: 0 } : { ...defaultPeriod }
}

function transferVersion(value = 'V2') {
  if (!['V1', 'V2'].includes(value)) throw fail('Selecione V1 ou V2.', 422)
  return value
}

const periodTable = version => version === 'V1' ? 'insurance_transfer_v1_periods' : 'insurance_transfer_periods'

async function periodOptions(db, version = 'V2') {
  const available = await insurers(db).select('id', 'name', 'external_id').orderBy('name').orderBy('id')
  const rows = version === 'V1' ? available.filter(row => plansForProvider(row.external_id).length) : available
  const saved = await db(periodTable(version)).whereIn('insurance_provider_id', rows.map(row => row.id))
  const byId = new Map(saved.map(row => [row.insurance_provider_id, periodOutput(row)]))
  return rows.map(row => ({ id: row.id, name: row.name, period: byId.get(row.id) ||
    periodOutput(null, version === 'V1' ? groupOf(plansForProvider(row.external_id)[0]) : null) }))
}

async function savePeriod(db, insuranceId, input, actorId, version = 'V2') {
  const { startOffset, startDay, endOffset, endDay, revision } = input || {}
  const validDay = value => value === null || integer(value, 1, 31)
  if (!integer(startOffset, -1, 1) || !integer(endOffset, -1, 1) ||
      !validDay(startDay) || !validDay(endDay) || !integer(revision, 0, maxId - 1)) {
    throw fail('Informe os dias e meses de início e fim do período.', 422)
  }
  // A leap year and an ordinary year together cover each possible month length.
  for (const year of [2027, 2028]) {
    for (let month = 1; month <= 12; month++) {
      resolvePeriod(year + '-' + String(month).padStart(2, '0'), { startOffset, startDay, endOffset, endDay })
    }
  }
  return db.transaction(async trx => {
    const insurance = await insurers(trx).where({ id: insuranceId }).forUpdate().first('id', 'external_id')
    if (!insurance || (version === 'V1' && !plansForProvider(insurance.external_id).length)) throw fail('Convênio não encontrado nesta versão.', 404)
    const scope = { insurance_provider_id: insuranceId }
    const table = () => trx(periodTable(version))
    const current = await table().where(scope).first()
    if ((current?.revision || 0) !== revision) throw fail('O período mudou. Recarregue antes de salvar.', 409)
    const values = {
      start_offset: startOffset, start_day: startDay, end_offset: endOffset, end_day: endDay,
      revision: revision + 1, updated_by: actorId, updated_at: trx.fn.now(),
    }
    if (current) await table().where(scope).update(values)
    else await table().insert({ ...scope, ...values })
    return periodOutput(values)
  })
}

function selectedIds(values, maximum) {
  if (!Array.isArray(values) || !values.length || values.length > maximum ||
      values.some(value => !integer(value, 1, maxId)) || new Set(values).size !== values.length) {
    throw fail('Confira a seleção de profissionais e convênios.', 422)
  }
  return values
}

const forBranch = (db, branchId) => db(monthTable).where({ branch_id: branchId })
const visibleLines = (db, monthId) => db(lineTable).where({ month_id: monthId }).whereNull('deleted_at')

async function assertGenerationTarget(db, branchId, { version, referenceMonth, targetId, revision, allowSameMonth }) {
  if (targetId) {
    const target = await findMonth(db, branchId, targetId)
    if (version !== target.version || referenceMonth !== target.reference_month || revision !== target.revision) {
      throw fail('O repasse foi alterado. Reabra a edição para consultar a versão atual.', 409)
    }
    return
  }
  if (await forBranch(db, branchId).where({ version, reference_month: referenceMonth }).first('id')) {
    if (!(await transfers.getSettings(db)).allowMultiplePerMonth) {
      throw fail('Já existe um repasse para este mês. A configuração permite um fechamento por versão e mês.', 409, 'TRANSFER_SAME_MONTH_DISABLED')
    }
    if (!allowSameMonth) throw fail('Já existe um repasse para este mês. Confirme para gerar outro.', 409, 'TRANSFER_SAME_MONTH')
  }
}

async function prepare(db, branchId, input, version, now, targetId) {
  const { referenceMonth, revision, label } = input || {}
  const today = localToday(now)
  if (typeof referenceMonth !== 'string' || !monthFormat.test(referenceMonth) || referenceMonth > today.slice(0, 7)) {
    throw fail('Selecione um mês de referência até o mês atual.', 422)
  }
  if (label != null && (typeof label !== 'string' || label.trim().length > 100 || /[\u0000-\u001f\u007f]/.test(label))) {
    throw fail('Informe uma identificação de até 100 caracteres.', 422)
  }
  if (targetId && !integer(revision, 1, maxId - 1)) throw fail('Reabra a edição para carregar o repasse atual.', 422)
  const target = { version, referenceMonth, targetId, revision, allowSameMonth: input.allowSameMonth === true }
  await assertGenerationTarget(db, branchId, target)
  const submitted = input.professionalIds
  const externalSelection = version === 'V1' && Array.isArray(submitted) && submitted.length > 0 &&
    submitted.length <= 200 && submitted.every(id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id))
  const professionalIds = externalSelection ? submitted.map(id => id.toLowerCase()) : selectedIds(submitted, 200)
  if (new Set(professionalIds).size !== professionalIds.length) throw fail('Confira a seleção de profissionais.', 422)
  const insuranceIds = selectedIds(input.insuranceIds, 200)
  const professionals = externalSelection ? professionalIds.map(id => ({ id, external_id: id }))
    : await (version === 'V1'
      ? db('professionals').where({ external_source: 'STENCI', active: 1 }).whereNotNull('external_id')
      : transfers.physiotherapists(db)).whereIn('id', professionalIds)
      .select('id', 'full_name', 'external_source', 'external_id').orderBy('full_name').orderBy('id')
  const providers = await insurers(db).whereIn('id', insuranceIds).select('id', 'name', 'external_id').orderBy('name')
  if (professionals.length !== professionalIds.length || providers.length !== insuranceIds.length ||
      new Set(providers.map(row => row.external_id)).size !== providers.length ||
      (version === 'V1' && (providers.some(row => !plansForProvider(row.external_id).length) ||
        new Set(professionals.map(row => row.external_id)).size !== professionals.length))) {
    throw fail('Reveja os profissionais e os vínculos explícitos dos convênios selecionados.', 422)
  }
  const savedPeriods = await db(periodTable(version)).whereIn('insurance_provider_id', insuranceIds)
  const byId = new Map(savedPeriods.map(row => [row.insurance_provider_id, periodOutput(row)]))
  const windows = new Map(providers.map(provider => {
    const group = version === 'V1' ? groupOf(plansForProvider(provider.external_id)[0]) : null
    const period = byId.get(provider.id) || periodOutput(null, group)
    return [provider.external_id, { id: provider.id, name: provider.name, group, period, ...resolvePeriod(referenceMonth, period) }]
  }))
  return { ...target, label: label?.trim() || null, today, professionals, professionalIds, windows }
}

async function generate(db, branchId, input, actorId, now = new Date(), targetId) {
  return db.transaction(async trx => {
    const settings = await trx('financial_transfer_settings').where({ id: 1 }).forUpdate().first()
    if (settings?.origin !== 'ATTENDANCE') throw fail('O gatilho configurado ainda não possui datas verificadas por atendimento.', 409)
    const prepared = await prepare(trx, branchId, input, 'V2', now, targetId)
    const { today, professionals, windows } = prepared
    const ranges = [...windows.values()]
    const from = ranges.map(range => range.from).sort()[0]
    const lastDay = ranges.map(range => range.to).sort().at(-1)
    const to = lastDay < today ? lastDay : today
    const { items, collected } = from <= to
      ? await transfers.scan(trx, branchId, { from, to, professionals, windows })
      : { items: [], collected: [] }
    const days = new Set(collected)
    const coverage = ranges.map(range => {
      const periodDays = daysBetween(range.from, range.to)
      return { ...range, days: periodDays.length, collected: periodDays.filter(day => days.has(day)).length }
    })
    return persist(trx, branchId, actorId, prepared, { items, coverage, collected: days, origin: settings.origin })
  }, { isolationLevel: 'repeatable read' })
}

async function prepareV1(db, branchId, input, now = new Date(), targetId) {
  const prepared = await db.transaction(trx => prepare(trx, branchId, input, 'V1', now, targetId), { readOnly: true })
  const groups = new Map()
  for (const [id, window] of prepared.windows) {
    if (window.to > prepared.today) throw fail('O período de ' + window.name + ' ainda não terminou.', 422)
    const key = [window.group, window.from, window.to].join(':')
    if (!groups.has(key)) groups.set(key, { group: window.group, from: window.from, to: window.to, insuranceIds: [] })
    for (const planId of plansForProvider(id)) {
      if (groupOf(planId) !== window.group) throw fail('Convênio com planos de grupos diferentes na V1.', 422)
      groups.get(key).insuranceIds.push(planId)
    }
  }
  return { ...prepared, query: { professionals: prepared.professionals, windows: [...groups.values()] } }
}

async function saveV1(db, branchId, actorId, prepared, result) {
  const coverage = [...prepared.windows.values()].map(window => ({ ...window, source: 'ACCOUNT_REPORT' }))
  return db.transaction(async trx => {
    await trx('financial_transfer_settings').where({ id: 1 }).forUpdate().first()
    await assertGenerationTarget(trx, branchId, prepared)
    const roster = result.professionals || prepared.professionals
    const verified = new Map(roster.map(person => [person.id, person]))
    const ids = new Map()
    const professionals = []
    for (const requested of prepared.professionals) {
      const source = verified.get(requested.id)
      const externalId = requested.external_id.toLowerCase()
      if (source?.external_id?.toLowerCase() !== externalId || !source.full_name) {
        throw fail('O demonstrativo não confirmou um profissional selecionado no Stenci.', 502)
      }
      let registered = await trx(v1ProfessionalTable).where({ external_id: externalId }).first('id')
      if (!registered) {
        const local = await trx('professionals').where({ external_source: 'STENCI', external_id: externalId }).first('id')
        const localId = local?.id
        const unoccupied = localId && !await trx(v1ProfessionalTable).where({ id: localId }).first('id')
        const [id] = await trx(v1ProfessionalTable).insert({ external_id: externalId, ...(unoccupied ? { id: localId } : {}) })
        registered = { id: unoccupied ? localId : id }
      }
      ids.set(String(requested.id), registered.id)
      professionals.push({ id: registered.id, full_name: source.full_name })
    }
    const items = result.items.map(item => {
      const professionalId = ids.get(String(item.professionalId))
      if (!professionalId) throw fail('O demonstrativo contém um profissional fora da seleção.', 502)
      return { ...item, professionalId }
    })
    const duplicates = Object.fromEntries([...ids].map(([requestId, id]) => [id, result.duplicates?.[requestId] || {}]))
    return persist(trx, branchId, actorId, { ...prepared, professionals, professionalIds: professionals.map(row => row.id) },
      { items, duplicates, coverage, origin: 'STENCI_ACCOUNT' })
  }, { isolationLevel: 'repeatable read' })
}

async function persist(trx, branchId, actorId, prepared, { origin, items, coverage, collected, duplicates }) {
  const { professionals, professionalIds, referenceMonth, version, targetId, revision, label } = prepared
  const people = professionals.map(person => ({ id: person.id, name: person.full_name }))
  const names = new Map(people.map(person => [person.id, person.name]))
  const occupied = new Map()
  const overlapping = new Map()
  const appointments = [...new Set(items.map(item => item.id))]
  for (let i = 0; i < appointments.length; i += 500) {
    const rows = await trx(lineTable).where({ branch_id: branchId, version }).whereIn('professional_id', professionalIds)
      .whereNotNull('reservation').modify(query => { if (targetId) query.whereNot('month_id', targetId) })
      .whereIn('appointment_id', appointments.slice(i, i + 500))
      .select('id', 'revision', 'month_id', 'deleted_at', 'professional_id', 'appointment_id')
    for (const row of rows) occupied.set(key(row.professional_id, row.appointment_id), row)
  }
  const monthFields = { origin, label,
    coverage: JSON.stringify(coverage), professionals: JSON.stringify(people), legacy_summary: duplicates ? JSON.stringify(duplicates) : null,
  }
  let id = targetId
  if (id) await forBranch(trx, branchId).where({ id }).update({ ...monthFields, revision: revision + 1 })
  else [id] = await trx(monthTable).insert({
    ...monthFields, branch_id: branchId, reference_month: referenceMonth, version, created_by: actorId,
  })
  const rows = []
  let skipped = 0
  for (const { professionalId, id: appointmentId, patientId: _patientId, ...snapshot } of items) {
    const itemKey = key(professionalId, appointmentId)
    if (occupied.has(itemKey)) {
      skipped++
      const previous = occupied.get(itemKey)
      if (previous && !previous.deleted_at) overlapping.set(previous.id, previous)
      continue
    }
    occupied.set(itemKey, null)
    rows.push({
      month_id: id, branch_id: branchId, version, professional_id: professionalId, professional_name: names.get(professionalId),
      appointment_id: appointmentId, attendance_date: snapshot.date, original_cents: snapshot.amountCents,
      amount_cents: snapshot.amountCents, snapshot: JSON.stringify(snapshot),
    })
  }
  const overlaps = []
  if (overlapping.size) {
    const bySource = new Map()
    for (const row of overlapping.values()) {
      if (!bySource.has(row.month_id)) bySource.set(row.month_id, [])
      bySource.get(row.month_id).push({ id: row.id, revision: row.revision })
    }
    const sources = await forBranch(trx, branchId).whereIn('id', [...bySource.keys()])
      .select('id', 'label', 'reference_month').orderBy('reference_month').orderBy('id')
    for (const source of sources) {
      overlaps.push({ id: source.id, label: source.label, referenceMonth: source.reference_month, items: bySource.get(source.id) })
    }
  }
  const offer = overlaps.length ? { overlaps, revision: targetId ? revision + 1 : 1 } : {}
  if (targetId) {
    const result = await reconcile(trx, prepared, actorId, rows, collected)
    return { id, skipped: skipped + result.skipped, total: result.total, coverage, ...offer }
  }
  if (rows.length) await trx.batchInsert(lineTable, rows, 150)
  return { id, total: rows.length, skipped, coverage, ...offer }
}

// The V1 workbook has no appointment ID. Match changed source values only when both sides identify one row.
function legacyMatchKey(row) {
  const { legacy, startAt } = parseJson(row.snapshot)
  const raw = legacy?.raw
  return raw && startAt && raw.Paciente && raw['Convênio'] && raw['Código'] && JSON.stringify([
    row.professional_id, startAt, raw.Paciente, raw['Convênio'], raw['Código'], raw.Procedimento, raw['Recebido através'],
  ])
}

async function reconcile(trx, prepared, actorId, incoming, collected) {
  const { targetId, version, referenceMonth, professionalIds, windows } = prepared
  const prior = await trx(lineTable).where({ month_id: targetId }).select('*',
    trx.raw(`EXISTS (SELECT 1 FROM ?? AS h WHERE h.line_id = ??.id AND h.event = 'EDIT') AS manually_edited`, [historyTable, lineTable]),
    trx.raw(`EXISTS (SELECT 1 FROM ?? AS h WHERE h.line_id = ??.id AND h.event = 'TRANSFER') AS transferred`, [historyTable, lineTable]))
    .orderByRaw('reservation IS NULL').orderBy('id', 'desc')
  const byExactKey = new Map()
  for (const row of prior) {
    const match = key(row.professional_id, row.appointment_id)
    if (!byExactKey.has(match)) byExactKey.set(match, row)
  }
  const consumed = new Set()
  const matches = incoming.map(row => {
    const old = byExactKey.get(key(row.professional_id, row.appointment_id))
    if (old) consumed.add(old.id)
    return { row, old }
  })
  if (version === 'V1') {
    const unmatched = new Map()
    for (const row of prior) {
      if (row.reservation == null || consumed.has(row.id)) continue
      const id = legacyMatchKey(row)
      if (!id) continue
      if (unmatched.has(id)) unmatched.get(id).push(row)
      else unmatched.set(id, [row])
    }
    for (const match of matches) {
      if (match.old) continue
      const id = legacyMatchKey(match.row)
      const candidates = id && unmatched.get(id)
      if (!candidates) continue
      if (candidates.length !== 1 || consumed.has(candidates[0].id)) {
        throw fail('O demonstrativo alterou linhas semelhantes. Confira a seleção antes de recalcular.', 409)
      }
      match.old = candidates[0]
      consumed.add(match.old.id)
    }
  }
  const audit = [], insert = []
  let skipped = 0
  async function update(old, fields, event) {
    await trx(lineTable).where({ id: old.id }).update({ ...fields, revision: old.revision + 1 })
    if (event) audit.push({ line_id: old.id, event, before_cents: old.amount_cents,
      after_cents: event === 'OMIT' ? null : ('amount_cents' in fields ? fields.amount_cents : old.amount_cents),
      from_month: referenceMonth, actor_id: actorId })
  }
  for (const { row, old } of matches) {
    if (!old) { insert.push(row); continue }
    if (old.reservation != null && old.deleted_at) {
      if (old.appointment_id !== row.appointment_id) await update(old, { appointment_id: row.appointment_id })
      skipped++
      continue
    }
    const { amount_cents, original_cents, snapshot, appointment_id, professional_name, attendance_date } = row
    const updated = old.manually_edited || old.transferred ? { appointment_id }
      : { amount_cents, original_cents, snapshot, appointment_id, professional_name, attendance_date }
    if (version === 'V1' && (old.manually_edited || old.transferred)) {
      const occurrences = parseJson(snapshot).legacy?.occurrences
      const previous = parseJson(old.snapshot)
      if (occurrences !== undefined && previous.legacy && occurrences !== previous.legacy.occurrences) {
        updated.snapshot = JSON.stringify({ ...previous, legacy: { ...previous.legacy, occurrences } })
      }
    }
    const restored = old.reservation == null
    if (restored || Object.entries(updated).some(([field, value]) => field === 'snapshot'
      ? !isDeepStrictEqual(parseJson(old.snapshot), parseJson(value))
      : field === 'attendance_date' ? dateText(old[field]) !== value
        : field.endsWith('_cents') ? cents(old[field]) !== value : old[field] !== value)) {
      await update(old, { ...updated, reservation: 1, deleted_at: null }, restored ? 'RESTORE' : 'RECALCULATE')
    }
  }
  const selected = new Set(professionalIds)
  for (const old of prior) {
    if (old.deleted_at || old.transferred || consumed.has(old.id)) continue
    const date = dateText(old.attendance_date)
    if (collected && !collected.has(date) && selected.has(old.professional_id)) {
      const source = parseJson(old.snapshot)
      const window = source.insuranceId ? windows.get(source.insuranceId)
        : [...windows.values()].find(item => item.name === source.insurance)
      if (window && date >= window.from && date <= window.to) continue
    }
    await update(old, { deleted_at: trx.fn.now(), reservation: null }, 'OMIT')
  }
  if (insert.length) await trx.batchInsert(lineTable, insert, 150)
  if (audit.length) await trx.batchInsert(historyTable, audit, 150)
  const { total } = await visibleLines(trx, targetId).count({ total: '*' }).first()
  return { total: Number(total), skipped }
}

const aggregates = query => query.count({ total: 'id' })
  .sum({ total_cents: 'amount_cents' }).sum({ pending: query.client.raw('amount_cents IS NULL') })
const totals = row => ({ total: Number(row?.total || 0), totalCents: Number(row?.total_cents || 0), pending: Number(row?.pending || 0) })
const monthOutput = row => ({ id: row.id, label: row.label, revision: row.revision, referenceMonth: row.reference_month,
  version: row.version, origin: row.origin, createdAt: row.created_at, createdBy: row.created_by_name })

async function list(db, branchId, version = 'V2') {
  const totalByMonth = aggregates(db(lineTable).where({ branch_id: branchId, version }).whereNull('deleted_at'))
    .select('month_id').groupBy('month_id').as('totals')
  const rows = await db(monthTable + ' as m').where({ 'm.branch_id': branchId, 'm.version': version })
    .leftJoin(totalByMonth, 'totals.month_id', 'm.id').leftJoin('users as u', 'u.id', 'm.created_by')
    .leftJoin('people as p', 'p.id', 'u.person_id')
    .select('m.id', 'm.label', 'm.revision', 'm.reference_month', 'm.version', 'm.origin', 'm.created_at', 'totals.total', 'totals.total_cents', 'totals.pending',
      db.raw('COALESCE(p.full_name, u.username) as created_by_name')).orderBy('m.reference_month', 'desc').orderBy('m.id', 'desc')
  return rows.map(row => ({ ...monthOutput(row), ...totals(row) }))
}

async function findMonth(db, branchId, id) {
  const row = await forBranch(db, branchId).where({ id }).first()
  if (!row) throw fail('Repasse não encontrado.', 404)
  return row
}

async function removeMonth(db, branchId, id, revision) {
  if (!integer(revision, 1, maxId)) throw fail('Atualize o repasse antes de excluir.', 422)
  return db.transaction(async trx => {
    await trx('financial_transfer_settings').where({ id: 1 }).forUpdate().first()
    const month = await findMonth(trx, branchId, id)
    if (month.revision !== revision) throw fail('O repasse mudou. Atualize os dados antes de excluir.', 409)
    const lines = () => trx(lineTable).where({ month_id: id })
    await trx(historyTable).whereIn('line_id', lines().select('id')).delete()
    const removed = await lines().delete()
    await forBranch(trx, branchId).where({ id }).delete()
    return { removed }
  })
}

async function generationSelection(db, branchId, id, version) {
  const month = await findMonth(db, branchId, id)
  if (month.version !== version) throw fail('Este repasse pertence a outra versão.', 422)
  const professionalIds = parseJson(month.professionals).map(person => person.id)
  const linked = version === 'V1' ? await db(v1ProfessionalTable).whereIn('id', professionalIds).select('id', 'external_id') : []
  const external = new Map(linked.map(row => [row.id, row.external_id]))
  return { ...monthOutput(month), professionalIds: version === 'V1' ? professionalIds.map(id => external.get(id) || null) : professionalIds,
    insuranceIds: parseJson(month.coverage).map(window => window.id) }
}

async function detail(db, branchId, id) {
  const month = await findMonth(db, branchId, id)
  const current = await aggregates(visibleLines(db, id)).select('professional_id')
    .min({ professional_name: 'professional_name' }).groupBy('professional_id')
  const professionals = new Map(parseJson(month.professionals).map(row => [row.id, { ...row, ...totals() }]))
  for (const row of current) {
    const name = professionals.get(row.professional_id)?.name || row.professional_name
    professionals.set(row.professional_id, { id: row.professional_id, name, ...totals(row) })
  }
  return { ...monthOutput(month), coverage: parseJson(month.coverage),
    professionals: [...professionals.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id) }
}

function lineOutput(row) {
  const snapshot = parseJson(row.snapshot)
  const originalCents = cents(row.original_cents), amountCents = cents(row.amount_cents)
  return { ...adjustmentOutput(snapshot, originalCents, amountCents), id: row.id, professionalId: row.professional_id,
    professionalName: row.professional_name, date: dateText(row.attendance_date), amountCents, originalCents,
    hasCalculationAdjustment: Boolean(snapshot.calculation), revision: row.revision }
}

async function review(db, month) {
  const [{ priceDeviationPercent }, rows] = await Promise.all([
    transfers.getSettings(db),
    visibleLines(db, month.id).select('id', 'professional_id', 'appointment_id', 'attendance_date', 'snapshot'),
  ])
  return reviewTransfers(rows, month.version, priceDeviationPercent)
}

async function lines(db, branchId, id, input) {
  const month = await findMonth(db, branchId, id)
  const professionalId = Number(input.professionalId), page = Number(input.page ?? 1), pageSize = Number(input.pageSize ?? 10)
  if (!integer(professionalId, 1, maxId) || !integer(page, 1, maxId) || !integer(pageSize, 1, 100)) {
    throw fail('Selecione um profissional e uma página válidos.', 422)
  }
  const query = visibleLines(db, id).where({ professional_id: professionalId })
  const sort = input.sort ?? 'date'
  const direction = input.direction ?? 'desc'
  if (!['asc', 'desc'].includes(direction)) throw fail('Direção de ordenação inválida.', 422)
  const textAt = path => db.raw("CONVERT(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(snapshot, ?)), 'null') USING utf8mb4) COLLATE utf8mb4_unicode_ci", [path])
  switch (sort) {
    case 'date': query.orderBy('attendance_date', direction); break
    case 'patient': query.orderBy(textAt('$.patient'), direction); break
    case 'insurance': query.orderBy(textAt('$.insurance'), direction); break
    case 'amountCents': query.orderByRaw('amount_cents IS NULL').orderBy('amount_cents', direction); break
    case 'legacy':
      if (month.version !== 'V1') throw fail('Ordenação indisponível para esta versão do repasse.', 422)
      query.orderBy(textAt('$.legacy.raw."Código"'), direction).orderBy(textAt('$.legacy.raw.Procedimento'), direction)
      break
    case 'origin':
      if (month.version !== 'V2') throw fail('Ordenação indisponível para esta versão do repasse.', 422)
      query.orderBy(db.raw(`CASE
        WHEN JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.executor')) <> 'true' THEN 2
        WHEN JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.receivesIndication')) = 'true' THEN 1 ELSE 0 END`), direction)
      break
    default: throw fail('Coluna de ordenação inválida.', 422)
  }
  const total = Number((await query.clone().clearOrder().count({ total: '*' }).first()).total)
  const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)))
  const rows = await query.orderBy('id', 'desc')
    .limit(pageSize).offset((current - 1) * pageSize)
  const [edits, alerts] = rows.length ? await Promise.all([
    db(historyTable).whereIn('line_id', rows.map(row => row.id)).whereIn('event', ['EDIT', 'RECALCULATE', 'RESTORE']).distinct('line_id'),
    review(db, month),
  ]) : [[], new Map()]
  const editedLines = new Set(edits.map(row => row.line_id))
  return { items: rows.map(row => ({ ...lineOutput(row), hasValueHistory: editedLines.has(row.id),
    reviewAlerts: alerts.get(row.id) || [] })), page: current, total }
}

async function printable(db, branchId, id) {
  const month = await detail(db, branchId, id)
  const rows = await visibleLines(db, id).orderBy('professional_name').orderBy('attendance_date').orderBy('id')
    .select('id', 'professional_id', 'professional_name', 'attendance_date', 'amount_cents', 'original_cents',
      db.raw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.patient')) as patient"),
      db.raw("NULLIF(JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.insurance')), 'null') as insurance"),
      db.raw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.startAt')) as start_at"),
      db.raw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.legacy.raw.\"Código\"')) as procedure_code"),
      db.raw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.legacy.raw.Procedimento')) as procedure_name"))
  return { ...month, items: rows.map(row => ({
    id: row.id, professionalId: row.professional_id, patient: row.patient, insurance: row.insurance,
    date: dateText(row.attendance_date), amountCents: cents(row.amount_cents), originalCents: cents(row.original_cents),
    ...(month.version === 'V1' ? { startAt: row.start_at, procedureCode: row.procedure_code, procedureName: row.procedure_name } : {}),
  })) }
}

async function exportV1(db, branchId, monthId, professionalId) {
  const month = await findMonth(db, branchId, monthId)
  if (month.version !== 'V1') throw fail('Este formato é específico do repasse V1.', 404)
  const rows = await visibleLines(db, monthId).where({ professional_id: professionalId }).orderBy('attendance_date').orderBy('id')
  const professional = parseJson(month.professionals).find(row => row.id === professionalId)
  if (!professional && !rows.length) throw fail('Profissional não encontrado neste repasse.', 404)
  const alerts = rows.length ? await review(db, month) : new Map()
  const items = rows.map(row => ({ ...lineOutput(row), sourceRecipient: parseJson(row.snapshot).legacy?.raw['Acerto executante R$'],
    reviewAlerts: alerts.get(row.id) || [] }))
  const sourceWindows = items.flatMap(item => item.legacy?.accountPeriod
    ? [{ group: item.legacy.group, ...item.legacy.accountPeriod }] : [])
  const coverage = new Map()
  for (const window of [...parseJson(month.coverage), ...sourceWindows]) {
    const text = dateTextBR(window.from) + ' a ' + dateTextBR(window.to)
    coverage.set(window.group + ':' + text, { group: window.group, text })
  }
  return { id: month.id, label: month.label, referenceMonth: month.reference_month, name: professional?.name || rows[0].professional_name, items,
    coverage: [...coverage.values()], duplicates: parseJson(month.legacy_summary)?.[professionalId] || {} }
}

const dateTextBR = value => value.split('-').reverse().join('/')

function validSelections(items) {
  return Array.isArray(items) && items.length > 0 &&
    items.every(item => integer(item?.id, 1, maxId) && integer(item?.revision, 1, maxId - 1)) &&
    new Set(items.map(item => item.id)).size === items.length
}

async function selectedLines(trx, monthId, items) {
  const revisions = new Map(items.map(item => [item.id, item.revision]))
  const rows = await visibleLines(trx, monthId).whereIn('id', [...revisions.keys()]).orderBy('id').forUpdate()
  if (rows.length !== items.length || rows.some(row => row.revision !== revisions.get(row.id))) {
    throw fail('Um registro selecionado mudou. Atualize o repasse antes de tentar novamente.', 409)
  }
  return rows
}

async function changeAllocation(trx, month, destination, rows, actorId) {
  const action = destination ? 'TRANSFER' : 'DELETE'
  const updates = { revision: trx.raw('revision + 1') }
  if (destination) updates.month_id = destination.id
  else updates.deleted_at = trx.fn.now()
  await trx(lineTable).whereIn('id', rows.map(row => row.id)).update(updates)
  await trx.batchInsert(historyTable, rows.map(row => ({
    line_id: row.id, event: action, before_cents: row.amount_cents,
    after_cents: destination ? row.amount_cents : null,
    from_month: month.reference_month, to_month: destination?.reference_month ?? null,
    from_run_id: month.id, to_run_id: destination?.id ?? null, actor_id: actorId,
  })), 150)
}

async function transferOverlaps(db, branchId, destinationId, actorId, { revision, sources } = {}) {
  if (!integer(revision, 1, maxId - 1) || !Array.isArray(sources) || !sources.length ||
      sources.some(source => !integer(source?.id, 1, maxId) || source.id === destinationId || !validSelections(source.items)) ||
      new Set(sources.map(source => source.id)).size !== sources.length) {
    throw fail('Confira a seleção de itens a transferir.', 422)
  }
  return db.transaction(async trx => {
    await trx('financial_transfer_settings').where({ id: 1 }).forUpdate().first()
    const destination = await findMonth(trx, branchId, destinationId)
    if (destination.revision !== revision) throw fail('O repasse de destino mudou. Atualize os dados antes de transferir.', 409)
    let changed = 0
    for (const { id, items } of sources) {
      const source = await findMonth(trx, branchId, id)
      if (source.version !== destination.version) throw fail('Escolha repasses da mesma versão.', 422)
      for (let i = 0; i < items.length; i += 500) {
        const rows = await selectedLines(trx, id, items.slice(i, i + 500))
        await changeAllocation(trx, source, destination, rows, actorId)
        changed += rows.length
      }
    }
    await forBranch(trx, branchId).whereIn('id', [destinationId, ...sources.map(source => source.id)]).increment('revision', 1)
    return { changed }
  })
}

async function mutate(db, branchId, monthId, actorId, input) {
  const { action, items, destinationId, amountCents, adjustment } = input || {}
  if (!['EDIT', 'RECALCULATE', 'DELETE', 'TRANSFER'].includes(action) || !validSelections(items) || items.length > 500 ||
      (action === 'EDIT' && (items.length !== 1 || !integer(amountCents, -1000000000000, 1000000000000))) ||
      (action === 'RECALCULATE' && items.length !== 1) ||
      (action === 'TRANSFER' && (!integer(destinationId, 1, maxId) || destinationId === monthId))) {
    throw fail('Confira os registros selecionados, o valor ou o mês de destino.', 422)
  }
  return db.transaction(async trx => {
    await trx('financial_transfer_settings').where({ id: 1 }).forUpdate().first()
    const ids = action === 'TRANSFER' ? [monthId, destinationId] : [monthId]
    const months = await forBranch(trx, branchId).whereIn('id', ids).orderBy('id').forUpdate()
    if (months.length !== ids.length) throw fail('Repasse de origem ou destino não encontrado.', 404)
    const month = months.find(row => row.id === monthId)
    const destination = months.find(row => row.id === destinationId)
    if (destination && destination.version !== month.version) throw fail('Escolha um repasse de destino da mesma versão.', 422)
    if (action === 'EDIT' && month.version !== 'V1' && amountCents < 0) throw fail('Informe um valor não negativo para a V2.', 422)
    const rows = await selectedLines(trx, monthId, items)
    if (action === 'EDIT' || action === 'RECALCULATE') {
      const [row] = rows
      const original = cents(row.original_cents), current = cents(row.amount_cents)
      const snapshot = parseJson(row.snapshot)
      const result = action === 'RECALCULATE' ? recalculate(month.version, snapshot, original, current, adjustment) : null
      if (action === 'RECALCULATE' ? !result : current === amountCents) return { changed: 0 }
      const payable = result ? result.amountCents : amountCents
      const updates = { revision: row.revision + 1, amount_cents: payable }
      if (result) updates.snapshot = JSON.stringify({ ...snapshot, calculation: result.calculation })
      await trx(lineTable).where({ id: row.id }).update(updates)
      await trx(historyTable).insert({ line_id: row.id, event: 'EDIT', before_cents: current, after_cents: payable,
        from_month: month.reference_month, actor_id: actorId,
        ...(result ? { calculation_changes: JSON.stringify(result.changes) } : {}) })
      await forBranch(trx, branchId).where({ id: monthId }).increment('revision', 1)
      return { changed: 1, line: { ...lineOutput({ ...row, ...updates }), hasValueHistory: true } }
    }
    await changeAllocation(trx, month, destination, rows, actorId)
    await forBranch(trx, branchId).whereIn('id', ids).increment('revision', 1)
    return { changed: rows.length }
  })
}

async function history(db, branchId, monthId, lineId) {
  await findMonth(db, branchId, monthId)
  if (!await db(lineTable).where({ id: lineId, month_id: monthId }).first('id')) throw fail('Atendimento não encontrado no repasse.', 404)
  const rows = await db(historyTable + ' as h').where('h.line_id', lineId)
    .leftJoin('users as u', 'u.id', 'h.actor_id').leftJoin('people as p', 'p.id', 'u.person_id')
    .leftJoin(monthTable + ' as src', 'src.id', 'h.from_run_id').leftJoin(monthTable + ' as dest', 'dest.id', 'h.to_run_id')
    .select('h.*', 'src.label as source_label', 'dest.label as destination_label', db.raw('COALESCE(p.full_name, u.username) as actor')).orderBy('h.id', 'desc')
  return rows.map(row => ({ id: row.id, event: row.event, beforeCents: cents(row.before_cents), afterCents: cents(row.after_cents),
    fromMonth: row.from_month, toMonth: row.to_month, actor: row.actor, createdAt: row.created_at,
    fromRun: row.from_run_id ? row.source_label || `Repasse #${row.from_run_id}` : null,
    toRun: row.to_run_id ? row.destination_label || `Repasse #${row.to_run_id}` : null,
    changes: parseJson(row.calculation_changes) || [] }))
}

module.exports = { transferVersion, resolvePeriod, periodOptions, savePeriod, list, generate, prepareV1, saveV1, generationSelection, detail, lines, printable, exportV1, mutate, history, removeMonth, transferOverlaps }
