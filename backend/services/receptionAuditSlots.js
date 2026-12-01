const { localToday } = require('./billingAgendaCollection')
const { timestamp } = require('../../integrations/stenci/receptionAgendaRead')
const { fail } = require('./whatsappAutomation')

const clock = date => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
const minute = value => {
  const [h, m] = clock(new Date(timestamp(value))).split(':').map(Number)
  return h * 60 + m
}
const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay()

function recurrence(rows, now, { allowReference = false, after = +now } = {}) {
  const byWeekday = new Map()
  for (const row of rows) {
    const day = weekday(row.date)
    const hours = byWeekday.get(day) || new Map()
    hours.set(row.date, minute(row.startAt))
    byWeekday.set(day, hours)
  }
  const pattern = new Map()
  for (const [day, occurrences] of byWeekday) {
    const minutes = [...occurrences.values()].sort((a, b) => a - b)
    // Ignore an isolated use of that weekday and unrelated shifts.
    const best = minutes.map(center => minutes.filter(item => Math.abs(item - center) <= 10)).sort((a, b) => b.length - a.length)[0]
    if (best?.length >= 2 && best.length > minutes.length / 2) pattern.set(day, best[Math.floor(best.length / 2)])
  }
  if (!pattern.size && allowReference) {
    const reference = rows.filter(row => ['scheduled', 'confirmed'].includes(row.status) && timestamp(row.startAt) > +now)
      .sort((a, b) => timestamp(b.startAt) - timestamp(a.startAt))[0]
    if (reference) pattern.set(weekday(reference.date), minute(reference.startAt))
  }
  if (!pattern.size) throw fail('A série não tem dias e horários recorrentes suficientes para propor reposições.', 409, 'RECEPTION_PATTERN_UNKNOWN')
  const tail = rows.reduce((latest, row) => Math.max(latest, timestamp(row.endAt || row.startAt)), Math.max(+now, after))
  const start = localToday(new Date(tail))
  const options = []
  const scheduledDates = new Set(rows.map(row => row.date))
  for (let index = 0; index <= 90 && options.length < 30; index++) {
    const date = new Date(Date.parse(start) + index * 86400000).toISOString().slice(0, 10)
    if (!scheduledDates.has(date) && pattern.has(weekday(date))) options.push({ date, minute: pattern.get(weekday(date)), tail })
  }
  return options
}

function pickSlot(calendar, rows, candidate, overlaps, excluded = () => false) {
  const source = rows[0]
  const duration = timestamp(source.endAt) - timestamp(source.startAt)
  if (!(duration > 0 && duration <= 120 * 60000)) return null
  const selected = calendar.filter(slot => {
    const opens = timestamp(slot.startDate), closes = timestamp(slot.endDate)
    const placeId = typeof slot.placeId === 'string' ? slot.placeId : slot.placeId?.id
    if (slot.status !== 'available' || slot.id || slot.patient || slot.isSlot !== false ||
        !Number.isFinite(opens) || closes - opens !== duration || opens < candidate.tail ||
        Math.abs(minute(slot.startDate) - candidate.minute) > 10 || excluded({ ...slot, scheduleId: source.scheduleId, professionalId: source.professionalId })) return false
    return slot.available?.insurancePlans?.includes(source.planId) &&
      slot.available?.professionals?.some(prof => prof.id === source.professionalId && prof.specialties?.includes(source.specialty)) &&
      (!source.placeId || !placeId || source.placeId === placeId) &&
      !calendar.some(other => other !== slot && overlaps(other, opens, closes))
  }).sort((a, b) => Math.abs(minute(a.startDate) - candidate.minute) - Math.abs(minute(b.startDate) - candidate.minute) || timestamp(a.startDate) - timestamp(b.startDate))[0]
  return selected ? {
    date: candidate.date, scheduleId: source.scheduleId, professionalId: source.professionalId,
    startDate: selected.startDate, endDate: selected.endDate,
    scheduleName: source.scheduleName, professionalName: source.professionalName,
  } : null
}

function fitInOption(calendar, source, candidate, excluded) {
  const duration = timestamp(source.endAt) - timestamp(source.startAt)
  if (!(duration > 0 && duration <= 120 * 60000)) return null
  const position = calendar.find(row => row.id && row.patient && row.isSlot === false &&
    ['scheduled', 'confirmed'].includes(row.status) && row.professional?.id === source.professionalId &&
    (!source.placeId || (row.placeId?.id || row.placeId) === source.placeId) &&
    timestamp(row.startDate) >= candidate.tail && minute(row.startDate) === candidate.minute)
  if (!position) return null
  const target = { date: candidate.date, startDate: position.startDate,
    endDate: new Date(timestamp(position.startDate) + duration).toISOString(),
    scheduleId: source.scheduleId, scheduleName: source.scheduleName, professionalId: source.professionalId }
  return excluded(target) ? null : target
}

module.exports = { recurrence, pickSlot, fitInOption }
