exports.up = async db => {
  if (!(await db.schema.hasTable('reception_audit_days'))) await db.schema.createTable('reception_audit_days', t => {
    t.string('branch_id', 64).notNullable()
    t.date('service_date').notNullable()
    t.dateTime('collected_at', { precision: 3 })
    t.dateTime('retry_at')
    t.string('error_code', 80)
    t.primary(['branch_id', 'service_date'])
  })
  if (!(await db.schema.hasTable('reception_audit_appointments'))) await db.schema.createTable('reception_audit_appointments', t => {
    t.string('branch_id', 64).notNullable()
    t.string('appointment_id', 32).notNullable()
    t.string('patient_id', 32).notNullable()
    t.date('service_date').notNullable()
    t.string('status', 40).notNullable()
    t.json('snapshot').notNullable()
    t.primary(['branch_id', 'appointment_id'])
    t.index(['branch_id', 'service_date', 'status'], 'reception_audit_day_status')
    t.index(['branch_id', 'patient_id', 'service_date'], 'reception_audit_patient_day')
  })
  if (!(await db.schema.hasTable('reception_audit_guide_links'))) await db.schema.createTable('reception_audit_guide_links', t => {
    t.string('branch_id', 64).notNullable()
    t.string('bundle_id', 32).notNullable()
    t.integer('process_id').unsigned().notNullable().references('id').inTable('guide_processes').onDelete('CASCADE')
    t.integer('linked_by').unsigned().notNullable()
    t.dateTime('linked_at').notNullable()
    t.primary(['branch_id', 'bundle_id'])
    t.unique(['branch_id', 'process_id'], 'reception_audit_guide_unique')
  })
  if (!(await db.schema.hasTable('reception_audit_proposals'))) await db.schema.createTable('reception_audit_proposals', t => {
    t.string('id', 36).primary()
    t.string('branch_id', 64).notNullable()
    t.integer('actor_id').unsigned().notNullable()
    t.json('snapshot').notNullable()
    t.dateTime('expires_at').notNullable().index()
    t.string('execution_state', 16).notNullable().defaultTo('READY')
    t.dateTime('started_at')
    t.json('execution_result')
  })
}

exports.down = async db => {
  for (const table of ['reception_audit_proposals', 'reception_audit_guide_links', 'reception_audit_appointments', 'reception_audit_days']) {
    await db.schema.dropTableIfExists(table)
  }
}
