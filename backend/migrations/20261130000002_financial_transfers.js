exports.config = { transaction: false }

exports.up = async db => {
  if (!(await db.schema.hasColumn('guide_processes', 'referring_physiotherapist_id'))) {
    await db.schema.alterTable('guide_processes', table => {
      table.integer('referring_physiotherapist_id').unsigned().nullable().references('id').inTable('professionals')
    })
  }
  if (!(await db.schema.hasTable('insurance_transfer_rates'))) {
    await db.schema.createTable('insurance_transfer_rates', table => {
      table.increments('id').primary()
      table.integer('insurance_procedure_id').unsigned().notNullable().references('id').inTable('insurance_procedures')
      table.date('effective_from').notNullable()
      table.integer('amount_cents').unsigned().notNullable()
      table.integer('regular_bps').unsigned().notNullable()
      table.integer('indication_bps').unsigned().notNullable()
      table.integer('revision').unsigned().notNullable().defaultTo(1)
      table.integer('updated_by').unsigned().notNullable().references('id').inTable('users')
      table.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
      table.unique(['insurance_procedure_id', 'effective_from'], 'insurance_transfer_rate_effective')
    })
  }
  if (!(await db.schema.hasTable('financial_transfer_settings'))) {
    await db.schema.createTable('financial_transfer_settings', table => {
      table.integer('id').unsigned().primary()
      table.string('origin', 20).notNullable()
    })
  }
  await db('financial_transfer_settings').insert({ id: 1, origin: 'ATTENDANCE' }).onConflict('id').ignore()
}

// Preserve agreed rates and treatment referrals during a rollback of application code.
exports.down = async () => {}
