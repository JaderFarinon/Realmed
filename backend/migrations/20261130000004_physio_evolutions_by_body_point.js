exports.config = { transaction: false }

exports.up = async db => {
  if (!(await db.schema.hasColumn('physio_evolutions', 'body_point_key'))) {
    await db.raw(`ALTER TABLE physio_evolutions
      ADD COLUMN body_point_key VARCHAR(64) NOT NULL DEFAULT '',
      ADD COLUMN body_point_label VARCHAR(80) NULL,
      ADD UNIQUE INDEX physio_evolution_body_point_uq
        (branch_id, appointment_external_id, guide_process_scope, body_point_key),
      DROP INDEX physio_evolution_treatment_uq`)
  }
}

// Keep the original focus and receipts of finalized evolutions during code rollback.
exports.down = async () => {}
