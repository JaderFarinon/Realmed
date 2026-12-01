const { localToday } = require('./billingAgendaCollection')
const { fail } = require('./whatsappAutomation')

const activeStatuses = new Set(['finished', 'scheduled', 'confirmed'])
const weekdayKeys = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const weekdayLabels = { SUN: 'domingo', MON: 'segunda-feira', TUE: 'terça-feira', WED: 'quarta-feira', THU: 'quinta-feira', FRI: 'sexta-feira', SAT: 'sábado' }
const dateOnly = value => value instanceof Date && !Number.isNaN(value.getTime())
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(value)
  : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value
    : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : null
const timeOnly = value => value instanceof Date && !Number.isNaN(value.getTime())
  ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(value)
  : typeof value === 'string' ? value.match(/[T ]([0-2]\d:[0-5]\d)/)?.[1] || null : null
const weekday = date => weekdayKeys[new Date(`${date}T12:00:00-03:00`).getUTCDay()]
const nextDate = (after, allowed) => {
  const cursor = new Date(`${after}T12:00:00-03:00`)
  for (let offset = 1; offset <= 21; offset++) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const value = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(cursor)
    if (allowed.has(weekday(value))) return value
  }
  return null
}

function pattern(history, source, now = new Date()) {
  const sourceDate = dateOnly(source.service_date), sourceTime = timeOnly(source.start_at)
  const sourceRow = history.find(row => row.appointmentId === String(source.external_id))
  if (!sourceRow || sourceRow.patientId !== String(source.patient_external_id) || sourceRow.scheduleId !== String(source.schedule_id) || sourceRow.status !== 'rescheduled')
    throw fail('O agendamento original mudou no Stenci. Atualize a auditoria antes de corrigir.', 409, 'AUDIT_SOURCE_CHANGED')
  if (!sourceRow.professionalId) throw fail('O histórico não identificou o profissional do agendamento.', 409, 'AUDIT_PROFESSIONAL_MISSING')
  if (!sourceRow.planId) throw fail('O histórico não identificou o plano do paciente para conferir as vagas.', 409, 'AUDIT_PLAN_MISSING')

  const relevant = history.filter(row => row.patientId === sourceRow.patientId && row.scheduleId === sourceRow.scheduleId &&
    row.professionalId === sourceRow.professionalId && activeStatuses.has(row.status) && dateOnly(row.startDate) && timeOnly(row.startDate))
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))).slice(-24)
  const samples = relevant.length ? relevant : [{ ...sourceRow, startDate: sourceRow.startDate || `${sourceDate}T${sourceTime}` }]
  const dayCounts = new Map()
  for (const row of samples) {
    const date = dateOnly(row.startDate), time = timeOnly(row.startDate)
    if (!date || !time) continue
    const key = weekday(date), item = dayCounts.get(key) || { weekday: key, label: weekdayLabels[key], occurrences: 0, times: new Map(), latest: date }
    item.occurrences += 1; item.latest = item.latest > date ? item.latest : date
    const timeItem = item.times.get(time) || { time, occurrences: 0, latest: date }
    timeItem.occurrences += 1; timeItem.latest = timeItem.latest > date ? timeItem.latest : date
    item.times.set(time, timeItem); dayCounts.set(key, item)
  }
  if (!dayCounts.size && sourceDate && sourceTime) dayCounts.set(weekday(sourceDate), { weekday: weekday(sourceDate), label: weekdayLabels[weekday(sourceDate)], occurrences: 1, latest: sourceDate, times: new Map([[sourceTime, { time: sourceTime, occurrences: 1, latest: sourceDate }]]) })
  const ranked = [...dayCounts.values()].sort((a, b) => b.occurrences - a.occurrences || b.latest.localeCompare(a.latest))
  const maximum = ranked[0]?.occurrences || 1
  const selected = ranked.filter(item => item.occurrences >= Math.max(1, Math.ceil(maximum / 2))).slice(0, 4)
  const allowed = new Set(selected.map(item => item.weekday))
  const today = localToday(now), latest = relevant.map(row => dateOnly(row.startDate)).filter(Boolean).sort().at(-1)
  const baseDate = [today, sourceDate, latest].filter(Boolean).sort().at(-1)
  const suggestedDate = nextDate(baseDate, allowed)
  if (!suggestedDate) throw fail('Não foi possível calcular a próxima data habitual do paciente.', 409, 'AUDIT_PATTERN_MISSING')
  const suggestedDay = dayCounts.get(weekday(suggestedDate)) || selected[0]
  const preferred = [...suggestedDay.times.values()].sort((a, b) => b.occurrences - a.occurrences || b.latest.localeCompare(a.latest) || a.time.localeCompare(b.time))[0]
  return {
    sourceRow,
    scheduleId: sourceRow.scheduleId,
    scheduleName: sourceRow.scheduleName || source.schedule_name || null,
    professionalId: sourceRow.professionalId,
    professionalName: sourceRow.professionalName || null,
    patientId: sourceRow.patientId,
    planId: sourceRow.planId,
    suggestedDate,
    preferredTime: preferred?.time || sourceTime,
    usualDays: selected.sort((a, b) => weekdayKeys.indexOf(a.weekday) - weekdayKeys.indexOf(b.weekday)).map(item => ({ weekday: item.weekday, label: item.label, occurrences: item.occurrences })),
    historyCount: relevant.length,
  }
}

async function buildContext(connector, source, { now = new Date() } = {}) {
  if (!source?.external_id || source.status !== 'rescheduled' || !source.patient_external_id || !source.schedule_id)
    throw fail('Este alerta não possui uma remarcação válida para correção automática.', 409, 'AUDIT_CORRECTION_NOT_AVAILABLE')
  const history = await connector.history(String(source.patient_external_id))
  const recurring = pattern(history.items, source, now)
  const calendars = await connector.availability([recurring.suggestedDate], [recurring.scheduleId])
  const rows = calendars.find(item => item.date === recurring.suggestedDate && item.scheduleId === recurring.scheduleId)?.items || []
  const normalSlots = rows.filter(row => row.status === 'available' && !row.occupied && row.isSlot === false && row.startDate && row.endDate &&
    row.professionals.some(item => item.id === recurring.professionalId) && row.planIds.includes(recurring.planId))
    .map(row => ({ scheduleId: recurring.scheduleId, professionalId: recurring.professionalId, startDate: row.startDate, endDate: row.endDate, time: timeOnly(row.startDate) }))
    .filter(row => row.time)
    .sort((a, b) => (a.time === recurring.preferredTime ? -1 : b.time === recurring.preferredTime ? 1 : a.time.localeCompare(b.time)))
    .slice(0, 80)
  const fitPosition = !normalSlots.length && rows.find(row => row.occupied && row.id && row.startDate && timeOnly(row.startDate) === recurring.preferredTime &&
    (!row.professionalId || row.professionalId === recurring.professionalId))
  return {
    alertType: 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT',
    sourceAppointmentId: String(source.external_id),
    scheduleId: recurring.scheduleId,
    scheduleName: recurring.scheduleName,
    professionalId: recurring.professionalId,
    professionalName: recurring.professionalName,
    suggestedDate: recurring.suggestedDate,
    preferredTime: recurring.preferredTime,
    usualDays: recurring.usualDays,
    historyCount: recurring.historyCount,
    normalSlots,
    fitIn: fitPosition ? { scheduleId: recurring.scheduleId, professionalId: recurring.professionalId, startDate: fitPosition.startDate, endDate: fitPosition.startDate, time: recurring.preferredTime } : null,
    checkedAt: new Date(now).toISOString(),
  }
}

function validateSelection(context, input = {}) {
  const mode = String(input.mode || '').toUpperCase()
  const same = item => item && ['scheduleId', 'professionalId', 'startDate', 'endDate'].every(key => String(item[key] || '') === String(input[key] || ''))
  if (mode === 'NORMAL') {
    const target = context.normalSlots.find(same)
    if (target) return { mode, target }
  }
  if (mode === 'FIT_IN' && same(context.fitIn)) return { mode, target: context.fitIn }
  throw fail('A opção selecionada não está mais disponível. Atualize a sugestão.', 409, 'AUDIT_SUGGESTION_CHANGED')
}

module.exports = { pattern, buildContext, validateSelection }
