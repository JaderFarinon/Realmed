exports.up = async (knex) => {
  if (!(await knex.schema.hasColumn('guide_processes', 'legacy_continuation'))) {
    await knex.schema.alterTable('guide_processes', (table) => {
      table.boolean('legacy_continuation').notNullable().defaultTo(false)
    })
  }
}

// Preserve the clinical classification if an application rollback is needed.
exports.down = async () => {}
