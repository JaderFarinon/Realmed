const columns = ['require_consultation_guide', 'require_physiotherapy_guide', 'require_electrostimulation_guide']

exports.up = async db => {
  const missing = []
  for (const column of columns) if (!(await db.schema.hasColumn('insurance_providers', column))) missing.push(column)
  if (missing.length) await db.schema.alterTable('insurance_providers', table => {
    for (const column of missing) table.boolean(column).notNullable().defaultTo(true)
  })
}

exports.down = async () => {} // Keep insurer choices during application rollback.
