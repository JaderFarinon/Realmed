exports.up = async db => {
  if (!await db.schema.hasColumn('financial_transfer_settings', 'allow_multiple_per_month')) {
    await db.schema.alterTable('financial_transfer_settings', table => {
      table.boolean('allow_multiple_per_month').notNullable().defaultTo(true)
    })
  }
}

exports.down = async () => {} // Preserve the saved preference during application rollbacks.
