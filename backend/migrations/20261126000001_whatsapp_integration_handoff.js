exports.up = async function (db) {
  await db.schema.createTable('whatsapp_integration_settings', t => {
    t.string('branch_id', 64).primary()
    t.boolean('conversion_enabled').notNullable().defaultTo(false)
    t.integer('conversion_waiting_days').unsigned().notNullable().defaultTo(7)
    t.integer('conversion_lookback_days').unsigned().notNullable().defaultTo(90)
    t.integer('revision').unsigned().notNullable().defaultTo(1)
    t.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
  })
  await db.schema.createTable('whatsapp_locations', t => {
    t.increments('id')
    t.string('branch_id', 64).notNullable()
    t.string('place_id', 120).notNullable()
    t.string('name', 180).notNullable()
    t.string('address', 500).nullable()
    t.integer('revision').unsigned().notNullable().defaultTo(1)
    t.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    t.unique(['branch_id', 'place_id'], 'wa_location_branch_place')
  })
  // Explicit places in the supplied Stenci HAR; addresses were not returned.
  await db('whatsapp_locations').insert([
    { branch_id: '5ef4aeba8b64ba627e46a8b9', place_id: '6aa1a18511ac148252e35947', name: 'Realmed Matriz' },
    { branch_id: '5ef4aeba8b64ba627e46a8b9', place_id: '6aa1a18f8f88e01de312c96f', name: 'Realmed Tatuquara' },
    { branch_id: '5ef4aeba8b64ba627e46a8b9', place_id: '6aa1a197569dc4933af222f0', name: 'Realmed Hauer' },
  ])
  await db.schema.createTable('whatsapp_absence_contacts', t => {
    t.bigIncrements('id')
    t.integer('case_id').unsigned().notNullable().references('id').inTable('whatsapp_absence_cases').onDelete('CASCADE')
    t.string('external_event_id', 160).notNullable()
    t.dateTime('sent_at').notNullable()
    t.timestamp('created_at').notNullable().defaultTo(db.fn.now())
    t.unique(['case_id', 'external_event_id'], 'wa_abs_contact_event')
  })
}
exports.down = async function (db) {
  await db.schema.dropTableIfExists('whatsapp_absence_contacts')
  await db.schema.dropTableIfExists('whatsapp_locations')
  await db.schema.dropTableIfExists('whatsapp_integration_settings')
}
