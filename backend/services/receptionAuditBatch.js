const { randomUUID } = require('node:crypto')
const audit = require('./receptionAudit')
const proposals = require('./receptionAuditProposals')
const { AUTOMATIC_POLICY, AUTOMATIC_ABSENCE_ISSUE } = require('./receptionAuditRules')
const { processStartedAt } = require('./receptionAuditRecovery')
const { fail, parseJson } = require('./whatsappAutomation')
const { digest } = require('./whatsappAppointmentWrites')
const { externalId, timestamp } = require('../../integrations/stenci/receptionAgendaRead')

const minute = 60000
const pendingCutoff = now => new Date(Math.max(processStartedAt, +now - 25 * minute))
const scopeFor = (db, branchId, actorId) => db('reception_audit_proposals').where({ branch_id: branchId, actor_id: actorId })
  .whereRaw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.action')) = 'BULK_REPLACE'")
const invalid = message => fail(message, 422, 'RECEPTION_BATCH_INVALID')
const unavailable = () => fail('Proposta em lote não encontrada para esta conta.', 404, 'RECEPTION_BATCH_NOT_FOUND')
const canceled = () => fail('A validação foi cancelada.', 409, 'RECEPTION_BATCH_CANCELED')
const errorDetail = (error, fallback) => error.status ? error.message : fallback

async function find(db, branchId, actorId, id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw unavailable()
  const row = await scopeFor(db, branchId, actorId).where({ id }).first()
  if (!row) throw unavailable()
  return row
}

const selectedReview = ({ review = [], selection }) => selection ? review.filter(item => selection.includes(item.anchorId)) : review
const replacementKey = (id, index) => `reception:${id}:replace:${index}`

function publicBatch(row, now = new Date(), receipts = new Map()) {
  const snapshot = parseJson(row.snapshot)
  const { total, review = [], skipped = [], checking = null, execute = false } = snapshot
  const { outcomes = [] } = parseJson(row.execution_result) || {}
  let status = row.execution_state
  if (['PREPARING', 'READY'].includes(status) && +new Date(row.expires_at) <= +now) status = 'EXPIRED'
  if (status === 'PENDING' && +new Date(row.started_at) < +pendingCutoff(now)) status = 'UNCERTAIN'
  const validation = [
    ...review.map(({ anchorId, patientName, scheduleName, rows, timing }) => ({
      anchorId, patientName, scheduleName, ...timing, outcome: 'INCLUDED', replacements: rows.length,
    })),
    ...skipped.map(({ anchorId, patientName, scheduleName, detail, timing }) => ({
      anchorId, patientName, scheduleName, ...timing, outcome: 'EXCLUDED', detail,
    })),
  ].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const items = ['PREPARING', 'EXPIRED', 'CANCELED'].includes(status) ? [] : selectedReview(snapshot)
    .map(({ proposalId, timing, ...item }, index) => {
      const result = outcomes[index] || null
      const slotReceipts = item.rows.map((slot, slotIndex) => {
        const receipt = receipts.get(replacementKey(proposalId, slotIndex))
        if (slotIndex < (result?.applied || 0)) return 'CONFIRMED'
        if (receipt?.status === 'PENDING' || receipt?.status === 'AMBIGUOUS' || receipt?.status === 'FAILED') return receipt.status
        if (receipt?.status !== 'SUCCEEDED') return null
        const confirmed = parseJson(receipt.result_snapshot)
        return confirmed?.reconciled === true && externalId(confirmed.appointmentId) &&
          timestamp(confirmed.startDate) === timestamp(slot.startAt) ? 'CONFIRMED' : null
      })
      const confirmed = slotReceipts.filter(receipt => receipt === 'CONFIRMED').length
      return { ...item, result, ...(slotReceipts.some(Boolean) ? { slotReceipts, confirmed } : {}) }
    })
  return {
    id: row.id, status, expiresAt: new Date(row.expires_at).toISOString(), checkedAt: now.toISOString(), total,
    prepared: review.length + skipped.length,
    items,
    execute,
    validation: { checking: ['PREPARING', 'PENDING'].includes(status) ? checking : null, entries: validation },
    skipped: status === 'PREPARING' ? [] : skipped,
    processed: outcomes.length, applied: items.reduce((sum, item) => sum + (item.confirmed ?? item.result?.applied ?? 0), 0),
  }
}

async function get(db, branchId, actorId, id) {
  const row = await find(db, branchId, actorId, id)
  if (!['PENDING', 'PARTIAL', 'UNCERTAIN'].includes(row.execution_state)) return publicBatch(row)
  const { outcomes = [] } = parseJson(row.execution_result) || {}
  const keys = selectedReview(parseJson(row.snapshot)).flatMap((item, index) => {
    if (outcomes[index]?.status === 'SUCCEEDED') return []
    return item.rows.map((_, slotIndex) => replacementKey(item.proposalId, slotIndex))
  })
  if (!keys.length) return publicBatch(row)
  const receipts = await db('whatsapp_stenci_operations').where({ branch_id: branchId })
    .whereIn('operation_key', keys).whereIn('kind', ['SERIES_REPLACEMENT', 'RECEPTION_SERIES_APPEND'])
    .select('operation_key', 'status', 'result_snapshot')
  return publicBatch(row, new Date(), new Map(receipts.map(receipt => [receipt.operation_key, receipt])))
}

async function cancel(db, branchId, actorId, id) {
  const row = await find(db, branchId, actorId, id)
  if (row.execution_state !== 'PREPARING') return publicBatch(row)
  await scopeFor(db, branchId, actorId).where({ id, execution_state: 'PREPARING' })
    .update({ execution_state: 'CANCELED' })
  return get(db, branchId, actorId, id)
}

function run(task) {
  void task().catch(error => console.error('[Auditoria da recepção em lote]', error.code || error.name))
}

async function prepare(db, stenci, branchId, actorId, input, now = new Date(), applicationEnabled = () => false) {
  const execute = input.execute === true
  if (execute && !applicationEnabled()) throw fail('A aplicação de correções está desabilitada.', 409, 'RECEPTION_APPLY_DISABLED')
  const search = typeof input.search === 'string' ? input.search.trim().slice(0, 180).toLocaleLowerCase('pt-BR') : ''
  const anchorIds = input.anchorIds ?? null
  if (anchorIds !== null && (!Array.isArray(anchorIds) || !anchorIds.length || anchorIds.some(id => !externalId(id))))
    throw invalid('Selecione as séries da Auditoria.')
  const selected = anchorIds && new Set(anchorIds)
  const report = await audit.report(db, branchId, now, input)
  const scanKey = digest([report.period.from, report.period.to, search, selected && [...selected].sort(), execute, AUTOMATIC_POLICY])
  const eligible = report.alerts.filter(row => row.type === 'AUTOMATIC' && (row.action === 'REPLACE' || (execute && selected)) &&
    (!selected || selected.has(row.anchorId)) &&
    [row.patientName, row.row.scheduleName].some(value => value?.toLocaleLowerCase('pt-BR').includes(search)))
  const id = randomUUID(), preparationEnds = new Date(+now + 30 * minute)
  const batch = { id, expires: new Date(+preparationEnds + 15 * minute), targets: [], execute }
  const initialSkipped = []
  if (execute && selected) {
    const included = new Set(eligible.map(item => item.anchorId))
    const excluded = [...selected].filter(anchorId => !included.has(anchorId))
    const absentPatients = new Map(report.alerts.filter(item => item.type === 'ABSENCE').map(item => [item.patientId, item.patientName]))
    const anchors = new Map()
    for (let offset = 0; absentPatients.size && offset < excluded.length; offset += 1000) {
      const rows = await db('reception_audit_appointments').where({ branch_id: branchId })
        .whereIn('appointment_id', excluded.slice(offset, offset + 1000)).select('appointment_id', 'patient_id')
      for (const row of rows) anchors.set(row.appointment_id, row.patient_id)
    }
    for (const anchorId of excluded) {
      const patientId = anchors.get(anchorId)
      if (absentPatients.has(patientId)) {
        initialSkipped.push({ anchorId, patientName: absentPatients.get(patientId), detail: AUTOMATIC_ABSENCE_ISSUE,
          code: 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE' })
        continue
      }
      const alert = report.alerts.find(item => item.type === 'AUTOMATIC' && item.anchorId === anchorId)
      initialSkipped.push({ anchorId, patientName: alert?.patientName || 'Série selecionada',
        detail: alert?.automaticIssue || 'A série não consta mais entre as candidatas do recorte atualizado.' })
    }
  }
  const snapshot = { action: 'BULK_REPLACE', scanKey, execute, total: eligible.length + initialSkipped.length, review: [], skipped: initialSkipped }
  const running = execute ? 'PENDING' : 'PREPARING'
  const row = { id, branch_id: branchId, actor_id: actorId, snapshot: JSON.stringify(snapshot), expires_at: preparationEnds,
    execution_state: eligible.length ? running : 'EMPTY', ...(execute && eligible.length ? { started_at: now } : {}) }
  const existing = await db.transaction(async trx => {
    await trx('users').where({ id: actorId }).forUpdate().first('id')
    const pending = await scopeFor(trx, branchId, actorId).where({ execution_state: 'PENDING' })
      .where('started_at', '>=', pendingCutoff(now)).orderBy('started_at', 'desc').first()
    if (pending) return publicBatch(pending, now)
    const current = await scopeFor(trx, branchId, actorId).where('expires_at', '>', now)
      .whereRaw("JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.scanKey')) = ?", [scanKey])
      .whereIn('execution_state', input.force === true ? ['PREPARING'] : ['PREPARING', 'READY'])
      .orderBy('expires_at', 'desc').first()
    if (current) return publicBatch(current, now)
    await trx('reception_audit_proposals').insert(row)
    return null
  })
  if (existing) return existing
  if (!eligible.length) return publicBatch(row, now)
  run(async () => {
    const save = () => scopeFor(db, branchId, actorId).where({ id, execution_state: running })
    const outcomes = []
    const checkActive = async () => {
      if (!await save().first('id')) throw canceled()
    }
    const saveProgress = async () => {
      if (!await save().update({ snapshot: JSON.stringify(snapshot), ...(execute ? { started_at: new Date() } : {}) })) throw canceled()
    }
    for (const [index, candidate] of eligible.entries()) {
      const { id: appointmentId, date, startAt, scheduleName } = candidate.row
      const patientName = candidate.patientName
      const readingTime = new Date()
      const timing = { position: index + 1, startedAt: readingTime.toISOString(), phase: 'SERIES' }
      const onPhase = async (phase, progress = null) => {
        timing.phase = phase
        snapshot.checking = { ...timing, patientName, scheduleName, progress, updatedAt: new Date().toISOString() }
        await saveProgress()
      }
      try {
        if (readingTime >= preparationEnds) throw invalid('A conferência desta série ultrapassou o prazo da proposta.')
        await onPhase('SERIES')
        const item = await proposals.propose(db, stenci, branchId, actorId, {
          action: 'REPLACE', automatic: true, appointmentId: candidate.anchorId,
        }, readingTime, { ...batch, onPhase, checkActive })
        if (!execute) batch.targets.push(...item.targets)
        snapshot.review.push({
          proposalId: item.id, anchorId: candidate.anchorId, appointment: { id: appointmentId, date, startAt, scheduleName },
          patientName, scheduleName, rows: item.rows, preservesExpenses: item.preservesExpenses, remaining: item.remaining, timing,
        })
        if (execute) {
          await onPhase('APPLY')
          outcomes.push(await applyItem(db, stenci, branchId, actorId, id, item.id, new Date(), applicationEnabled))
        }
      } catch (error) {
        if (error.code === 'RECEPTION_BATCH_CANCELED') return
        const detail = errorDetail(error, 'Não foi possível confirmar esta etapa com os dados disponíveis. Confira a série na Auditoria.')
        snapshot.skipped.push({ anchorId: candidate.anchorId, patientName, scheduleName, detail, timing,
          code: error.code, rows: error.rows, fitIns: error.fitIns })
      }
      timing.finishedAt = new Date().toISOString()
      snapshot.checking = null
      if (!await save().update({ snapshot: JSON.stringify(snapshot), ...(execute ? {
        execution_result: JSON.stringify({ outcomes }), started_at: new Date(),
      } : {}) })) return
    }
    const status = !snapshot.review.length ? 'EMPTY' : !execute ? 'READY' :
      !snapshot.skipped.length && outcomes.every(result => result.status === 'SUCCEEDED') ? 'SUCCEEDED' : 'PARTIAL'
    await save().update({ execution_state: status, expires_at: new Date(Math.min(+batch.expires, Date.now() + 15 * minute)) })
  })
  return publicBatch(row, now)
}

async function applyItem(db, stenci, branchId, actorId, batchId, proposalId, approvedAt, applicationEnabled = () => true) {
  try {
    if (!applicationEnabled()) throw fail('A aplicação de correções está desabilitada.', 409, 'RECEPTION_APPLY_DISABLED')
    return await proposals.apply(db, stenci, branchId, actorId, proposalId, true, new Date(), { id: batchId, approvedAt })
  } catch (error) {
    return { status: 'FAILED', applied: 0, detail: errorDetail(error, 'Confira a situação desta série na Auditoria.') }
  }
}

async function approve(db, stenci, branchId, actorId, id, confirmed, now = new Date(), anchorIds = null) {
  if (confirmed !== true) throw invalid('Confirme as datas exibidas antes de aplicar o lote.')
  const row = await find(db, branchId, actorId, id)
  if (row.execution_state !== 'READY') return publicBatch(row, now)
  if (+new Date(row.expires_at) <= +now) return publicBatch(row, now)
  const snapshot = parseJson(row.snapshot)
  const review = anchorIds === null ? snapshot.review : snapshot.review.filter(item => Array.isArray(anchorIds) && anchorIds.includes(item.anchorId))
  if (!review.length || (anchorIds !== null && (!Array.isArray(anchorIds) || review.length !== anchorIds.length)))
    throw invalid('Selecione as séries da proposta que você conferiu.')
  if (anchorIds !== null) snapshot.selection = anchorIds
  const update = () => scopeFor(db, branchId, actorId).where({ id })
  const claimed = await update().where({ execution_state: 'READY' }).where('expires_at', '>', now)
    .update({ execution_state: 'PENDING', started_at: now, snapshot: JSON.stringify(snapshot) })
  if (!claimed) return get(db, branchId, actorId, id)
  run(async () => {
    const outcomes = []
    for (const item of review) {
      const result = await applyItem(db, stenci, branchId, actorId, id, item.proposalId, now)
      outcomes.push(result)
      await update().update({ execution_result: JSON.stringify({ outcomes }), started_at: new Date() })
    }
    const status = outcomes.every(result => result.status === 'SUCCEEDED') ? 'SUCCEEDED' : 'PARTIAL'
    await update().update({ execution_state: status })
  })
  return publicBatch({ ...row, snapshot, execution_state: 'PENDING', started_at: now }, now)
}

module.exports = { prepare, get, cancel, approve }
