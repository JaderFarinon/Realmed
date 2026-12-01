// Integration with a disposable local MySQL database and synthetic Stenci snapshots.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const dependency = name => require(path.join(root, 'backend/node_modules', name))
const transfers = require('../backend/services/financialTransfers')

async function main() {
  const env = dependency('dotenv').parse(fs.readFileSync(path.join(root, 'backend/.env')))
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(env.DB_HOST))
  const connection = { host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER, password: env.DB_PASS }
  const name = 'realmed_verify_transfers_' + randomBytes(8).toString('hex')
  const admin = await dependency('mysql2/promise').createConnection(connection)
  let db, created = false
  try {
    await admin.query('CREATE DATABASE ??', [name])
    created = true
    db = dependency('knex')({ client: 'mysql2', connection: { ...connection, database: name } })
    for (const file of ['001_create_people', '002_create_users', '20260915000002_create_guide_center', '20260915000007_add_stenci_insurance_ids',
      '20260916000002_add_stenci_treatment_catalog_ids', '20261019000001_create_procedure_code_rules', '20261019000004_insurance_procedures',
      '20261027000014_guide_continuity', '20261104000001_soft_delete_guide_processes', '20261119000001_physio_evolutions',
      '20261127000002_reception_agenda_audit', '20261130000002_financial_transfers', '20261130000003_physio_evolutions_by_treatment']) {
      await require(`../backend/migrations/${file}`).up(db)
    }
    const [person] = await db('people').insert({ cpf: '00000000000', full_name: 'Pessoa fictícia', email: 'test@example.invalid' })
    const [actor] = await db('users').insert({ person_id: person, username: 'teste', password: 'fictício' })
    const [executor] = await db('professionals').insert({ full_name: 'Fisio executor', type: 'PHYSIOTHERAPIST', council: 'CREFITO',
      council_number: '1111', state: 'PR', external_source: 'STENCI', external_id: '1'.repeat(24) })
    const [referrer] = await db('professionals').insert({ full_name: 'Fisio indicador', type: 'PHYSIOTHERAPIST', council: 'CREFITO',
      council_number: '2222', state: 'PR', external_source: 'STENCI', external_id: '2'.repeat(24) })
    const insuranceExternalId = 'a'.repeat(24), scheduleId = 'b'.repeat(24), branchId = 'unit-test'
    const [insurer] = await db('insurance_providers').insert({ name: 'Convênio teste', external_source: 'STENCI', external_id: insuranceExternalId })
    const [procedure] = await db('procedures').insert({ code: '20103492', description: 'Sessão de teste', type: 'PHYSIOTHERAPY' })
    const [link] = await db('insurance_procedures').insert({ insurance_provider_id: insurer, procedure_id: procedure, description: 'Sessão negociada' })
    const rate = { effective_from: '2026-11-01', amount_cents: 10000, regular_bps: 4000, indication_bps: 1000, revision: 0 }
    await transfers.saveRate(db, insurer, link, rate, actor)
    await assert.rejects(() => transfers.saveRate(db, insurer, link, rate, actor), { status: 409 })
    await assert.rejects(() => transfers.saveRate(db, insurer, link, { ...rate, indication_bps: 10001 }, actor), { status: 422 })
    await transfers.saveRate(db, insurer, link, { ...rate, effective_from: '2026-12-01', amount_cents: 50000 }, actor)
    assert.equal((await transfers.listRates(db, insurer)).items[0].rates.length, 2)
    assert.deepEqual(await transfers.getSettings(db), { origin: 'ATTENDANCE' })
    await assert.rejects(() => transfers.saveSettings(db, { origin: 'BILLING' }), { status: 422 })
    await assert.rejects(() => transfers.saveSettings(db, { origin: 'RECEIPT' }), { status: 422 })

    const date = '2026-11-20'
    async function seed(n, indication, { finished = true, snapshotStatus = 'finished', omitQuantity = false } = {}) {
      const patientExternalId = n.toString(16).padStart(24, '0'), appointmentId = (20 + n).toString(16).padStart(24, '0')
      const [patient] = await db('patients').insert({ full_name: `Paciente teste ${n}`, birth_date: '1990-01-01', phone: '0000000000',
        external_source: 'STENCI', external_id: patientExternalId })
      const [patientInsurance] = await db('patient_insurances').insert({ patient_id: patient, insurance_provider_id: insurer, card_number: String(n) })
      await db('guide_processes').insert({ patient_id: patient, patient_insurance_id: patientInsurance, physiotherapist_id: executor,
        referring_physiotherapist_id: indication, assessment_date: '2026-11-10', expected_start_date: '2026-11-11',
        requested_sessions: 10, created_by: actor })
      const snapshot = { id: appointmentId, date, patientId: patientExternalId, patientName: `Paciente teste ${n}`, insuranceId: insuranceExternalId, insuranceName: 'Convênio teste',
        professionalId: '1'.repeat(24), scheduleId, physio: true, startAt: `${date}T10:0${n}`, procedureItems: [{ code: '20103492', quantity: 2 }] }
      if (omitQuantity) delete snapshot.procedureItems
      await db('reception_audit_appointments').insert({ branch_id: branchId, appointment_id: appointmentId, patient_id: patientExternalId,
        service_date: date, status: snapshotStatus, snapshot: JSON.stringify(snapshot) })
      if (finished) await db('physio_evolutions').insert({ branch_id: branchId, appointment_external_id: appointmentId,
        patient_external_id: patientExternalId, schedule_external_id: scheduleId, professional_id: executor, created_by: actor,
        stenci_record_id: appointmentId, state: 'FINISHED', content_hash: 'test', service_date: date, finalized_at: db.fn.now() })
      return appointmentId
    }
    const different = await seed(1, referrer)
    const primary = await db('physio_evolutions').where({ appointment_external_id: different }).first()
    const linkedTreatment = await db('guide_processes as g').join('patients as p', 'g.patient_id', 'p.id')
      .where('p.external_id', primary.patient_external_id).first('g.id')
    const { id: _id, guide_process_scope: _scope, ...secondary } = primary
    await db('physio_evolutions').insert({ ...secondary, guide_process_id: linkedTreatment.id, stenci_record_id: 'separate-note' })
    const same = await seed(2, executor)
    const pending = await seed(3, referrer, { finished: false })
    const missingQuantity = await seed(4, null, { omitQuantity: true })
    await seed(5, referrer, { snapshotStatus: 'scheduled' })
    await db('reception_audit_days').insert({ branch_id: branchId, service_date: date, collected_at: db.fn.now() })
    const input = { date_from: '2026-11-19', date_to: date }
    const now = new Date('2026-11-30T18:00:00Z')
    const handled = await transfers.report(db, branchId, { ...input, professional_id: executor }, now)
    const referred = await transfers.report(db, branchId, { ...input, professional_id: referrer }, now)
    assert.deepEqual(handled.coverage, { days: 2, collected: 1 })
    assert.equal(handled.total, 4)
    assert.equal(handled.pending, 2)
    assert.equal(handled.totalCents, 18000)
    assert.equal(handled.items.find(row => row.id === different).amountCents, 8000)
    assert.equal(handled.items.find(row => row.id === same).amountCents, 10000)
    assert.equal(handled.items.find(row => row.id === missingQuantity).amountCents, null)
    assert.equal(referred.total, 2)
    assert.equal(referred.totalCents, 2000)
    assert.equal(referred.regularCents, 0)
    assert.equal(referred.items.find(row => row.id === different).amountCents, 2000)
    assert.equal(referred.items.find(row => row.id === pending).amountCents, null)
    const paged = await transfers.report(db, branchId, { ...input, professional_id: executor, page_size: 1, page: 2 }, now)
    assert.equal(paged.totalCents, handled.totalCents)
    assert.equal(paged.items.length, 1)
    assert.equal(paged.items[0].id, pending)
    console.log('PASS repasses: parcelas para profissionais distintos e para a mesma pessoa, evolução obrigatória, atendimento único com duas evoluções, vigência, pendências e paginação.')
  } finally {
    if (db) await db.destroy()
    if (created) await admin.query('DROP DATABASE ??', [name])
    await admin.end()
  }
}
main().catch(error => { console.error(error.code || error.name, error.message); process.exitCode = 1 })
