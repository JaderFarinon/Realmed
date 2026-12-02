exports.up = async db => {
  await db.schema.createTable('parameter_rule_locks', table => {
    table.string('module', 24).primary()
  })
  await db('parameter_rule_locks').insert(['whatsapp', 'evaluation', 'physio', 'treatments', 'transfers'].map(module => ({ module })))
  await db.schema.createTable('parameter_rules', table => {
    table.increments('id')
    table.string('branch_id', 64).notNullable()
    table.string('module', 24).notNullable()
    table.string('name', 100).notNullable()
    table.string('place_id', 120).nullable()
    table.json('professional_ids').notNullable()
    table.date('starts_on').notNullable()
    table.date('ends_on').nullable()
    table.json('parameters').notNullable()
    table.integer('revision').unsigned().notNullable()
    table.integer('updated_by').unsigned().notNullable()
    table.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    table.index(['branch_id', 'module', 'starts_on', 'ends_on'])
  })
  await db.schema.createTable('parameter_rule_history', table => {
    table.bigIncrements('id')
    table.integer('rule_id').unsigned().notNullable().references('id').inTable('parameter_rules')
    table.integer('actor_id').unsigned().notNullable()
    table.integer('revision').unsigned().notNullable()
    table.json('rule').notNullable()
    table.timestamp('created_at').notNullable().defaultTo(db.fn.now())
    table.unique(['rule_id', 'revision'])
  })
}

exports.down = async () => {} // Preserve scheduled rules and their revisions during a code rollback.
