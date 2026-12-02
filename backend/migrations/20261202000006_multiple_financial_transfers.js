exports.config = { transaction: false }

exports.up = async db => {
  const months = 'financial_transfer_months', lines = 'financial_transfer_lines'
  const indexes = async table => (await db.raw('SHOW INDEX FROM ??', [table]))[0].map(row => row.Key_name)
  if (!await db.schema.hasColumn(months, 'label')) {
    await db.schema.alterTable(months, table => {
      table.string('label', 100).nullable()
      table.integer('revision').unsigned().notNullable().defaultTo(1)
    })
  }
  const monthIndexes = await indexes(months)
  if (!monthIndexes.includes('financial_transfer_month_lookup')) {
    await db.schema.alterTable(months, table => table.index(['branch_id', 'version', 'reference_month'], 'financial_transfer_month_lookup'))
  }
  if (monthIndexes.includes('financial_transfer_version_month')) {
    await db.schema.alterTable(months, table => table.dropUnique([], 'financial_transfer_version_month'))
  }
  if (!await db.schema.hasColumn(lines, 'reservation')) {
    await db.schema.alterTable(lines, table => table.tinyint('reservation').unsigned().nullable().defaultTo(1))
  }
  const lineIndexes = await indexes(lines)
  if (!lineIndexes.includes('financial_transfer_item_reservation')) {
    await db.schema.alterTable(lines, table => {
      table.unique(['branch_id', 'version', 'professional_id', 'appointment_id', 'reservation'], 'financial_transfer_item_reservation')
    })
  }
  if (lineIndexes.includes('financial_transfer_version_item')) {
    await db.schema.alterTable(lines, table => table.dropUnique([], 'financial_transfer_version_item'))
  }
  if (!await db.schema.hasColumn('financial_transfer_line_history', 'from_run_id')) {
    await db.schema.alterTable('financial_transfer_line_history', table => {
      table.integer('from_run_id').unsigned().nullable()
      table.integer('to_run_id').unsigned().nullable()
    })
  }
}

exports.down = async () => {} // Preserve multiple saved runs, revisions and released allocations.
