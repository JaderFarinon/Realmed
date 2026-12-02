const { getStenciConfig } = require('../../integrations/stenci/config')
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const today = (now = new Date()) => day.format(new Date(now))
const branchId = () => getStenciConfig().branchId
const fail = (message, status = 422) => Object.assign(new Error(message), { status })
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max
const validId = id => integer(id, 1, 4294967295)
const date = value => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().startsWith(value)
const json = value => typeof value === 'string' ? JSON.parse(value) : value
const schemas = {
  whatsapp: {
    conversionEnabled: value => typeof value === 'boolean',
    conversionWaitingDays: value => integer(value, 1, 90),
    conversionLookbackDays: (value, data) => integer(value, data.conversionWaitingDays, 180),
  },
  evaluation: {
    enabled: value => typeof value === 'boolean',
    horizonDays: value => integer(value, 1, 90),
  },
  physio: {
    evolution_access_policy: value => ['CURRENT_SESSION', 'CURRENT_AND_ADJACENT', 'DAY', 'UNRESTRICTED'].includes(value),
  },
  treatments: {
    validate_authorization_date_order: value => typeof value === 'boolean',
  },
  transfers: {
    taxBps: value => integer(value, 0, 10000),
    taxBase: value => ['GROSS', 'PROFESSIONAL_NET'].includes(value),
  },
}

function definition(module) {
  if (!Object.hasOwn(schemas, module)) throw fail('Área de parâmetros não encontrada.', 404)
  return schemas[module]
}

function normalize(module, input) {
  const fields = definition(module)
  const { placeId = null, startsOn, endsOn = null, professionalIds = [], parameters, revision = 0 } = input || {}
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 100 || (placeId !== null && (typeof placeId !== 'string' || !placeId || placeId.length > 120)) ||
      !date(startsOn) || (endsOn !== null && (!date(endsOn) || endsOn < startsOn)) ||
      !Array.isArray(professionalIds) || professionalIds.length > 200 || !professionalIds.every(validId) ||
      new Set(professionalIds).size !== professionalIds.length || !integer(revision, 0, 4294967294)) {
    throw fail('Confira o nome, a unidade, os profissionais e as datas da regra.')
  }
  if (!parameters || Object.keys(parameters).length !== Object.keys(fields).length ||
      !Object.entries(fields).every(([key, check]) => Object.hasOwn(parameters, key) && check(parameters[key], parameters))) {
    throw fail('Confira os parâmetros da regra.')
  }
  return { name, placeId, startsOn, endsOn, professionalIds, parameters, revision }
}

const scope = (db, module, branch) => db('parameter_rules').where({ module, branch_id: branch })
const output = row => ({ id: row.id, name: row.name, placeId: row.place_id, startsOn: row.starts_on, endsOn: row.ends_on,
  professionalIds: json(row.professional_ids), parameters: json(row.parameters), revision: row.revision })
const datesAsText = db => [
  db.raw("DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on"),
  db.raw("DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on"),
]
const priority = rule => (rule.placeId ? 1 : 0) + (rule.professionalIds.length ? 2 : 0)
const overlaps = (a, b) => priority(a) === priority(b) && a.placeId === b.placeId &&
  (!a.endsOn || b.startsOn <= a.endsOn) && (!b.endsOn || a.startsOn <= b.endsOn) &&
  (!a.professionalIds.length || a.professionalIds.some(id => b.professionalIds.includes(id)))

function resolve(rules, { on, placeId, professionalId }) {
  let winner = null
  for (const rule of rules) {
    if (on < rule.startsOn || (rule.endsOn && on > rule.endsOn) ||
        (rule.placeId && rule.placeId !== placeId) ||
        (rule.professionalIds.length && !rule.professionalIds.includes(professionalId))) continue
    if (!winner || priority(rule) > priority(winner)) winner = rule
  }
  return winner
}

async function list(db, module, branch, on = null) {
  definition(module)
  if (!branch) return []
  const query = scope(db, module, branch)
  if (on) query.where('starts_on', '<=', on).where(q => q.whereNull('ends_on').orWhere('ends_on', '>=', on))
  try {
    return (await query.select('*', ...datesAsText(db)).orderBy('starts_on', 'desc').orderBy('id', 'desc')).map(output)
  } catch (error) {
    // Legacy installations and isolated tests without this migration have only the normal defaults.
    if (on && error.code === 'ER_NO_SUCH_TABLE') return []
    throw error
  }
}

async function catalogs(db, branch) {
  const [places, professionals] = await Promise.all([
    db('whatsapp_locations').where({ branch_id: branch }).select('place_id as id', 'name').orderBy('name'),
    db('professionals').where({ active: 1, type: 'PHYSIOTHERAPIST' }).select('id', 'full_name as name').orderBy('name'),
  ])
  return { places, professionals, today: today() }
}

async function save(db, module, branch, input, actor, id = null) {
  if (!branch) throw fail('Organização Stenci indisponível.', 503)
  const proposed = normalize(module, input)
  if (id !== null && !validId(id)) throw fail('Regra inválida.')
  return db.transaction(async trx => {
    await trx('parameter_rule_locks').where({ module }).forUpdate().first()
    const existing = await list(trx, module, branch)
    const current = existing.find(row => row.id === id)
    if (id !== null && !current) throw fail('Regra não encontrada.', 404)
    if ((current?.revision || 0) !== proposed.revision) throw fail('A regra mudou. Atualize a lista antes de salvar.', 409)
    if (existing.some(row => row.id !== id && overlaps(row, proposed))) {
      throw fail('Já existe uma regra de mesma prioridade para este escopo e período. Ajuste a vigência ou o escopo.', 409)
    }
    const { places, professionals } = await catalogs(trx, branch)
    if ((proposed.placeId && !places.some(place => place.id === proposed.placeId)) ||
        proposed.professionalIds.some(id => !professionals.some(person => person.id === id) && !current?.professionalIds.includes(id))) {
      throw fail('Confira a unidade e os profissionais cadastrados.')
    }
    const revision = proposed.revision + 1
    const values = { name: proposed.name, place_id: proposed.placeId, professional_ids: JSON.stringify(proposed.professionalIds),
      starts_on: proposed.startsOn, ends_on: proposed.endsOn, parameters: JSON.stringify(proposed.parameters),
      revision, updated_by: actor, updated_at: trx.fn.now() }
    if (current) await scope(trx, module, branch).where({ id }).update(values)
    else [id] = await trx('parameter_rules').insert({ ...values, module, branch_id: branch })
    const result = { ...proposed, revision, id }
    await trx('parameter_rule_history').insert({ rule_id: id, actor_id: actor, revision, rule: JSON.stringify(result) })
    return result
  })
}

module.exports = { list, resolve, save, catalogs, today, branchId, overlaps, normalize }
