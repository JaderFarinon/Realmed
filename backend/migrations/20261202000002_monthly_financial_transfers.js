exports.config = { transaction: false }

exports.up = async db => {
  if (!await db.schema.hasTable('insurance_transfer_periods')) {
    await db.schema.createTable('insurance_transfer_periods', table => {
      table.integer('insurance_provider_id').unsigned().primary().references('id').inTable('insurance_providers')
      table.tinyint('start_offset').notNullable()
      table.tinyint('start_day').unsigned().nullable()
      table.tinyint('end_offset').notNullable()
      table.tinyint('end_day').unsigned().nullable()
      table.integer('revision').unsigned().notNullable()
      table.integer('updated_by').unsigned().notNullable()
      table.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    })
  }
  if (!await db.schema.hasTable('financial_transfer_months')) {
    await db.schema.createTable('financial_transfer_months', table => {
      table.increments('id')
      table.string('branch_id', 64).notNullable()
      table.string('reference_month', 7).notNullable()
      table.string('origin', 20).notNullable()
      table.json('coverage').notNullable()
      table.json('professionals').notNullable()
      table.integer('created_by').unsigned().notNullable()
      table.timestamp('created_at').notNullable().defaultTo(db.fn.now())
      table.unique(['branch_id', 'reference_month'])
    })
  }
  if (!await db.schema.hasTable('financial_transfer_lines')) {
    await db.schema.createTable('financial_transfer_lines', table => {
      table.increments('id')
      table.integer('month_id').unsigned().notNullable().references('id').inTable('financial_transfer_months')
      table.string('branch_id', 64).notNullable()
      table.integer('professional_id').unsigned().notNullable()
      table.string('professional_name', 255).notNullable()
      table.string('appointment_id', 120).notNullable()
      table.date('attendance_date').notNullable()
      table.json('snapshot').notNullable()
      table.bigInteger('original_cents').unsigned().nullable()
      table.bigInteger('amount_cents').unsigned().nullable()
      table.integer('revision').unsigned().notNullable().defaultTo(1)
      table.timestamp('deleted_at').nullable()
      table.unique(['branch_id', 'professional_id', 'appointment_id'], 'financial_transfer_attendance_once')
      table.index(['month_id', 'professional_id', 'deleted_at', 'attendance_date'], 'financial_transfer_month_professional')
    })
  }
  if (!await db.schema.hasTable('financial_transfer_line_history')) {
    await db.schema.createTable('financial_transfer_line_history', table => {
      table.increments('id')
      table.integer('line_id').unsigned().notNullable().references('id').inTable('financial_transfer_lines')
      table.string('event', 24).notNullable()
      table.bigInteger('before_cents').unsigned().nullable()
      table.bigInteger('after_cents').unsigned().nullable()
      table.string('from_month', 7).notNullable()
      table.string('to_month', 7).nullable()
      table.integer('actor_id').unsigned().notNullable()
      table.timestamp('created_at').notNullable().defaultTo(db.fn.now())
      table.index(['line_id', 'id'])
    })
  }
}

// Preserve generated months, negotiated periods and audit history when reverting application code.
exports.down = async () => {}
