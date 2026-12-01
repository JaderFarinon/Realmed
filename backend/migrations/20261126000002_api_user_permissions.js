exports.up = async db => {
  if (!(await db.schema.hasTable('api_user_access'))) {
    await db.schema.createTable('api_user_access', t => {
      t.integer('user_id').unsigned().primary().references('id').inTable('users')
      t.integer('revision').unsigned().notNullable().defaultTo(1)
      t.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    })
  }
  if (!(await db.schema.hasTable('api_user_endpoint_permissions'))) {
    await db.schema.createTable('api_user_endpoint_permissions', t => {
      t.integer('user_id').unsigned().notNullable().references('id').inTable('users')
      t.string('endpoint_key', 191).notNullable()
      t.primary(['user_id', 'endpoint_key'])
    })
  }
}
// A code rollback must preserve accounts and grants; revoke through the administration screen.
exports.down = async () => {}
