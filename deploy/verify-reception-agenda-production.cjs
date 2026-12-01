// Read-only production smoke. Run from the active release on the Realmed host.
// Stop before accessing the database if the correction gate is enabled.
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const fromBackend = module => require(path.join(root, 'backend/node_modules', module))
const { parse } = fromBackend('dotenv')
const fs = require('node:fs')
const env = parse(fs.readFileSync('/qyvia/realmed/shared/backend.env'))
assert.equal(env.DB_NAME, 'realmed')
assert.notEqual(env.STENCI_RECEPTION_AUDIT_APPLY_ENABLED, 'true')
assert.notEqual(process.env.STENCI_RECEPTION_AUDIT_APPLY_ENABLED, 'true')
const config = require('../integrations/stenci/config').getStenciConfig({ ...process.env, ...env })
assert.ok(config.branchId)
if (env.STENCI_RECEPTION_AUDIT_FUTURE_DAYS) process.env.STENCI_RECEPTION_AUDIT_FUTURE_DAYS = env.STENCI_RECEPTION_AUDIT_FUTURE_DAYS
const db = fromBackend('knex')({
  client: 'mysql2', connection: { host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME },
  migrations: { directory: path.join(root, 'backend/migrations') },
})

async function verify() {
  const branchId = config.branchId
  try {
    const summary = await db.transaction(async trx => {
      const { report } = require('../backend/services/receptionAudit')
      const result = await report(trx, branchId)
      const alerts = Object.fromEntries(['ABSENCE', 'BALANCE', 'PAST', 'REVIEW'].map(type => [type, result.alerts.filter(row => row.type === type).length]))
      const actions = Object.fromEntries(['CANCEL', 'REPLACE', 'EXCESS', 'STATUS', 'GUIDE'].map(type => [type, result.alerts.filter(row => row.action === type).length]))
      const notices = result.alerts.filter(row => row.type === 'ABSENCE' && row.contact?.sentAt).length
      const { count: appointments } = await trx('reception_audit_appointments').where({ branch_id: branchId }).count({ count: '*' }).first()
      const { count: proposals } = await trx('reception_audit_proposals').where({ branch_id: branchId }).count({ count: '*' }).first()
      const { count: operations } = await trx('whatsapp_stenci_operations').where({ branch_id: branchId })
        .where(query => query.where('kind', 'like', 'RECEPTION_%').orWhere('operation_key', 'like', 'reception:%')).count({ count: '*' }).first()
      assert.equal(Number(proposals), 0, 'A production correction proposal already exists')
      assert.equal(Number(operations), 0, 'A production reception operation already exists')
      return { coverage: result.coverage, configuration: result.configuration, patients: result.patients, appointments: Number(appointments),
        alerts, notices, actions, proposals: Number(proposals), operations: Number(operations) }
    }, { readOnly: true })
    const [, pending] = await db.migrate.list()
    assert.equal(pending.length, 0)
    console.log(JSON.stringify({ ...summary, pendingMigrations: pending.length, applicationEnabled: false }))
  } finally { await db.destroy() }
}
verify().catch(error => { console.error(error.code || error.name); process.exitCode = 1 })
