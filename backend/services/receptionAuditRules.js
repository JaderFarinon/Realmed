const { timestamp } = require('../../integrations/stenci/receptionAgendaRead')
const { localToday } = require('./billingAgendaCollection')
const { replacementParent } = require('./receptionAuditRecovery')

const booked = new Set(['scheduled', 'confirmed'])
const active = new Set([...booked, 'waiting', 'in_attendance', 'in_service', 'started'])
const replaceable = new Set(['missed', 'patient_canceled', 'rescheduled'])
const inactive = new Set([...replaceable, 'professional_canceled', 'canceled'])
const AUTOMATIC_POLICY = 'STENCI_SERIES_V2'
const AUTOMATIC_ABSENCE_ISSUE = 'O paciente tem faltas consecutivas. Confira o caso na aba Faltas consecutivas.'
const ordered = (a, b) => timestamp(a.startAt) - timestamp(b.startAt) || a.id.localeCompare(b.id)
const past = (row, now) => timestamp(row.endAt || row.startAt) <= +now
const canCorrectPastStatus = (row, now) => booked.has(row.status) && past(row, now)
const inFuture = (row, now) => timestamp(row.startAt) > +now
const sameScope = (a, b) => a.status === b.status && a.id === b.id && a.startAt === b.startAt && a.scheduleId === b.scheduleId && a.patientId === b.patientId
const provisionalMiss = (row, today) => row.date < today && booked.has(row.status) && !row.arrived

function absenceEpisode(rows, now, minimum) {
  let misses = []
  const today = localToday(now)
  for (const row of [...rows].sort(ordered)) {
    if (inFuture(row, now) || inactive.has(row.status) && row.status !== 'missed') continue
    // The next appointment may have started without its workday status being finalized yet.
    if (!past(row, now) && booked.has(row.status)) continue
    if (row.status === 'missed' || provisionalMiss(row, today)) misses.push(row)
    else misses = []
  }
  return misses.length >= minimum ? misses : []
}

function absenceContact(misses, cases, hours, now) {
  const episodeIds = new Set(misses.map(x => x.id))
  // A recorded contact belongs to the current streak only when its snapshot
  // contains the qualifying occurrences from this same chain.
  const matching = cases.filter(row => row.ids.length && row.ids.every(id => episodeIds.has(id)))
  const decision = matching.filter(row => !['PENDING', 'NO_RESPONSE'].includes(row.choice) && row.respondedAt)
    .sort((a, b) => +new Date(b.respondedAt) - +new Date(a.respondedAt))[0] || matching[0]
  const sent = matching.filter(row => row.sentAt != null && +new Date(row.sentAt) <= +now)
    .sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt))
  const sentAt = sent[0] ? new Date(sent[0].sentAt).toISOString() : null
  const lastSent = matching.map(x => x.lastSentAt || x.sentAt).filter(x => x && +new Date(x) <= +now).sort((a, b) => +new Date(b) - +new Date(a))[0]
  const choice = decision?.choice || (sentAt ? 'PENDING' : null)
  const eligibleAt = sentAt ? new Date(+new Date(sentAt) + hours * 3600000).toISOString() : null
  return {
      caseId:decision?.caseId||null,caseToken:decision?.caseToken||null,
      deliveredAt:matching.map(x=>x.deliveredAt).filter(Boolean).sort().at(-1)||null,
      readAt:matching.map(x=>x.readAt).filter(Boolean).sort().at(-1)||null,
      responseText:decision?.responseText||null,
      timeline:matching.flatMap(x=>x.timeline||[]).sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)).slice(-50),
      notification:matching.map(x=>x.notification).filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]||null,
    sentAt, lastSentAt: lastSent ? new Date(lastSent).toISOString() : null, respondedAt: decision?.respondedAt || null, choice, eligibleAt,
    canCancel: choice === 'STOP_TREATMENT' || Boolean(eligibleAt && +new Date(eligibleAt) <= +now && ['PENDING', 'NO_RESPONSE'].includes(choice)),
  }
}

function completeSeries(rows) {
  if (!rows.length || !rows[0].bundleId || rows.length !== rows[0].total) return false
  const sorted = [...rows].sort((a, b) => a.current - b.current)
  return sorted[0].id === sorted[0].bundleId &&
    sorted.every((row, index) => row.bundleId === sorted[0].bundleId && row.patientId === sorted[0].patientId && row.current === index + 1 && row.total === sorted.length)
}

function canCancelAbsenceInReception(contact) {
  return contact.choice !== 'CONTINUE_TREATMENT'
}

function canRefillBalance(absence, confirmed = false) {
  if (absence.contact.choice === 'STOP_TREATMENT') return false
  return !absence.misses.length || absence.contact.choice === 'CONTINUE_TREATMENT' || confirmed
}

function seriesBalance(rows, guide, now, mappedModality = null) {
  const today = localToday(now)
  const target = guide?.authorizedSessions > 0 ? guide.authorizedSessions : 10
  const finished = rows.filter(row => row.status === 'finished').length
  const reserved = rows.filter(row => active.has(row.status) && !past(row, now)).length
  const inferredMisses = rows.filter(row => provisionalMiss(row, today))
  const stale = rows.filter(row => active.has(row.status) && past(row, now) && !provisionalMiss(row, today))
  const lost = rows.filter(row => inactive.has(row.status) || provisionalMiss(row, today))
  const unknown = rows.filter(row => !inactive.has(row.status) && !active.has(row.status) && row.status !== 'finished')
  const deficit = Math.max(0, target - finished - reserved)
  const excess = Math.max(0, finished + reserved - target)
  const problems = []
  if (!completeSeries(rows)) problems.push('Série incompleta no Stenci.')
  if (rows.some(row => row.evaluation || (!row.physio && mappedModality !== 'PHYSIOTHERAPY'))) problems.push('A série mistura sessões com outro tipo de atendimento.')
  if (stale.length) problems.push('Defina a situação dos horários vencidos antes de recalcular o saldo. Atendimentos em andamento devem ser conferidos no Stenci.')
  if (unknown.length) problems.push('A série tem situações que precisam de conferência.')
  if (guide && guide.authorizationStatus === 'DENIED') problems.push('A guia vinculada foi negada.')
  return { target, finished, reserved, stale, lost, inferredMisses: inferredMisses.length, deficit, excess, problems }
}

function replacementSources(rows, alreadyClaimed, count, now = new Date()) {
  // The Stenci total counts rows, so the deficit already accounts for manual
  // additions. Prefer the most recent unclaimed occurrences as origins.
  const today = localToday(now)
  return rows.filter(row => (replaceable.has(row.status) || provisionalMiss(row, today)) && !alreadyClaimed.has(row.id))
    .sort((a, b) => ordered(b, a)).slice(0, count)
}

function replicationRoot(rows) {
  const root = rows.find(row => row.id === row.bundleId)
  const places = new Set(rows.map(row => row.placeId).filter(Boolean))
  if (!root?.planId || !root.professionalId || !root.specialty || rows.some(row =>
      row.scheduleId !== root.scheduleId || row.professionalId !== root.professionalId || row.planId !== root.planId ||
      row.specialty !== root.specialty) || places.size > 1) return null
  return { ...root, placeId: places.values().next().value || null }
}

async function replacementOperations(db, branchId, ids) {
  const rows = []
  for (let offset = 0; offset < ids.length; offset += 1000) {
    rows.push(...await db('whatsapp_stenci_operations').where({ branch_id: branchId })
      .whereIn('source_appointment_id', ids.slice(offset, offset + 1000))
      .whereIn('kind', ['SERIES_REPLACEMENT', 'RESUMPTION_COPY', 'RECEPTION_SERIES_APPEND'])
      .whereIn('status', ['SUCCEEDED', 'PENDING', 'AMBIGUOUS']).select('status', 'source_appointment_id', 'kind', 'operation_key'))
  }
  return rows
}
const claimedReplacements = operations => new Set(operations.filter(row => row.kind !== 'RECEPTION_SERIES_APPEND').map(row => row.source_appointment_id))

function previousEvaluation(history, root) {
  return history.filter(row => row.patientId === root.patientId && row.evaluation && row.status === 'finished' &&
    timestamp(row.endAt || row.startAt) <= timestamp(root.startAt)).sort((a, b) => ordered(b, a))[0] || null
}

function replacementPattern(series, balance, history, now) {
  if (!completeSeries(series) || series.length < balance.target || !balance.deficit || !balance.reserved ||
      !series.some(row => inFuture(row, now) && booked.has(row.status)) ||
      series.some(row => !row.physio || row.evaluation || (inFuture(row, now) && !booked.has(row.status)))) return null
  const today = localToday(now)
  const misses = series.filter(row => past(row, now) && !row.arrived &&
    (row.status === 'missed' || row.status === 'rescheduled' || provisionalMiss(row, today)))
  if (!misses.length) return null
  const root = series.find(row => row.id === row.bundleId)
  const evaluation = previousEvaluation(history, root)
  return evaluation ? { root, evaluation, misses } : null
}

function automaticReplacement(series, balance, history, cases, absence, now, operations) {
  const pattern = replacementPattern(series, balance, history, now)
  if (!pattern) return null
  const blocked = issue => ({ ...pattern, issue })
  if (balance.problems.length) return blocked(balance.problems[0])
  if (series.some(row => !past(row, now) && !inFuture(row, now))) return blocked('Há um atendimento em andamento nesta série.')
  if (!replicationRoot(series)) return blocked('Confira a agenda, o profissional e o plano da série.')
  if (balance.deficit > 12) return blocked('O saldo excede 12 reposições. Confira a série antes de corrigir.')
  const previous = operations.filter(row => row.status !== 'SUCCEEDED')
  if (previous.length) {
    const recheck = previous.every(row => row.kind === 'SERIES_REPLACEMENT' && replacementParent(row.operation_key))
    return recheck ? { ...pattern, recheck, issue: 'O Realmed vai verificar a tentativa anterior no Stenci ao corrigir.' }
      : blocked('Outra operação de agendamento desta série ainda está em aberto no Stenci.')
  }
  const sources = replacementSources(pattern.misses, claimedReplacements(operations), balance.deficit, now)
  if (sources.length !== balance.deficit) return blocked('As faltas e remarcações ainda sem reposição não cobrem todo o saldo. Confira a série.')
  const { root, evaluation } = pattern
  const ids = new Set(series.map(row => row.id))
  if (!evaluation.planId || evaluation.planId !== root.planId || history.some(row => !ids.has(row.id) && row.physio &&
    ['finished', 'missed'].includes(row.status) && ordered(row, evaluation) > 0 && ordered(row, root) < 0))
    return blocked('Confira se a avaliação pertence a esta série.')
  const response = cases.filter(row => row.respondedAt && row.ids.some(id => ids.has(id)) &&
    ['STOP_TREATMENT', 'CONTINUE_TREATMENT'].includes(row.choice))
    .sort((a, b) => +new Date(b.respondedAt) - +new Date(a.respondedAt))[0]
  if (response?.choice === 'STOP_TREATMENT' || absence.contact.choice === 'STOP_TREATMENT')
    return blocked('O paciente informou que quer interromper o tratamento.')
  if (!canRefillBalance(absence)) return blocked('Confirme a continuidade após as faltas consecutivas.')
  return { ...pattern, sources, issue: null }
}

function automaticPlan(series, evaluation, balance, misses, now, history) {
  const after = history.filter(row => active.has(row.status) && !past(row, now))
    .reduce((latest, row) => Math.max(latest, timestamp(row.endAt || row.startAt)), +now)
  let projected = []
  try {
    projected = require('./receptionAuditSlots').recurrence(series, now, { after }).flatMap(({ date, minute, tail }) => {
      const startAt = `${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
      return timestamp(startAt) >= tail ? [startAt] : []
    }).slice(0, balance.deficit)
  } catch (error) {
    if (error.code !== 'RECEPTION_PATTERN_UNKNOWN') throw error
  }
  return {
    evaluationAt: evaluation.startAt,
    unfinishedDays: new Set(misses.map(row => row.date)).size,
    markMissed: series.filter(row => provisionalMiss(row, localToday(now))).map(row => row.startAt),
    replacements: balance.deficit,
    projected,
  }
}

module.exports = { AUTOMATIC_POLICY, AUTOMATIC_ABSENCE_ISSUE, active, booked, replaceable, inactive, ordered, past, canCorrectPastStatus, inFuture, sameScope, provisionalMiss, absenceEpisode, absenceContact, canCancelAbsenceInReception, canRefillBalance, completeSeries, seriesBalance, replacementSources, replicationRoot, previousEvaluation, automaticReplacement, automaticPlan, replacementOperations, claimedReplacements }
