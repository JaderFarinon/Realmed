exports.up = async function (db) {
  if (!(await db.schema.hasColumn('billing_stenci_appointments', 'is_fit_in'))) {
    await db.schema.alterTable('billing_stenci_appointments', table => {
      table.boolean('is_fit_in').notNullable().defaultTo(false)
    })
  }

  if (!(await db.schema.hasTable('billing_stenci_schedule_capacity'))) {
    await db.schema.createTable('billing_stenci_schedule_capacity', table => {
      table.string('branch_id', 64).notNullable()
      table.date('service_date').notNullable()
      table.string('schedule_id', 64).notNullable()
      table.string('schedule_name', 180).notNullable()
      table.json('slots').notNullable()
      table.dateTime('collected_at').notNullable()
      table.primary(['branch_id', 'service_date', 'schedule_id'])
      table.index(['branch_id', 'service_date'], 'audit_capacity_day')
    })
  }

  await db('billing_collection_days')
    .whereNotNull('last_success_at')
    .whereNot('status', 'RUNNING')
    .update({ status: 'QUEUED', retry_at: null })
}

exports.down = async function (db) {
  await db.schema.dropTableIfExists('billing_stenci_schedule_capacity')
  if (await db.schema.hasColumn('billing_stenci_appointments', 'is_fit_in')) {
    await db.schema.alterTable('billing_stenci_appointments', table => table.dropColumn('is_fit_in'))
  }
}
