const { integer, fail, allSectors } = require('./inventoryWorkflow')

const ORDER_STATUSES = Object.freeze({
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  BUYER_REVIEW: 'BUYER_REVIEW',
  APPROVED: 'APPROVED',
  PREPARING: 'PREPARING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
})
const AVAILABILITY = new Set(['AVAILABLE', 'UNAVAILABLE', 'SUBSTITUTION_PROPOSED'])
const BUYER_DECISIONS = new Set(['PENDING', 'ACCEPTED', 'REJECTED'])
const SHIPPING_RANK = Object.freeze({ APPROVED: 0, PREPARING: 1, SHIPPED: 2, DELIVERED: 3 })

function canAdvanceShipping(current, next) {
  return ['PREPARING', 'SHIPPED', 'DELIVERED'].includes(next)
    && current in SHIPPING_RANK
    && SHIPPING_RANK[next] >= SHIPPING_RANK[current]
}

function text(value, label, max = 5000, required = false) {
  const result = String(value || '').trim()
  if (required && !result) fail(`Informe ${label.toLowerCase()}.`)
  if (result.length > max) fail(`${label} deve ter até ${max} caracteres.`)
  return result || null
}

function date(value, label = 'Previsão de entrega', required = false) {
  const result = String(value || '').trim()
  if (!result && !required) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T12:00:00Z`)) || new Date(`${result}T12:00:00Z`).toISOString().slice(0, 10) !== result)
    fail(`${label} inválida.`)
  return result
}

async function event(trx, order, actorId, actorType, eventType, toStatus, details) {
  await trx('inventory_purchase_order_events').insert({
    purchase_order_id: order.id,
    actor_id: actorId,
    actor_type: actorType,
    event_type: eventType,
    from_status: order.status || null,
    to_status: toStatus || order.status || null,
    details: details ? JSON.stringify(details) : null,
  })
}

async function supplierAccount(db, userId) {
  const row = await db('users as u')
    .join('inventory_suppliers as s', 's.id', 'u.supplier_id')
    .where({ 'u.id': Number(userId), 'u.status': 'active', 'u.account_type': 'SUPPLIER', 'u.auth_provider': 'LOCAL', 's.active': 1 })
    .first('u.id', 'u.supplier_id', 's.name as supplier_name')
  if (!row) fail('Conta de fornecedor não encontrada ou vínculo inativo.', 403)
  return row
}

function orderBase(db) {
  return db('inventory_purchase_orders as h')
    .join('inventory_sectors as s', 's.id', 'h.sector_id')
    .join('users as u', 'u.id', 'h.created_by')
    .leftJoin('people as p', 'p.id', 'u.person_id')
    .leftJoin('inventory_suppliers as supplier', 'supplier.id', 'h.supplier_id')
    .select(
      'h.*',
      's.name as sector_name',
      'supplier.name as supplier_name',
      db.raw('COALESCE(p.full_name,u.username) as requester_name'),
    )
}

async function items(db, orderId) {
  return db('inventory_purchase_order_items as i')
    .join('inventory_products as p', 'p.id', 'i.product_id')
    .where('i.purchase_order_id', orderId)
    .select('i.*', 'p.code', 'p.name as product_name')
    .orderBy('p.name')
    .orderBy('i.id')
}

async function history(db, orderId) {
  const rows = await db('inventory_purchase_order_events as e')
    .join('users as u', 'u.id', 'e.actor_id')
    .leftJoin('people as p', 'p.id', 'u.person_id')
    .where('e.purchase_order_id', orderId)
    .select('e.*', db.raw('COALESCE(p.full_name,u.username) as actor_name'))
    .orderBy('e.id', 'desc')
  return rows.map(row => ({
    ...row,
    details: typeof row.details === 'string' ? JSON.parse(row.details || '{}') : row.details,
  }))
}

async function detail(db, orderId, supplierId = null, lock = false) {
  const query = orderBase(db).where('h.id', integer(orderId, 'Pedido'))
  if (supplierId != null) query.where('h.supplier_id', supplierId).whereNot('h.status', ORDER_STATUSES.DRAFT)
  const order = await (lock ? query.forUpdate() : query).first()
  if (!order) fail('Pedido não encontrado ou sem acesso.', 404)
  order.items = await items(db, order.id)
  order.history = await history(db, order.id)
  return order
}

async function listForSupplier(db, userId) {
  const account = await supplierAccount(db, userId)
  return orderBase(db)
    .where('h.supplier_id', account.supplier_id)
    .whereNot('h.status', ORDER_STATUSES.DRAFT)
    .orderBy('h.id', 'desc')
}

async function detailForSupplier(db, userId, orderId) {
  const account = await supplierAccount(db, userId)
  return detail(db, orderId, account.supplier_id)
}

async function respond(db, userId, orderId, body) {
  const account = await supplierAccount(db, userId)
  const deliveryEstimate = date(body?.delivery_estimate, 'Previsão de entrega', true)
  const supplierNotes = text(body?.supplier_notes, 'Observações', 5000)
  if (!Array.isArray(body?.items) || !body.items.length) fail('Informe a disponibilidade de todos os itens.')
  return db.transaction(async trx => {
    const order = await detail(trx, orderId, account.supplier_id, true)
    if (order.status !== ORDER_STATUSES.SENT) fail('Este pedido não está aguardando resposta do fornecedor.', 409)
    if (Number(body.revision) !== Number(order.revision)) fail('O pedido foi atualizado. Reabra para revisar.', 409)
    const supplied = new Map(body.items.map(row => [integer(row.id, 'Item'), row]))
    if (supplied.size !== order.items.length || order.items.some(row => !supplied.has(row.id)))
      fail('Informe a disponibilidade de todos os itens do pedido.')
    for (const current of order.items) {
      const input = supplied.get(current.id)
      const availability = String(input.availability || '').trim().toUpperCase()
      if (!AVAILABILITY.has(availability)) fail(`Informe a disponibilidade de ${current.product_name}.`)
      const suggestedName = availability === 'SUBSTITUTION_PROPOSED'
        ? text(input.suggested_product_name, 'Produto sugerido', 255, true)
        : null
      const suggestedQuantity = availability === 'SUBSTITUTION_PROPOSED'
        ? integer(input.suggested_quantity || current.quantity, 'Quantidade sugerida')
        : null
      await trx('inventory_purchase_order_items').where({ id: current.id }).update({
        supplier_availability: availability,
        supplier_notes: text(input.supplier_notes, 'Observação do item', 2000),
        suggested_product_name: suggestedName,
        suggested_quantity: suggestedQuantity,
        buyer_decision: 'PENDING',
      })
    }
    await trx('inventory_purchase_orders').where({ id: order.id }).update({
      status: ORDER_STATUSES.BUYER_REVIEW,
      delivery_estimate: deliveryEstimate,
      supplier_notes: supplierNotes,
      supplier_responded_at: trx.fn.now(),
      revision: Number(order.revision) + 1,
      updated_at: trx.fn.now(),
    })
    await event(trx, order, userId, 'SUPPLIER', 'SUPPLIER_RESPONSE', ORDER_STATUSES.BUYER_REVIEW, {
      delivery_estimate: deliveryEstimate,
      available: body.items.filter(row => row.availability === 'AVAILABLE').length,
      unavailable: body.items.filter(row => row.availability === 'UNAVAILABLE').length,
      substitutions: body.items.filter(row => row.availability === 'SUBSTITUTION_PROPOSED').length,
    })
    return detail(trx, order.id, account.supplier_id)
  })
}

async function updateShipping(db, userId, orderId, body) {
  const account = await supplierAccount(db, userId)
  const next = String(body?.status || '').trim().toUpperCase()
  if (!['PREPARING', 'SHIPPED', 'DELIVERED'].includes(next)) fail('Selecione uma situação de envio válida.')
  return db.transaction(async trx => {
    const order = await detail(trx, orderId, account.supplier_id, true)
    if (!canAdvanceShipping(order.status, next))
      fail('Não é possível retornar o pedido para uma situação de envio anterior.', 409)
    if (Number(body.revision) !== Number(order.revision)) fail('O pedido foi atualizado. Reabra para revisar.', 409)
    const deliveryEstimate = date(body.delivery_estimate || order.delivery_estimate, 'Previsão de entrega', true)
    const trackingCode = text(body.tracking_code || order.tracking_code, 'Código de rastreio', 120, next === 'SHIPPED')
    const supplierNotes = text(body.supplier_notes, 'Observações', 5000)
    await trx('inventory_purchase_orders').where({ id: order.id }).update({
      status: next,
      delivery_estimate: deliveryEstimate,
      tracking_code: trackingCode,
      supplier_notes: supplierNotes,
      revision: Number(order.revision) + 1,
      updated_at: trx.fn.now(),
    })
    await event(trx, order, userId, 'SUPPLIER', 'SHIPPING_UPDATED', next, {
      delivery_estimate: deliveryEstimate,
      tracking_code: trackingCode,
    })
    return detail(trx, order.id, account.supplier_id)
  })
}

async function send(db, user, orderId, body) {
  return db.transaction(async trx => {
    const order = await detail(trx, orderId, null, true)
    if (!allSectors(user) && Number(order.sector_id) !== Number(user.sector_id)) fail('Pedido não encontrado ou sem acesso.', 404)
    if (order.status !== ORDER_STATUSES.DRAFT) fail('Somente pedidos em rascunho podem ser enviados.', 409)
    if (Number(body?.revision) !== Number(order.revision)) fail('O pedido foi atualizado. Reabra para revisar.', 409)
    if (!order.supplier_id) fail('Selecione o fornecedor antes de enviar o pedido.')
    const supplier = await trx('inventory_suppliers').where({ id: order.supplier_id, active: 1 }).first()
    if (!supplier) fail('O fornecedor do pedido está inativo ou não existe.')
    if (!order.items.length) fail('Inclua pelo menos um item antes de enviar.')
    await trx('inventory_purchase_orders').where({ id: order.id }).update({
      status: ORDER_STATUSES.SENT,
      sent_at: trx.fn.now(),
      revision: Number(order.revision) + 1,
      updated_at: trx.fn.now(),
    })
    await event(trx, order, user.id, 'BUYER', 'ORDER_SENT', ORDER_STATUSES.SENT, { supplier_id: order.supplier_id })
    return detail(trx, order.id)
  })
}

async function decide(db, user, orderId, body) {
  const action = String(body?.action || '').trim().toUpperCase()
  if (!['APPROVE', 'RETURN', 'CANCEL'].includes(action)) fail('Selecione uma decisão válida.')
  const buyerNotes = text(body?.buyer_notes, 'Orientação ao fornecedor', 5000, action === 'RETURN')
  return db.transaction(async trx => {
    const order = await detail(trx, orderId, null, true)
    if (!allSectors(user) && Number(order.sector_id) !== Number(user.sector_id)) fail('Pedido não encontrado ou sem acesso.', 404)
    if (order.status !== ORDER_STATUSES.BUYER_REVIEW) fail('Este pedido não está aguardando decisão da empresa.', 409)
    if (Number(body.revision) !== Number(order.revision)) fail('O pedido foi atualizado. Reabra para revisar.', 409)
    const decisions = new Map((Array.isArray(body.items) ? body.items : []).map(row => [integer(row.id, 'Item'), String(row.decision || '').toUpperCase()]))
    for (const item of order.items) {
      if (item.supplier_availability !== 'SUBSTITUTION_PROPOSED') continue
      const decision = decisions.get(item.id) || item.buyer_decision || 'PENDING'
      if (!BUYER_DECISIONS.has(decision) || decision === 'PENDING') fail(`Aceite ou recuse a substituição de ${item.product_name}.`)
      await trx('inventory_purchase_order_items').where({ id: item.id }).update({ buyer_decision: decision })
      item.buyer_decision = decision
    }
    if (action === 'APPROVE') {
      if (order.items.some(item => item.supplier_availability === 'UNAVAILABLE'))
        fail('Há item indisponível. Devolva o pedido ao fornecedor ou cancele a negociação.')
      if (order.items.some(item => item.supplier_availability === 'SUBSTITUTION_PROPOSED' && item.buyer_decision !== 'ACCEPTED'))
        fail('Todas as substituições precisam estar aceitas para aprovar o pedido.')
    }
    const next = action === 'APPROVE' ? ORDER_STATUSES.APPROVED : action === 'RETURN' ? ORDER_STATUSES.SENT : ORDER_STATUSES.CANCELLED
    await trx('inventory_purchase_orders').where({ id: order.id }).update({
      status: next,
      buyer_notes: buyerNotes,
      revision: Number(order.revision) + 1,
      updated_at: trx.fn.now(),
    })
    await event(trx, order, user.id, 'BUYER', action === 'APPROVE' ? 'BUYER_APPROVED' : action === 'RETURN' ? 'BUYER_RETURNED' : 'BUYER_CANCELLED', next, { buyer_notes: buyerNotes })
    return detail(trx, order.id)
  })
}

async function close(db, user, orderId, body) {
  return db.transaction(async trx => {
    const order = await detail(trx, orderId, null, true)
    if (!allSectors(user) && Number(order.sector_id) !== Number(user.sector_id)) fail('Pedido não encontrado ou sem acesso.', 404)
    if (order.status !== ORDER_STATUSES.DELIVERED) fail('Somente pedidos entregues podem ser fechados.', 409)
    if (Number(body?.revision) !== Number(order.revision)) fail('O pedido foi atualizado. Reabra para revisar.', 409)
    await trx('inventory_purchase_orders').where({ id: order.id }).update({ status: ORDER_STATUSES.CLOSED, closed_at: trx.fn.now(), revision: Number(order.revision) + 1, updated_at: trx.fn.now() })
    await event(trx, order, user.id, 'BUYER', 'ORDER_CLOSED', ORDER_STATUSES.CLOSED)
    return detail(trx, order.id)
  })
}

module.exports = {
  ORDER_STATUSES,
  supplierAccount,
  listForSupplier,
  detailForSupplier,
  respond,
  updateShipping,
  send,
  decide,
  close,
  detail,
  text,
  date,
  canAdvanceShipping,
}
