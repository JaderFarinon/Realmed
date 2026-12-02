const { sessionAccess } = require('./physioAgenda')
const parameterRules = require('./parameterRules')

const POLICIES = Object.freeze({
  CURRENT_SESSION: 'CURRENT_SESSION',
  CURRENT_AND_ADJACENT: 'CURRENT_AND_ADJACENT',
  DAY: 'DAY',
  UNRESTRICTED: 'UNRESTRICTED',
})
const DEFAULT_POLICY = POLICIES.CURRENT_SESSION

function fail(message, status = 400, code = 'PHYSIO_EVOLUTION_ACCESS_INVALID') {
  throw Object.assign(new Error(message), { status, code })
}

function normalizePolicy(value, strict = false) {
  const policy = String(value || '').trim().toUpperCase()
  if (Object.values(POLICIES).includes(policy)) return policy
  if (strict) fail('Selecione uma restrição de evolução válida.')
  return DEFAULT_POLICY
}

function localDate(now) {
  if (!Number.isFinite(now)) return null
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now))
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${value.year}-${value.month}-${value.day}`
}

function isSession(value) {
  return value && Number.isInteger(value.start_minute) && Number.isInteger(value.end_minute)
    && value.start_minute >= 0 && value.start_minute < 1440
    && value.end_minute > value.start_minute && value.end_minute <= value.start_minute + 1440
}

function canAccessEvolution({ sessions = [], target, date, now, policy = DEFAULT_POLICY }) {
  const normalized = normalizePolicy(policy)
  if (!isSession(target) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false
  if (normalized === POLICIES.UNRESTRICTED) return true
  if (!Number.isFinite(now)) return false
  if (normalized === POLICIES.DAY) return localDate(now) === date
  const targetAccess = sessionAccess(target, date, now)
  if (targetAccess === 'current') return true
  if (normalized !== POLICIES.CURRENT_AND_ADJACENT) return false
  return sessions.some(current =>
    isSession(current)
    && sessionAccess(current, date, now) === 'current'
    && String(current.schedule_id) === String(target.schedule_id)
    && (current.end_minute === target.start_minute || target.end_minute === current.start_minute),
  )
}

async function getConfig(db) {
  const row = await db('physio_mode_config').where({ id: 1 }).first()
  if (!row) fail('A configuração do modo fisioterapeuta não está disponível.', 503, 'PHYSIO_EVOLUTION_ACCESS_UNAVAILABLE')
  return {
    evolution_access_policy: normalizePolicy(row.evolution_access_policy),
    revision: Number(row.revision || 0),
    updated_at: row.updated_at || null,
  }
}

async function forAppointment(db, { branchId, professionalId, placeId, now }) {
  const on = parameterRules.today(now)
  const [base, configured] = await Promise.all([getConfig(db), parameterRules.list(db, 'physio', branchId, on)])
  const rule = parameterRules.resolve(configured, { on, professionalId: Number(professionalId), placeId })
  return rule ? { ...base, ...rule.parameters } : base
}

async function updateConfig(db, input, actorId) {
  const policy = normalizePolicy(input?.evolution_access_policy, true)
  const expectedRevision = Number(input?.revision)
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail('Recarregue a configuração antes de salvar.')
  return db.transaction(async trx => {
    const current = await trx('physio_mode_config').where({ id: 1 }).forUpdate().first()
    if (!current) fail('A configuração do modo fisioterapeuta não está disponível.', 503, 'PHYSIO_EVOLUTION_ACCESS_UNAVAILABLE')
    if (Number(current.revision) !== expectedRevision) fail('Outra pessoa alterou esta configuração. Recarregue antes de salvar.', 409, 'PHYSIO_EVOLUTION_ACCESS_CONFLICT')
    const revision = expectedRevision + 1
    await trx('physio_mode_config').where({ id: 1 }).update({
      evolution_access_policy: policy,
      revision,
      updated_by: actorId,
      updated_at: trx.fn.now(),
    })
    await trx('physio_mode_config_audit').insert({ actor_id: actorId, revision, evolution_access_policy: policy })
    return getConfig(trx)
  })
}

module.exports = { POLICIES, DEFAULT_POLICY, normalizePolicy, localDate, canAccessEvolution, getConfig, updateConfig, forAppointment }
