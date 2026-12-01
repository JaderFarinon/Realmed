exports.up = async db => {
  if (await db.schema.hasTable('physio_schedule_requests')) return
  await db.schema.createTable('physio_schedule_requests', table => {
    table.increments('id')
    table.integer('notification_id').unsigned().notNullable().unique().references('id').inTable('system_notifications')
    table.integer('actor_user_id').unsigned().notNullable()
    table.integer('professional_id').unsigned().notNullable()
    table.string('request_key', 36).notNullable()
    table.string('branch_id', 64).notNullable()
    table.string('schedule_id', 120).notNullable()
    table.string('schedule_name', 180).nullable()
    table.string('professional_name', 180).notNullable()
    table.json('details').notNullable()
    table.string('status', 24).notNullable().defaultTo('PENDING')
    table.integer('plan_id').unsigned().nullable().unique().references('id').inTable('whatsapp_schedule_block_plans')
    table.integer('approved_by').unsigned().nullable()
    table.timestamp('approved_at').nullable()
    table.timestamp('created_at').notNullable().defaultTo(db.fn.now())
    table.unique(['actor_user_id', 'request_key'])
    table.index(['actor_user_id', 'professional_id', 'id'])
  })
}

exports.down = async () => {} // Keep request and approval history on code rollback.
