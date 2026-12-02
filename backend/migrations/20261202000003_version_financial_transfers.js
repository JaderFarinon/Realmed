exports.config = { transaction: false }

exports.up = async db => {
  if (!await db.schema.hasColumn('financial_transfer_months', 'version')) {
    await db.schema.alterTable('financial_transfer_months', table => {
      table.string('version', 2).notNullable().defaultTo('V2')
      table.json('legacy_summary').nullable()
    })
  }
  if (!await db.schema.hasColumn('financial_transfer_lines', 'version')) {
    await db.schema.alterTable('financial_transfer_lines', table => {
      table.string('version', 2).notNullable().defaultTo('V2')
    })
  }
  const indexes = async table => (await db.raw('SHOW INDEX FROM ??', [table]))[0].map(row => row.Key_name)
  if (!(await indexes('financial_transfer_months')).includes('financial_transfer_version_month')) {
    await db.schema.alterTable('financial_transfer_months', table => {
      table.unique(['branch_id', 'version', 'reference_month'], 'financial_transfer_version_month')
      table.dropUnique(['branch_id', 'reference_month'])
    })
  }
  if (!(await indexes('financial_transfer_lines')).includes('financial_transfer_version_item')) {
    await db.schema.alterTable('financial_transfer_lines', table => {
      table.unique(['branch_id', 'version', 'professional_id', 'appointment_id'], 'financial_transfer_version_item')
      table.dropUnique(['branch_id', 'professional_id', 'appointment_id'], 'financial_transfer_attendance_once')
    })
  }
  await db.schema.alterTable('financial_transfer_lines', table => {
    table.bigInteger('original_cents').nullable().alter()
    table.bigInteger('amount_cents').nullable().alter()
  })
  await db.schema.alterTable('financial_transfer_line_history', table => {
    table.bigInteger('before_cents').nullable().alter()
    table.bigInteger('after_cents').nullable().alter()
  })
  if (!await db.schema.hasTable('insurance_transfer_v1_periods')) {
    await db.schema.createTable('insurance_transfer_v1_periods', table => {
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
}

exports.down = async () => {} // Preserve both versions and their reports.
