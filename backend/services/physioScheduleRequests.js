const { audit, fail, parseJson } = require('./whatsappAutomation')
const blocks = require('./whatsappScheduleBlocks')
const { externalId } = require('../../integrations/stenci/receptionAgendaRead')
const { localToday } = require('./billingAgendaCollection')
const { digest } = require('./whatsappAppointmentWrites')

const invalid = message => fail(message, 422, 'PHYSIO_SCHEDULE_REQUEST_INVALID')
const types = { alterar: 'Alterar horário', adicionar: 'Adicionar horário', bloquear: 'Bloquear horário' }
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const timestamp = value => Date.parse(value + ':00-03:00')

function period(input, key) {
  const start = input[key + 'Start'], end = input[key + 'End'], nextDay = input[key + 'NextDay'] === true
  if (![start, end].every(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
    throw invalid('Informe o início e o fim do horário.')
  const endDay = nextDay ? new Date(Date.parse(input.date) + 86400000).toISOString().slice(0, 10) : input.date
  const duration = timestamp(endDay + 'T' + end) - timestamp(input.date + 'T' + start)
  if (duration <= 0 || duration > 86400000) throw invalid('Informe um período de até 24 horas com início e fim válidos.')
  return { start, end, nextDay }
}

function normalize(input) {
  if (!input || !['pontual', 'definitivo'].includes(input.kind) || typeof input.action !== 'string' || !Object.hasOwn(types, input.action) ||
      !validDate(input.date) || !externalId(input.scheduleId) ||
      typeof input.requestKey !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.requestKey))
    throw invalid('Reveja a agenda, a data e o tipo de ajuste.')
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason || reason.length > 1000) throw invalid('Informe o motivo do pedido com até 1.000 caracteres.')
  const days = input.kind === 'definitivo' ? input.days : []
  if (!Array.isArray(days) || (input.kind === 'definitivo' && !days.length) ||
      days.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw invalid('Selecione os dias da semana.')
  const current = input.action === 'adicionar' ? null : period(input, 'current')
  const requested = input.action === 'bloquear' ? null : period(input, 'new')
  if (input.action === 'alterar' && JSON.stringify(current) === JSON.stringify(requested))
    throw invalid('Informe um novo horário diferente do atual.')
  return { kind: input.kind, action: input.action, date: input.date, days: [...new Set(days)].sort(), current, requested, reason }
}

async function agenda(db, userId, professionalId, scheduleId) {
  const link = await db('physiotherapy_rotation_agendas as a')
    .join('professionals as p', 'p.id', 'a.professional_id')
    .join('physiotherapist_user_links as l', 'l.professional_id', 'p.id')
    .join('users as u', 'u.id', 'l.user_id')
    .where({ 'a.schedule_id': scheduleId, 'p.id': professionalId, 'l.user_id': userId, 'p.active': 1,
      'p.type': 'PHYSIOTHERAPIST', 'u.status': 'active', 'u.role': 'user' })
    .whereRaw('UPPER(p.council) = ?', ['CREFITO'])
    .first('a.schedule_name as scheduleName', 'p.full_name as professionalName', 'p.external_id as professionalId')
  if (!link) throw fail('A agenda precisa estar vinculada ao fisioterapeuta ativo.', 409, 'PHYSIO_SCHEDULE_REQUEST_LINK_CHANGED')
  return link
}

const output = row => ({ id: Number(row.id), scheduleName: row.schedule_name, professionalName: row.professional_name,
  ...parseJson(row.details), status: row.status, approvedAt: row.approved_at, rejectedAt: row.rejected_at,
  decidedBy: row.decided_by || null, createdAt: row.created_at })

async function create(db, branchId, userId, professionalId, input) {
  if (!branchId) throw fail('A unidade da agenda ainda não está configurada.', 503, 'PHYSIO_SCHEDULE_REQUEST_BRANCH_REQUIRED')
  const details = normalize(input)
  return db.transaction(async trx => {
    await trx('users').where({ id: userId }).forUpdate().first('id')
    const link = await agenda(trx, userId, professionalId, input.scheduleId)
    const existing = await trx('physio_schedule_requests').where({ actor_user_id: userId, request_key: input.requestKey }).first()
    if (existing) {
      if (existing.branch_id !== branchId || existing.schedule_id !== input.scheduleId ||
          digest(parseJson(existing.details)) !== digest(details))
        throw fail('Este envio já identificou outro pedido.', 409, 'PHYSIO_SCHEDULE_REQUEST_KEY_CONFLICT')
      return output(existing)
    }
    if (details.date < localToday()) throw invalid('Selecione hoje ou uma data futura.')
    const [notificationId] = await trx('system_notifications').insert({
      type: 'PHYSIO_SCHEDULE_REQUEST', audience: 'ADMIN', title: 'Solicitação de ajuste de agenda',
      message: `${link.professionalName} solicitou um ajuste na agenda.`, actor_user_id: userId,
    })
    const [id] = await trx('physio_schedule_requests').insert({ notification_id: notificationId, actor_user_id: userId,
      professional_id: professionalId, branch_id: branchId, request_key: input.requestKey,
      schedule_id: input.scheduleId, schedule_name: link.scheduleName, professional_name: link.professionalName, details: JSON.stringify(details) })
    await audit(trx, 'PHYSIO_SCHEDULE_REQUEST_CREATED', 'physio_schedule_request', id, { actorId: userId })
    return output(await trx('physio_schedule_requests').where({ id }).first())
  })
}

async function mine(db, branchId, userId, professionalId) {
  const rows = await db('physio_schedule_requests').where({ branch_id: branchId, actor_user_id: userId, professional_id: professionalId })
    .orderBy('id', 'desc').limit(20)
  return rows.map(output)
}

function listInput(input = {}) {
  const page = input.page == null ? 1 : Number(input.page)
  const pageSize = input.pageSize == null ? 10 : Number(input.pageSize)
  const status = String(input.status || '').toUpperCase()
  const search = typeof input.search === 'string' ? input.search.trim().slice(0, 120) : ''
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 5 || pageSize > 50)
    throw invalid('Página de solicitações inválida.')
  if (status && !['PENDING', 'APPROVED', 'APPROVED_MANUAL', 'REJECTED'].includes(status))
    throw invalid('Situação de solicitação inválida.')
  return { page, pageSize, status, search }
}

const adminListQuery = (db, branchId) => db('physio_schedule_requests as q')
  .leftJoin('users as decision_user', function () {
    this.on('decision_user.id', '=', db.raw('COALESCE(q.approved_by, q.rejected_by)'))
  })
  .leftJoin('people as decision_person', 'decision_person.id', 'decision_user.person_id')
  .where('q.branch_id', branchId)

async function list(db, branchId, input) {
  const filters = listInput(input)
  const apply = query => {
    if (filters.status) query.where('q.status', filters.status)
    if (filters.search) query.where(builder => builder.where('q.professional_name', 'like', `%${filters.search}%`)
      .orWhere('q.schedule_name', 'like', `%${filters.search}%`))
    return query
  }
  const rows = apply(adminListQuery(db, branchId))
    .select('q.*', db.raw('COALESCE(decision_person.full_name, decision_user.username) as decided_by'))
    .orderBy('q.id', 'desc').limit(filters.pageSize).offset((filters.page - 1) * filters.pageSize)
  const count = apply(db('physio_schedule_requests as q').where('q.branch_id', branchId)).count({ total: 'q.id' }).first()
  const [items, totalRow] = await Promise.all([rows, count])
  return { items: items.map(output), pagination: { page: filters.page, pageSize: filters.pageSize, total: Number(totalRow.total) } }
}

async function find(db, branchId, id) {
  if (!Number.isSafeInteger(id) || id < 1) throw invalid('Solicitação inválida.')
  const row = await db('physio_schedule_requests').where({ id, branch_id: branchId }).first()
  if (!row) throw fail('Solicitação de agenda não encontrada.', 404, 'PHYSIO_SCHEDULE_REQUEST_NOT_FOUND')
  return row
}

function target(row, link, now) {
  const details = parseJson(row.details), { kind, action, date, current, reason } = details
  if (kind !== 'pontual' || action !== 'bloquear' || current.nextDay) return null
  const startDate = date + 'T' + current.start, endDate = date + 'T' + current.end
  if (timestamp(startDate) <= +now || !externalId(link.professionalId)) return null
  return { scheduleId: row.schedule_id, professionalId: link.professionalId, startDate, endDate, notes: reason }
}

async function detail(db, branchId, id) {
  const row = await find(db, branchId, id)
  let link = null, warning
  if (row.status === 'PENDING') {
    try { link = await agenda(db, row.actor_user_id, row.professional_id, row.schedule_id) }
    catch (error) {
      if (error.code !== 'PHYSIO_SCHEDULE_REQUEST_LINK_CHANGED') throw error
      warning = error.message
    }
  }
  const plan = row.plan_id ? blocks.planOutput(await blocks.getPlan(db, row.plan_id, branchId)) : null
  let decidedBy = null
  const decisionId = row.approved_by || row.rejected_by
  if (decisionId) {
    const user = await db('users as u').leftJoin('people as p', 'p.id', 'u.person_id').where('u.id', decisionId)
      .first(db.raw('COALESCE(p.full_name, u.username) as name'))
    decidedBy = user?.name || null
  }
  return { ...output({ ...row, decided_by: decidedBy }), plan, approvalAvailable: Boolean(link),
    automaticBlock: Boolean(link && target(row, link, new Date())), warning }
}

async function requireAdmin(db, actorId, lock = false) {
  const query = db('users').where({ id: actorId, status: 'active' }).whereIn('role', ['admin', 'masteradmin'])
  if (lock) query.forUpdate()
  if (!await query.first('id')) throw fail('A autorização exige um administrador ativo.', 403, 'PERMISSION_DENIED')
}

async function approve(db, connector, writes, branchId, id, actorId, confirmed, now = new Date()) {
  if (confirmed !== true) throw invalid('Confirme a autorização do pedido.')
  await requireAdmin(db, actorId)
  const initial = await find(db, branchId, id)
  if (initial.status !== 'PENDING') return detail(db, branchId, id)
  const link = await agenda(db, initial.actor_user_id, initial.professional_id, initial.schedule_id)
  const input = target(initial, link, now)
  const prepared = input ? await blocks.preparePlan(connector, input) : null
  const plan = await db.transaction(async trx => {
    await requireAdmin(trx, actorId, true)
    const request = await trx('physio_schedule_requests').where({ id, branch_id: branchId }).forUpdate().first()
    if (request.status !== 'PENDING') return null
    await trx('physiotherapy_rotation_agendas').where({ schedule_id: request.schedule_id }).forUpdate().first('schedule_id')
    const fresh = await agenda(trx, request.actor_user_id, request.professional_id, request.schedule_id)
    let createdPlan = null
    if (prepared) {
      if (prepared.destination.professionalId !== fresh.professionalId || timestamp(input.startDate) <= Date.now())
        throw fail('A agenda ou o horário mudou. Confira o pedido antes de autorizar.', 409, 'PHYSIO_SCHEDULE_REQUEST_LINK_CHANGED')
      const overlap = await trx('whatsapp_schedule_block_plans').where({ branch_id: branchId, schedule_id: request.schedule_id })
        .whereIn('status', ['AWAITING_PATIENTS', 'READY_TO_BLOCK', 'BLOCKED'])
        .where('start_date', '<', input.endDate).where('end_date', '>', input.startDate).first('id')
      if (overlap) throw fail('Já existe um planejamento de bloqueio para este período.', 409, 'SCHEDULE_BLOCK_ALREADY_EXISTS')
      createdPlan = await blocks.persistPlan(trx, branchId, prepared, actorId, fresh)
    }
    await trx('physio_schedule_requests').where({ id, branch_id: branchId }).update({
      status: createdPlan ? 'APPROVED' : 'APPROVED_MANUAL', plan_id: createdPlan?.id || null, approved_at: trx.fn.now(), approved_by: actorId,
    })
    await audit(trx, 'PHYSIO_SCHEDULE_REQUEST_APPROVED', 'physio_schedule_request', id, { actorId, metadata: { planId: createdPlan?.id || null } })
    return createdPlan
  })
  let warning
  if (plan?.status === 'READY_TO_BLOCK') {
    try { await blocks.finalizePlan(db, connector, writes, plan.id, branchId, `physio-request:${id}:block`, actorId) }
    catch { warning = 'A autorização foi registrada. Confira o planejamento para acompanhar o bloqueio no Stenci.' }
  }
  const result = await detail(db, branchId, id)
  return warning ? { ...result, warning } : result
}

async function reject(db, branchId, id, actorId, confirmed) {
  if (confirmed !== true) throw invalid('Confirme a negativa do pedido.')
  await requireAdmin(db, actorId)
  await find(db, branchId, id)
  await db.transaction(async trx => {
    await requireAdmin(trx, actorId, true)
    const request = await trx('physio_schedule_requests').where({ id, branch_id: branchId }).forUpdate().first()
    if (request.status !== 'PENDING') return
    await trx('physio_schedule_requests').where({ id, branch_id: branchId }).update({
      status: 'REJECTED', rejected_at: trx.fn.now(), rejected_by: actorId,
    })
    await audit(trx, 'PHYSIO_SCHEDULE_REQUEST_REJECTED', 'physio_schedule_request', id, { actorId })
  })
  return detail(db, branchId, id)
}

module.exports = { create, mine, list, detail, approve, reject }
