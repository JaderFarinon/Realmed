exports.up = async (db) => {
  if (!(await db.schema.hasColumn('insurance_procedures', 'authorization_recommended_days')))
    await db.schema.alterTable('insurance_procedures', table => {
      table.integer('authorization_recommended_days').unsigned().nullable()
      table.integer('authorization_max_days').unsigned().nullable()
    })
}

exports.down = async (db) => {
  if (await db.schema.hasColumn('insurance_procedures', 'authorization_recommended_days'))
    await db.schema.alterTable('insurance_procedures', table => {
      table.dropColumns('authorization_recommended_days', 'authorization_max_days')
    })
}
