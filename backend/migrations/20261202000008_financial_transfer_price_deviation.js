exports.up = async db => {
  if (!await db.schema.hasColumn('financial_transfer_settings', 'price_deviation_percent')) {
    await db.schema.alterTable('financial_transfer_settings', table => {
      table.tinyint('price_deviation_percent').unsigned().notNullable().defaultTo(20)
    })
  }
}

exports.down = async () => {} // Preserve the configured tolerance on rollback.
