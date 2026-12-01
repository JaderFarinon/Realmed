const { localToday } = require('../../backend/services/billingAgendaCollection')

const externalId = value => typeof value === 'string' && /^[a-f0-9]{24,32}$/i.test(value)
const timestamp = value => {
  if (typeof value !== 'string') return NaN
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : value.replace(' ', 'T') + (value.length === 16 ? ':00-03:00' : '-03:00'))
}
const label = value => typeof value === 'string' ? value.trim().slice(0, 180) : null
const invalid = () => Object.assign(new Error('A agenda Stenci não foi retornada integralmente.'), { status: 502, code: 'RECEPTION_STENCI_READ_INCOMPLETE' })

function projectAppointment(row, schedule) {
  const id = row?.id, patientId = row?.patient?.id
  const scheduleId = row?.scheduleId || row?.schedule?.id || schedule?.id
  const start = timestamp(row?.startDate)
  if (!externalId(id) || !externalId(patientId) || !externalId(scheduleId) || !Number.isFinite(start) || !row.status) throw invalid()
  const expenses = Array.isArray(row.expenses) ? row.expenses : []
  const services = expenses.map(item => ({
    code: String(item?.expense?.code || '').replace(/\D/g, ''),
    type: label(item?.expense?.type),
    name: label(item?.expense?.name),
  }))
  const scheduleName = label(row.schedule?.name || schedule?.name)
  const normalizedSchedule = scheduleName?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^#\s*/, '').toLowerCase()
  const evaluation = normalizedSchedule === 'avaliacao' || (services.some(x => x.type === 'consultation' || x.code === '50000144') && !services.some(x => x.type === 'session'))
  const physio = !evaluation && (/CREFITO/i.test(row.professional?.council?.name || row.professional?.council?.label || '') ||
    String(row.professional?.specialty || '') === '223605' || services.some(x => x.type !== 'consultation' && /fisioterap/i.test(x.name || '')))
  return {
    id, patientId, scheduleId, date: localToday(new Date(start)), status: row.status, startAt: row.startDate, endAt: row.endDate || null,
    patientName: label(row.patient.name), scheduleName, professionalName: label(row.professional?.name),
    professionalId: row.professional?.id || null, insuranceName: label(row.insurance?.name),
    insuranceId: externalId(row.insurance?.id) ? row.insurance.id : null,
    procedureCodes: Array.isArray(row.expenses) ? expenses.map(item => label(item?.expense?.code) || null) : null,
    procedureItems: Array.isArray(row.expenses) ? expenses.map(item => ({
      code: label(item?.expense?.code) || null,
      quantity: Number.isSafeInteger(item?.quantity) && item.quantity > 0 ? item.quantity : null,
    })) : null,
    specialty: row.professional?.specialty || null, placeId: typeof row.placeId === 'string' ? row.placeId : row.placeId?.id || schedule?.place?.id || null,
    planId: row.insurance?.planId || row.insurance?.plan?.id || null,
    bundleId: externalId(row.bundleId) ? row.bundleId : null,
    current: Number.isSafeInteger(row.bundle?.current) ? row.bundle.current : null,
    total: Number.isSafeInteger(row.bundle?.total) ? row.bundle.total : null,
    evaluation, physio, hasExpenses: !Array.isArray(row.expenses) || expenses.length > 0,
    arrived: Boolean(row.arrivedAt), createdAt: row.createdAt || null,
  }
}

function projectDay(value, date) {
  if (!Array.isArray(value?.items) || !Array.isArray(value.schedules) || value.hasMore ||
      (value.total != null && Number(value.total) !== value.items.length)) throw invalid()
  const schedules = new Map(value.schedules.map(row => [row.id, row]))
  const rows = new Map()
  for (const item of value.items) {
    if (!item?.patient?.id) continue
    const row = projectAppointment(item, schedules.get(item.scheduleId || item.schedule?.id))
    if (row.date !== date) throw invalid()
    const previous = rows.get(row.id)
    if (previous && (previous.patientId !== row.patientId || previous.status !== row.status || previous.startAt !== row.startAt || previous.bundleId !== row.bundleId)) throw invalid()
    if (!previous) rows.set(row.id, row)
  }
  return [...rows.values()]
}

async function readDay(client, date) {
  client.assertAuthenticated()
  const data = await client.request('/v1/calendar/attendances', { base: 'apiX', query: { date } })
  return { date, items: projectDay(data, date) }
}

async function readHistory(client, patientId) {
  if (!externalId(patientId)) throw invalid()
  client.assertAuthenticated()
  const data = await client.request('/v1/appointments', { base: 'api', query: { patientId, startDateTime: '2020-01-01', limit: 0, offset: 0 } })
  if (!Array.isArray(data?.items) || data.hasMore || data.items.length > 5000 ||
      (data.total != null && Number(data.total) !== data.items.length)) throw invalid()
  const rows = data.items.map(row => projectAppointment(row))
  if (rows.some(row => row.patientId !== patientId) || new Set(rows.map(row => row.id)).size !== rows.length) throw invalid()
  return rows
}

module.exports = { externalId, timestamp, projectAppointment, projectDay, readDay, readHistory }
