exports.up = async function (db) {
  await db.schema.createTable('whatsapp_service_mappings', table => {
    table.increments('id')
    table.string('branch_id', 64).notNullable()
    table.string('schedule_id', 64).notNullable()
    table.string('schedule_name', 180).nullable()
    table.string('modality', 24).notNullable()
    table.boolean('active').notNullable().defaultTo(true)
    table.integer('revision').unsigned().notNullable().defaultTo(1)
    table.integer('updated_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
    table.timestamp('created_at').notNullable().defaultTo(db.fn.now())
    table.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    table.unique(['branch_id', 'schedule_id'], 'wa_service_mapping_schedule')
    table.index(['branch_id', 'modality', 'active'], 'wa_service_mapping_modality')
  })
}

exports.down = async function (db) {
  await db.schema.dropTableIfExists('whatsapp_service_mappings')
}
