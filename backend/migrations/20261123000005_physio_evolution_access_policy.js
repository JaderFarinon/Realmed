exports.config = { transaction: false }

exports.up = async db => {
  if (!(await db.schema.hasTable('physio_mode_config'))) {
    await db.schema.createTable('physio_mode_config', table => {
      table.integer('id').primary()
      table.string('evolution_access_policy', 40).notNullable().defaultTo('CURRENT_SESSION')
      table.integer('revision').notNullable().defaultTo(0)
      table.integer('updated_by').unsigned().nullable()
      table.timestamp('updated_at').defaultTo(db.fn.now())
    })
    await db('physio_mode_config').insert({ id: 1, evolution_access_policy: 'CURRENT_SESSION' })
  }
  if (!(await db.schema.hasTable('physio_mode_config_audit'))) {
    await db.schema.createTable('physio_mode_config_audit', table => {
      table.increments('id')
      table.integer('actor_id').unsigned().notNullable()
      table.integer('revision').notNullable()
      table.string('evolution_access_policy', 40).notNullable()
      table.timestamp('created_at').defaultTo(db.fn.now())
    })
  }
}

// Preserve the selected clinical access rule and its audit trail on code rollback.
exports.down = async () => {}
