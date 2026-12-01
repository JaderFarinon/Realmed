exports.up = async db => {
  if (!(await db.schema.hasTable('treatment_settings'))) {
    await db.schema.createTable('treatment_settings', table => {
      table.integer('id').unsigned().primary()
      table.boolean('validate_authorization_date_order').notNullable().defaultTo(true)
      table.integer('revision').unsigned().notNullable().defaultTo(0)
      table.integer('updated_by').unsigned().nullable()
      table.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    })
  }
  await db('treatment_settings').insert({ id: 1 }).onConflict('id').ignore()
}

exports.down = async () => {} // Preserve the chosen configuration on a code rollback.
