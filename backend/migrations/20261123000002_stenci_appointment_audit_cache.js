exports.up = async db => {
  if (await db.schema.hasTable('stenci_appointment_audit_cache')) return
  await db.schema.createTable('stenci_appointment_audit_cache', table => {
    table.string('branch_id', 80).notNullable()
    table.string('appointment_id', 100).notNullable()
    table.json('events').notNullable()
    table.timestamp('collected_at', { precision: 3 }).notNullable()
    table.primary(['branch_id', 'appointment_id'])
    table.index(['branch_id', 'collected_at'])
  })
}

exports.down = db => db.schema.dropTableIfExists('stenci_appointment_audit_cache')
