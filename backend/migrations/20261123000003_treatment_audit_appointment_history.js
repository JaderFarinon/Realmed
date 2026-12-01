exports.up = async db => {
  const tableName = 'stenci_patient_appointment_history_cache'
  const indexName = 'st_patient_history_collected'
  if (!(await db.schema.hasTable(tableName)))
    await db.schema.createTable(tableName, table => {
      table.string('branch_id', 80).notNullable()
      table.string('patient_id', 100).notNullable()
      table.json('items').notNullable()
      table.timestamp('collected_at', { precision: 3 }).notNullable()
      table.primary(['branch_id', 'patient_id'])
      table.index(['branch_id', 'collected_at'], indexName)
    })
  const [indexes] = await db.raw(
    'SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [tableName, indexName],
  )
  if (!indexes.length)
    await db.schema.alterTable(tableName, table => table.index(['branch_id', 'collected_at'], indexName))
}

exports.down = db => db.schema.dropTableIfExists('stenci_patient_appointment_history_cache')
