const { fail, parseJson, audit } = require('./whatsappAutomation')
const { externalId, timestamp } = require('../../integrations/stenci/receptionAgendaRead')

// Realmed runs one API process. A pending writer from this process could still send its POST.
const processStartedAt = Math.floor((Date.now() - process.uptime() * 1000) / 1000) * 1000
const replacementParent = key => /^(reception:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}):replace:\d+$/i.exec(key || '')?.[1]
const unresolved = row => ['PENDING', 'AMBIGUOUS'].includes(row.status)
const unable = message => fail(message, 409, 'RECEPTION_REPLACEMENT_RECOVERY_UNVERIFIED')
const timeMatches = (left, right) => timestamp(left) === timestamp(right)

function verifyIdle(row, now) {
  const updated = +new Date(row.updated_at)
  if (row.status === 'PENDING' && updated >= processStartedAt)
    throw unable('A tentativa anterior ainda está em execução. Consulte o resultado da correção em andamento.')
  if (!Number.isFinite(updated) || +now - updated < 120000)
    throw unable('O Stenci ainda pode estar concluindo a gravação anterior. Tente novamente após dois minutos.')
}

async function inspect(operations, stenci, plan, children, series, now) {
  const expectedIds = new Set(plan.expected.map(row => row.id))
  const settlements = []
  const pending = children.filter(unresolved)
  if (pending.length > 1 || pending.some(row => row.kind !== 'SERIES_REPLACEMENT'))
    throw unable('O Stenci não confirmou o resultado das alterações anteriores de status e reposição.')
  const priorReceipts = children.filter(row => row.kind === 'SERIES_REPLACEMENT' && row.status === 'SUCCEEDED')
  for (const receipt of priorReceipts) {
    const result = parseJson(receipt.result_snapshot)
    if (!externalId(result?.appointmentId) || expectedIds.has(result.appointmentId))
      throw unable('A tentativa anterior está sem o identificador de um horário já confirmado.')
    expectedIds.add(result.appointmentId)
  }
  const byId = new Map(series.map(row => [row.id, row]))
  if (plan.expected.some(row => {
    const live = byId.get(row.id)
    return !live || !timeMatches(row.startAt, live.startAt) || !timeMatches(row.endAt, live.endAt) ||
      row.scheduleId !== live.scheduleId || row.professionalId !== live.professionalId || row.planId !== live.planId
  }) || [...expectedIds].some(id => !byId.has(id)))
    throw unable('A composição da série no Stenci mudou desde a tentativa anterior.')

  const extra = series.filter(row => !expectedIds.has(row.id))
  const prior = pending[0]
  if (prior) {
    verifyIdle(prior, now)
    const index = Number(prior.operation_key.slice(prior.operation_key.lastIndexOf(':') + 1))
    const step = plan.steps[index], request = parseJson(prior.request_snapshot)
    const target = step?.target
    if (!target || request?.proposalId !== operations.operation_key || request.source?.appointmentId !== step.source.id ||
        prior.source_appointment_id !== step.source.id ||
        !timeMatches(request.target?.startDate, target.startDate) || !timeMatches(request.target?.endDate, target.endDate) ||
        request.target?.scheduleId !== target.scheduleId || request.target?.professionalId !== target.professionalId ||
        !byId.has(step.source.id)) throw unable('O horário ou a origem da tentativa anterior não foi identificado no Stenci.')
    const atTarget = await stenci.receptionReplacementTarget(target, plan.anchor.patientId)
    if (!atTarget.length && !extra.length) {
      settlements.push({ row: prior, status: 'FAILED', error: 'RECEPTION_NOT_CREATED_IN_STENCI' })
    } else {
      const scheduled = extra[0]
      if (extra.length !== 1 || atTarget.length !== 1 || atTarget[0].id !== scheduled.id ||
          !timeMatches(scheduled.startAt, target.startDate) || !timeMatches(scheduled.endAt, target.endDate) ||
          scheduled.current !== series.length || scheduled.professionalId !== target.professionalId ||
          scheduled.planId !== step.source.planId || scheduled.specialty !== step.source.specialty ||
          scheduled.bundleId !== plan.anchor.bundleId || scheduled.scheduleId !== target.scheduleId ||
          (plan.expenseTerms ? (!scheduled.expenseCopyable || scheduled.expenseTerms !== plan.expenseTerms) : scheduled.hasExpenses !== false))
        throw unable('O horário encontrado no Stenci diverge da reposição anterior ou dos procedimentos da série.')
      settlements.push({ row: prior, status: 'SUCCEEDED', result: { appointmentId: scheduled.id,
        startDate: scheduled.startAt, endDate: scheduled.endAt, status: scheduled.status, total: scheduled.total,
        bundleId: scheduled.bundleId, bundle: { current: scheduled.current, total: scheduled.total }, reconciled: true } })
    }
  } else if (extra.length) throw unable('O Stenci retornou horários adicionais sem vínculo com a tentativa anterior.')

  const recovered = settlements.filter(entry => entry.status === 'SUCCEEDED').length
  if (unresolved(operations)) {
    const applied = priorReceipts.length + recovered
    const markedMissed = children.filter(row => row.kind === 'RECEPTION_APPOINTMENT_STATUS' && row.status === 'SUCCEEDED').length
    settlements.push({ row: operations, status: 'SUCCEEDED', result: { status: applied === plan.steps.length ? 'SUCCEEDED' : 'PARTIAL',
      applied, intended: plan.steps.length, markedMissed } })
  }
  return settlements
}

async function reconcile(db, stenci, branchId, actorId, anchor, series, previous, now, { readOnly = false } = {}) {
  const parents = new Set(previous.filter(unresolved).map(row => replacementParent(row.operation_key)).filter(Boolean))
  const operations = trx => trx('whatsapp_stenci_operations').where({ branch_id: branchId })
  const patientLock = await db('whatsapp_stenci_slot_locks').where({ target_key: `${branchId}:reception-patient:${anchor.patientId}` }).first('operation_key')
  if (/^reception:[a-f0-9-]{36}$/i.test(patientLock?.operation_key || '')) parents.add(patientLock.operation_key)
  const resolved = new Map()
  for (const key of parents) {
    const parent = await operations(db).where({ operation_key: key, kind: 'RECEPTION_REPLACE' }).first()
    const saved = await db('reception_audit_proposals').where({ branch_id: branchId, id: key.slice('reception:'.length) }).first('snapshot')
    const plan = parseJson(saved?.snapshot)
    const hasPendingChild = previous.some(row => unresolved(row) && replacementParent(row.operation_key) === key)
    if (!parent || !plan?.automatic || plan.anchor?.patientId !== anchor.patientId || plan.anchor?.bundleId !== anchor.bundleId ||
        !Array.isArray(plan.expected) || !Array.isArray(plan.steps)) {
      if (hasPendingChild) throw unable('O Realmed não encontrou os dados originais necessários para validar a tentativa anterior no Stenci.')
      continue
    }
    if (unresolved(parent)) verifyIdle(parent, now)
    const query = trx => operations(trx).where('operation_key', 'like', `${key}:%`).orderBy('id')
    const children = await query(db)
    if (!unresolved(parent) && !children.some(unresolved)) continue
    const settlements = await inspect(parent, stenci, plan, children, series, now)
    if (!readOnly) await db.transaction(async trx => {
      const currentParent = await operations(trx).where({ id: parent.id }).forUpdate().first()
      const current = [currentParent, ...await query(trx).forUpdate()]
      if (current.length !== children.length + 1 || current.some((row, index) => {
        const prior = index ? children[index - 1] : parent
        return !row || row.id !== prior.id || row.status !== prior.status || +new Date(row.updated_at) !== +new Date(prior.updated_at)
      })) throw unable('A situação da tentativa anterior mudou durante a consulta. Clique em Corrigir para atualizar o saldo.')
      for (const { row, status, result, error } of settlements) {
        await operations(trx).where({ id: row.id }).update({ status, error_code: error || null,
          result_snapshot: result ? JSON.stringify(result) : null, result_appointment_id: result?.appointmentId || null, updated_at: trx.fn.now() })
        await trx('whatsapp_stenci_slot_locks').where({ operation_key: row.operation_key })
          .whereRaw('LEFT(target_key, ?) = ?', [branchId.length + 1, `${branchId}:`]).delete()
        await audit(trx, 'RECEPTION_REPLACEMENT_RECONCILED', 'stenci_operation', row.id,
          { actorId, externalEventId: row.operation_key, metadata: { kind: row.kind, status, error: error || null } })
      }
    })
    for (const entry of settlements) resolved.set(entry.row.operation_key, entry)
  }
  return resolved
}

module.exports = { processStartedAt, replacementParent, reconcile }
