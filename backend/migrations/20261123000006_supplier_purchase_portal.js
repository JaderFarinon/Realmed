exports.config = { transaction: false }

exports.up = async db => {
  if (!(await db.schema.hasColumn('users', 'account_type'))) {
    await db.schema.alterTable('users', table => {
      table.string('account_type', 20).notNullable().defaultTo('STAFF').after('auth_provider')
      table.integer('supplier_id').unsigned().nullable().after('account_type')
        .references('id').inTable('inventory_suppliers')
      table.index(['account_type', 'supplier_id'], 'users_account_supplier')
    })
  }

  const orderColumns = [
    ['supplier_id', table => table.integer('supplier_id').unsigned().nullable().references('id').inTable('inventory_suppliers')],
    ['delivery_estimate', table => table.date('delivery_estimate').nullable()],
    ['tracking_code', table => table.string('tracking_code', 120).nullable()],
    ['supplier_notes', table => table.text('supplier_notes').nullable()],
    ['buyer_notes', table => table.text('buyer_notes').nullable()],
    ['sent_at', table => table.dateTime('sent_at').nullable()],
    ['supplier_responded_at', table => table.dateTime('supplier_responded_at').nullable()],
    ['closed_at', table => table.dateTime('closed_at').nullable()],
  ]
  for (const [name, add] of orderColumns) {
    if (!(await db.schema.hasColumn('inventory_purchase_orders', name))) {
      await db.schema.alterTable('inventory_purchase_orders', add)
    }
  }
  if (!(await db.schema.hasColumn('inventory_purchase_orders', 'supplier_id'))) return
  try {
    await db.schema.alterTable('inventory_purchase_orders', table => {
      table.index(['supplier_id', 'status', 'created_at'], 'ipo_supplier_status_created')
    })
  } catch (error) {
    if (error.code !== 'ER_DUP_KEYNAME') throw error
  }

  const itemColumns = [
    ['supplier_availability', table => table.string('supplier_availability', 30).notNullable().defaultTo('PENDING')],
    ['supplier_notes', table => table.text('supplier_notes').nullable()],
    ['suggested_product_name', table => table.string('suggested_product_name', 255).nullable()],
    ['suggested_quantity', table => table.integer('suggested_quantity').unsigned().nullable()],
    ['buyer_decision', table => table.string('buyer_decision', 20).notNullable().defaultTo('PENDING')],
  ]
  for (const [name, add] of itemColumns) {
    if (!(await db.schema.hasColumn('inventory_purchase_order_items', name))) {
      await db.schema.alterTable('inventory_purchase_order_items', add)
    }
  }

  if (!(await db.schema.hasTable('inventory_purchase_order_events'))) {
    await db.schema.createTable('inventory_purchase_order_events', table => {
      table.increments('id')
      table.integer('purchase_order_id').unsigned().notNullable()
        .references('id').inTable('inventory_purchase_orders')
      table.integer('actor_id').unsigned().notNullable().references('id').inTable('users')
      table.string('actor_type', 20).notNullable()
      table.string('event_type', 40).notNullable()
      table.string('from_status', 30).nullable()
      table.string('to_status', 30).nullable()
      table.json('details').nullable()
      table.dateTime('created_at').notNullable().defaultTo(db.fn.now())
      table.index(['purchase_order_id', 'created_at'], 'ipo_events_order_created')
    })
  }
}

// The supplier link, negotiation and audit history must survive a code rollback.
exports.down = async () => {}
