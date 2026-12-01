exports.config = { transaction: false }

exports.up = async db => {
  if (!await db.schema.hasColumn('physio_evolutions', 'guide_process_id')) {
    await db.raw(`ALTER TABLE physio_evolutions
      ADD COLUMN guide_process_id INT UNSIGNED NULL,
      ADD COLUMN guide_process_scope INT UNSIGNED AS (COALESCE(guide_process_id, 0)) STORED,
      ADD CONSTRAINT physio_evolutions_treatment_fk FOREIGN KEY (guide_process_id) REFERENCES guide_processes(id),
      ADD UNIQUE INDEX physio_evolution_treatment_uq (branch_id, appointment_external_id, guide_process_scope),
      DROP INDEX physio_evolution_appointment_uq`)
  }
}

// Preserve the treatment links and the finalized records if the application is rolled back.
exports.down = async () => {}
