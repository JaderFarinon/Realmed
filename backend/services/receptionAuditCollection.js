const { createHash } = require('node:crypto')
const { getStenciConfig } = require('../../integrations/stenci/config')
const { localToday, dateText, daysBetween } = require('./billingAgendaCollection')
const { serviceBatch } = require('./billingCollectorWorker')
const credentials = require('./billingCollectorCredentials')

const hour = 3600000
const shift = (date, days) => new Date(Date.parse(date + 'T12:00:00Z') + days * 24 * hour).toISOString().slice(0, 10)
function period(now = new Date()) {
  const today = localToday(now)
  const configured = Number(process.env.STENCI_RECEPTION_AUDIT_FUTURE_DAYS)
  const horizon = Number.isSafeInteger(configured) && configured >= 7 && configured <= 365 ? configured : 90
  return { today, from: shift(today, -120), through: shift(today, horizon - 1) }
}
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString().slice(0, 10) === value

function reportPeriod(input = {}, now = new Date()) {
  const window = period(now)
  const { date_from: from, date_to: to } = input
  const defaults = { from: window.today, to: window.through }
  if (from === undefined && to === undefined) return { ...defaults, defaults, earliest: '2020-01-01', custom: false }
  if (!validDate(from) || !validDate(to) || from < '2020-01-01' || from > to || to > window.through ||
      Date.parse(to) - Date.parse(from) >= 366 * 86400000)
    throw Object.assign(new Error('Informe um período válido de até 366 dias, dentro da janela da agenda.'), { status: 422, code: 'RECEPTION_PERIOD_INVALID' })
  return { from, to, defaults, earliest: '2020-01-01', custom: true }
}

function daysToBackfill(window, dates) {
  return dates.custom && dates.from < window.from
    ? daysBetween(dates.from, dates.to < window.from ? dates.to : shift(window.from, -1))
    : []
}

const freshness = (date, today) => date === today ? 30 * 60000 : 26 * hour
const fresh = (row, date, today, now) => row?.collected_at && !row.error_code && +now - +new Date(row.collected_at) < freshness(date, today)
const coveredForHistory = (row, date, today, now) => date < today ? Boolean(row?.collected_at) : Boolean(fresh(row, date, today, now))

function nextDates(days, { today, from, through }, now, limit) {
  const rows = new Map(days.map(row => [dateText(row.service_date), row]))
  const dates = daysBetween(from, through).filter(date => {
    const row = rows.get(date)
    return !fresh(row, date, today, now) && (!row?.retry_at || +new Date(row.retry_at) <= +now)
  })
  const distance = date => Math.abs(Date.parse(date) - Date.parse(today))
  return dates.sort((a, b) => distance(a) - distance(b) || b.localeCompare(a)).slice(0, limit)
}

async function saveDay(db, branchId, result, startedAt, now) {
  const scope = { branch_id: branchId, service_date: result.date }
  if (!result.items) {
    await db('reception_audit_days').where(scope).update({
      retry_at: new Date(+now + 15 * 60000),
      error_code: /^[A-Z0-9_]{1,80}$/.test(result.errorCode || '') ? result.errorCode : 'RECEPTION_STENCI_READ_INCOMPLETE',
    })
    return
  }
  await db.transaction(async trx => {
    const day = await trx('reception_audit_days').where(scope).forUpdate().first()
    if (day?.collected_at && +new Date(day.collected_at) >= +startedAt) return
    await trx('reception_audit_appointments').where(scope).delete()
    for (let offset = 0; offset < result.items.length; offset += 150) {
      const data = result.items.slice(offset, offset + 150).map(row => ({
        ...scope, appointment_id: row.id, patient_id: row.patientId, status: row.status, snapshot: JSON.stringify(row),
      }))
      await trx('reception_audit_appointments').insert(data)
        .onConflict(['branch_id', 'appointment_id']).merge()
    }
    await trx('reception_audit_days').where(scope).update({ collected_at: now, retry_at: null, error_code: null })
  })
}

let running = false
async function tick(db, { now = new Date(), config = getStenciConfig(), read = serviceBatch(), configured = credentials.configured } = {}) {
  const branchId = config.branchId
  if (!config.enabled || !branchId || running || !configured() || process.env.STENCI_RECEPTION_AUDIT_ENABLED === 'false') return
  running = true
  const lock = 'rm_reception_' + createHash('sha256').update(branchId).digest('hex').slice(0, 24)
  let connection, locked
  try {
    connection = await db.client.acquireConnection()
    const [result] = await db.raw('SELECT GET_LOCK(?,0) AS acquired', [lock]).connection(connection)
    locked = Number(result[0]?.acquired) === 1
    if (!locked) return
    const window = period(now)
    const previous = await db('reception_audit_days').where({ branch_id: branchId }).whereBetween('service_date', [window.from, window.through])
    const dates = nextDates(previous, window, now, 10)
    const backlog = await db('reception_audit_days').where({ branch_id: branchId }).where('service_date', '<', window.from)
      .whereNull('collected_at').where(query => query.whereNull('retry_at').orWhere('retry_at', '<=', now))
      .orderBy('service_date', 'desc').limit(Math.max(2, 10 - dates.length)).select('service_date')
    if (backlog.length) dates.splice(8, 2, ...backlog.map(row => dateText(row.service_date)))
    for (let index = 0; index < dates.length; index += 5) {
      const group = dates.slice(index, index + 5)
      const startedAt = new Date()
      await db('reception_audit_days').insert(group.map(service_date => ({ branch_id: branchId, service_date })))
        .onConflict(['branch_id', 'service_date']).ignore()
      let responses
      try {
        responses = await read(group.map(date => ({ kind: 'receptionAgendaDay', date })))
      } catch (error) {
        responses = group.map(date => ({ date, errorCode: error.code }))
      }
      const byDate = new Map(responses.map(row => [row.date, row]))
      for (const date of group) await saveDay(db, branchId, byDate.get(date) || { date }, startedAt, new Date())
    }
    await db('reception_audit_proposals').where('expires_at', '<', new Date(+now - 24 * hour))
      .whereNotExists(db('whatsapp_stenci_operations as op').select(db.raw('1'))
        .whereColumn('op.branch_id', 'reception_audit_proposals.branch_id')
        .whereIn('op.kind', ['RECEPTION_REPLACE', 'SERIES_REPLACEMENT'])
        .whereIn('op.status', ['PENDING', 'AMBIGUOUS'])
        .where(builder => builder.whereRaw("op.operation_key = CONCAT('reception:', reception_audit_proposals.id)")
          .orWhereRaw("op.operation_key LIKE CONCAT('reception:', reception_audit_proposals.id, ':replace:%')")))
      .delete()
  } finally {
    try {
      if (locked) await db.raw('SELECT RELEASE_LOCK(?)', [lock]).connection(connection)
    } finally {
      try { if (connection) await db.client.releaseConnection(connection) }
      finally { running = false }
    }
  }
}

function run(db) {
  return tick(db).catch(error => console.error('[Auditoria da recepção]', error.code || error.name))
}

async function refresh(db, branchId, date, now = new Date(), input = {}) {
  const window = period(now), dates = [window.today]
  const backlog = daysToBackfill(window, reportPeriod(input, now))
  for (let index = 0; index < backlog.length; index += 100) {
    await db('reception_audit_days').insert(backlog.slice(index, index + 100).map(service_date => ({ branch_id: branchId, service_date })))
      .onConflict(['branch_id', 'service_date']).ignore()
  }
  if (validDate(date) && date >= window.from && date <= window.through && date !== window.today) dates.push(date)
  await db('reception_audit_days').where({ branch_id: branchId }).whereIn('service_date', dates)
    .where(query => query.whereNull('collected_at').orWhere('collected_at', '<=', new Date(+now - 60000)))
    .where(query => query.whereNull('retry_at').orWhere('retry_at', '<=', now))
    .update({ error_code: 'RECEPTION_REFRESH_REQUIRED', retry_at: null })
  void run(db)
}
function startWorker(db) {
  const first = setTimeout(() => void run(db), 8000)
  const timer = setInterval(() => void run(db), 60000)
  first.unref()
  timer.unref()
}

module.exports = { period, reportPeriod, daysToBackfill, fresh, coveredForHistory, nextDates, run, refresh, startWorker }
