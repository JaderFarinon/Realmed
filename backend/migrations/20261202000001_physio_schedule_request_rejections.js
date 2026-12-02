exports.up = async db => {
  if (!await db.schema.hasTable('physio_schedule_requests')) return
  const hasRejectedBy = await db.schema.hasColumn('physio_schedule_requests', 'rejected_by')
  const hasRejectedAt = await db.schema.hasColumn('physio_schedule_requests', 'rejected_at')
  if (!hasRejectedBy || !hasRejectedAt) {
    await db.schema.alterTable('physio_schedule_requests', table => {
      if (!hasRejectedBy) table.integer('rejected_by').unsigned().nullable()
      if (!hasRejectedAt) table.timestamp('rejected_at').nullable()
    })
  }
}

exports.down = async () => {} // Preserve the administrative decision history on code rollback.
