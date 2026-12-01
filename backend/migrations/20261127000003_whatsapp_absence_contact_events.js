exports.up = async db => {
  if (!await db.schema.hasTable('whatsapp_absence_contact_events')) await db.schema.createTable('whatsapp_absence_contact_events', t => {
    t.bigIncrements('id'); t.string('branch_id',64).notNullable(); t.integer('case_id').unsigned().notNullable().references('id').inTable('whatsapp_absence_cases')
    t.string('external_event_id',160).notNullable(); t.string('event',30).notNullable(); t.dateTime('occurred_at',{precision:3}).notNullable()
    t.string('message_id',160); t.string('error_code',120); t.string('digest',64).notNullable(); t.timestamp('created_at').defaultTo(db.fn.now())
    t.unique(['branch_id','external_event_id'],'wa_contact_event_unique'); t.index(['case_id','occurred_at'],'wa_contact_case_time')
  })
  if (!await db.schema.hasTable('whatsapp_pause_settings')) await db.schema.createTable('whatsapp_pause_settings', t => {
    t.string('branch_id',64).primary(); t.boolean('enabled').notNullable().defaultTo(false); t.string('webhook_url',1000); t.text('secret_envelope')
    t.integer('revision').unsigned().notNullable().defaultTo(0); t.timestamp('updated_at').defaultTo(db.fn.now())
  })
  if (!await db.schema.hasTable('whatsapp_patient_notifications')) await db.schema.createTable('whatsapp_patient_notifications', t => {
    t.string('event_id',36).primary(); t.string('branch_id',64).notNullable(); t.string('proposal_id',36).notNullable().unique()
    t.integer('case_id').unsigned().references('id').inTable('whatsapp_absence_cases'); t.string('patient_id',32).notNullable(); t.string('bundle_id',32).notNullable()
    t.string('status',32).notNullable().defaultTo('WAITING_CONFIGURATION'); t.json('payload').notNullable(); t.string('claim_token',36); t.dateTime('claim_until')
    t.integer('attempts').unsigned().notNullable().defaultTo(0); t.dateTime('retry_at'); t.string('error_code',120); t.dateTime('accepted_at'); t.dateTime('sent_at'); t.dateTime('delivered_at'); t.dateTime('read_at'); t.dateTime('failed_at')
    t.timestamp('created_at').notNullable().defaultTo(db.fn.now()); t.timestamp('updated_at').notNullable().defaultTo(db.fn.now())
    t.index(['branch_id','patient_id'],'wa_notification_patient'); t.index(['status','retry_at'],'wa_notification_queue')
  })
  if (!await db.schema.hasTable('whatsapp_notification_events')) await db.schema.createTable('whatsapp_notification_events', t => {
    t.bigIncrements('id'); t.string('branch_id',64).notNullable(); t.string('notification_id',36).notNullable().references('event_id').inTable('whatsapp_patient_notifications')
    t.string('external_event_id',160).notNullable(); t.string('event',30).notNullable(); t.dateTime('occurred_at',{precision:3}).notNullable(); t.string('error_code',120); t.string('digest',64).notNullable(); t.timestamp('created_at').defaultTo(db.fn.now())
    t.unique(['branch_id','external_event_id'],'wa_notification_event_unique')
  })
}
// Preserve operational receipts, deduplication and contact history in a code rollback.
exports.down = async () => {}
