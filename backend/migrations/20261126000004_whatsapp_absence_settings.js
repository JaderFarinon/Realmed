exports.up=async db=>{
 await db.schema.alterTable('whatsapp_integration_settings',t=>{
  t.integer('absence_minimum_misses').unsigned().notNullable().defaultTo(3)
  t.integer('absence_response_waiting_hours').unsigned().notNullable().defaultTo(48)
 })
 await db.schema.alterTable('whatsapp_absence_batches',t=>t.integer('settings_revision').unsigned().nullable())
}
exports.down=async db=>{
 await db.schema.alterTable('whatsapp_absence_batches',t=>t.dropColumn('settings_revision'))
 await db.schema.alterTable('whatsapp_integration_settings',t=>{t.dropColumn('absence_minimum_misses');t.dropColumn('absence_response_waiting_hours')})
}
