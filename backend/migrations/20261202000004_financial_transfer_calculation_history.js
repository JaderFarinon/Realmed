exports.config = { transaction: false }

exports.up = async db => {
  if (!await db.schema.hasColumn('financial_transfer_line_history', 'calculation_changes')) {
    await db.schema.alterTable('financial_transfer_line_history', table => {
      table.json('calculation_changes').nullable()
    })
  }
}

exports.down = async () => {} // Keep the audit trail on rollback.
