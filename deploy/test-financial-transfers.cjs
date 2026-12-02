// Integration with a disposable local MySQL database and synthetic Stenci snapshots.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const dependency = name => require(path.join(root, 'backend/node_modules', name))
const transfers = require('../backend/services/financialTransfers')
const months = require('../backend/services/financialTransferMonths')
const { generateMonthlyTransferPdf } = require('../backend/services/financialTransferPdf')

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
      '20261127000002_reception_agenda_audit', '20261130000002_financial_transfers', '20261130000003_physio_evolutions_by_treatment',
      '20261202000002_monthly_financial_transfers', '20261202000003_version_financial_transfers', '20261202000004_financial_transfer_calculation_history',
      '20261202000005_financial_transfer_v1_professionals', '20261202000006_multiple_financial_transfers',
      '20261202000007_financial_transfer_month_policy', '20261202000008_financial_transfer_price_deviation']) {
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
    assert.deepEqual(await transfers.getSettings(db), { origin: 'ATTENDANCE', allowMultiplePerMonth: true, priceDeviationPercent: 20 })
    await assert.rejects(() => transfers.saveSettings(db, { origin: 'ATTENDANCE', priceDeviationPercent: 101 }), { status: 422 })
    assert.equal((await transfers.saveSettings(db, { origin: 'ATTENDANCE', priceDeviationPercent: 15 })).priceDeviationPercent, 15)
    await assert.rejects(() => transfers.saveSettings(db, { origin: 'UNKNOWN' }), { status: 422 })
    await assert.rejects(() => transfers.saveSettings(db, { origin: 'ATTENDANCE', allowMultiplePerMonth: 'false' }), { status: 422 })
    const setMonthPolicy = allowMultiplePerMonth => transfers.saveSettings(db, { origin: 'ATTENDANCE', allowMultiplePerMonth })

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

    const cutoff = { startOffset: -1, startDay: 16, endOffset: 0, endDay: 15, revision: 0 }
    assert.deepEqual(months.resolvePeriod('2026-11', cutoff), { from: '2026-10-16', to: '2026-11-15' })
    assert.deepEqual(months.resolvePeriod('2027-01', cutoff), { from: '2026-12-16', to: '2027-01-15' })
    assert.deepEqual(months.resolvePeriod('2028-02', { startOffset: 0, startDay: 1, endOffset: 0, endDay: 31 }),
      { from: '2028-02-01', to: '2028-02-29' })
    const saved = await months.savePeriod(db, insurer, cutoff, actor)
    assert.equal(saved.revision, 1)
    await assert.rejects(() => months.savePeriod(db, insurer, cutoff, actor), { status: 409 })
    await assert.rejects(() => months.savePeriod(db, insurer, { ...cutoff, startOffset: 1, revision: 1 }, actor), { status: 422 })
    assert.deepEqual((await months.periodOptions(db))[0].period, saved)
    const createMonth = (referenceMonth, stamp = new Date('2026-12-30T18:00:00Z')) =>
      months.generate(db, branchId, { referenceMonth, professionalIds: [executor, referrer], insuranceIds: [insurer] }, actor, stamp)
    for (const origin of ['BILLING', 'RECEIPT']) {
      await transfers.saveSettings(db, { origin })
      assert.deepEqual(await transfers.getSettings(db), { origin, allowMultiplePerMonth: true, priceDeviationPercent: 15 })
      await assert.rejects(() => createMonth('2026-12'), { status: 409 })
      await assert.rejects(() => transfers.report(db, branchId, { ...input, professional_id: executor }, now), { status: 409 })
    }
    await transfers.saveSettings(db, { origin: 'ATTENDANCE' })
    const november = await createMonth('2026-11')
    assert.equal(november.total, 0, 'November 20 is outside the November Unimed-style window')
    assert.equal(november.coverage[0].to, '2026-11-15')
    const concurrent = await Promise.allSettled([createMonth('2026-12'), createMonth('2026-12')])
    const december = concurrent.find(result => result.status === 'fulfilled').value
    assert.equal(concurrent.find(result => result.status === 'rejected').reason.code, 'TRANSFER_SAME_MONTH')
    assert.equal(december.total, 6)
    assert.equal(december.coverage[0].from, '2026-11-16')
    assert.equal(december.coverage[0].collected, 1)
    assert.equal((await months.list(db, branchId))[0].totalCents, 20000)
    assert.equal((await months.detail(db, branchId, december.id)).professionals.find(item => item.id === executor).total, 4)
    await assert.rejects(() => months.detail(db, 'another-unit', december.id), { status: 404 })

    // Change the source tariff after generation. The month keeps the original calculation.
    await transfers.saveRate(db, insurer, link, { ...rate, amount_cents: 60000, revision: 1 }, actor)
    const readLines = (month, professionalId = executor) => months.lines(db, branchId, month.id, { professionalId })
    const original = (await readLines(december)).items
    async function sortedPage(sort, direction, page) {
      return months.lines(db, branchId, december.id, { professionalId: executor, sort, direction, pageSize: 1, page })
    }
    assert.equal((await sortedPage('patient', 'asc', 1)).items[0].patient, [...original].sort((a, b) => a.patient.localeCompare(b.patient, 'pt-BR'))[0].patient)
    assert.equal((await sortedPage('amountCents', 'asc', 1)).items[0].amountCents, 8000)
    assert.equal((await sortedPage('amountCents', 'desc', 1)).items[0].amountCents, 10000)
    assert.equal((await sortedPage('amountCents', 'desc', 4)).items[0].amountCents, null)
    assert.equal((await sortedPage('origin', 'asc', 1)).items[0].executor, true)
    await assert.rejects(() => sortedPage('unexpected', 'asc', 1), { status: 422 })
    await assert.rejects(() => sortedPage('date', 'invalid', 1), { status: 422 })
    const line = original.find(item => item.amountCents === 8000)
    assert.ok(line)
    const selection = row => ({ id: row.id, revision: row.revision })
    const change = (month, action, items, extra = {}) => months.mutate(db, branchId, month.id, actor, { action, items, ...extra })
    await change(december, 'EDIT', [selection(line)], { amountCents: 8750 })
    await assert.rejects(() => change(december, 'EDIT', [selection(line)], { amountCents: 9000 }), { status: 409 })
    const revised = (await readLines(december)).items.find(item => item.id === line.id)
    assert.equal(revised.originalCents, 8000)
    assert.equal(revised.amountCents, 8750)
    assert.equal(revised.hasValueHistory, true)
    const other = original.find(item => item.amountCents === 10000)
    await assert.rejects(() => change(december, 'TRANSFER', [selection(line), selection(other)], { destinationId: november.id }), { status: 409 })
    assert.equal((await readLines(november)).total, 0, 'Stale selection does not partially transfer the batch')
    await change(december, 'TRANSFER', [selection(revised), selection(other)], { destinationId: november.id })
    const received = (await readLines(november)).items
    assert.equal(received.length, 2)
    assert.deepEqual((await months.history(db, branchId, november.id, line.id)).map(entry => entry.event), ['TRANSFER', 'EDIT'])
    const printed = await months.printable(db, branchId, november.id)
    assert.equal(printed.items.length, 2)
    assert.equal(printed.items.find(item => item.id === line.id).insurance, 'Convênio teste')
    assert.equal(printed.professionals.find(item => item.id === executor).totalCents, 18750)
    const pdf = await dependency('pdf-lib').PDFDocument.load(await generateMonthlyTransferPdf(printed))
    assert.equal(pdf.getTitle(), 'Relatório de repasse V2 · 11/2026')
    assert.equal(pdf.getPageCount(), 1)
    await change(november, 'DELETE', received.map(selection))
    assert.equal((await readLines(november)).total, 0)
    assert.equal((await months.history(db, branchId, november.id, line.id))[0].event, 'DELETE')
    await months.savePeriod(db, insurer, { ...cutoff, endOffset: 1, endDay: 31, revision: 1 }, actor)
    const october = await createMonth('2026-10')
    assert.equal(october.total, 0, 'Overlapping windows do not double count excluded, moved or active lines')
    assert.equal(october.skipped, 6)
    assert.equal((await months.detail(db, branchId, november.id)).coverage[0].to, '2026-11-15')
    const [legacyInsurer] = await db('insurance_providers').insert({ name: 'Convênio V1 fictício', external_source: 'STENCI',
      external_id: '69bd9a2ef97b9fe00fdc3767' })
    const [unimed] = await db('insurance_providers').insert({ name: 'Unimed fictícia', external_source: 'STENCI',
      external_id: '64d2d17d05534d1e15fbd764' })
    const legacyOptions = await months.periodOptions(db, 'V1')
    assert.deepEqual(legacyOptions.find(item => item.id === unimed).period,
      { startOffset: 0, startDay: 16, endOffset: 1, endDay: 15, revision: 0 })
    assert.equal(legacyOptions.some(item => item.id === insurer), false)
    const legacy = await months.prepareV1(db, branchId, { referenceMonth: '2026-11', professionalIds: [executor],
      insuranceIds: [legacyInsurer, unimed] }, new Date('2026-12-20T18:00:00Z'))
    assert.deepEqual(legacy.query.windows.find(window => window.group === 'unimed'), {
      group: 'unimed', from: '2026-11-16', to: '2026-12-15',
      insuranceIds: ['64da8897cc716f7d0719683a', '64da88f43b16127d52710db0', '67eec7b6736d1308f5e1d53c',
        '5e824f41907b920e6a4036bf', '68dd36aaa80ceab9fe3a1b9e'],
    })
    assert.deepEqual(legacy.query.windows.find(window => window.group === 'other').insuranceIds, ['69bd9a35f97b9fe00fdc39ca'])
    const legacyRows = { items: [{ professionalId: executor, id: different, patient: 'Paciente sintético', insurance: 'Convênio V1 fictício',
      date: '2026-10-15', amountCents: -50, startAt: '2026-10-15T17:00:00', legacy: { group: 'other', ruleType: 'Valor fixo',
        raw: { 'Código': '20103492', Procedimento: 'Teste', Paciente: 'Paciente sintético', 'Convênio': 'Convênio V1 fictício',
          'Valor bruto R$': 27, 'Valor convênio R$': 25,
          'Valor líquido R$': 27, 'Acerto executante R$': -.5, 'Instituição R$': 27.5, 'Regra executante': 'R$ -0,50' }, occurrences: 2 } }], duplicates: {} }
    const legacyNovember = await months.saveV1(db, branchId, actor, legacy, legacyRows)
    assert.equal((await months.list(db, branchId, 'V1'))[0].id, legacyNovember.id)
    assert.equal((await months.list(db, branchId, 'V2')).some(item => item.id === legacyNovember.id), false)
    const legacyLine = (await readLines(legacyNovember)).items[0]
    assert.match(legacyLine.reviewAlerts.find(alert => alert.kind === 'DUPLICATE').message, /2 ocorrências/)
    assert.equal(legacyLine.amountCents, -50)
    assert.equal(legacyLine.hasValueHistory, false)
    assert.equal((await months.lines(db, branchId, legacyNovember.id, { professionalId: executor, sort: 'legacy', direction: 'asc' })).items[0].id, legacyLine.id)
    await assert.rejects(() => change(legacyNovember, 'TRANSFER', [selection(legacyLine)], { destinationId: december.id }), { status: 422 })
    await change(legacyNovember, 'EDIT', [selection(legacyLine)], { amountCents: -100 })
    const legacyReport = await months.exportV1(db, branchId, legacyNovember.id, executor)
    assert.deepEqual(legacyReport.items[0].reviewAlerts, legacyLine.reviewAlerts)
    assert.equal(legacyReport.items[0].amountCents, -100)
    const adjustedLegacy = (await readLines(legacyNovember)).items[0]
    await change(legacyNovember, 'EDIT', [selection(adjustedLegacy)], { amountCents: legacyLine.originalCents })
    const restoredLegacy = (await readLines(legacyNovember)).items[0]
    assert.equal(restoredLegacy.amountCents, restoredLegacy.originalCents)
    assert.equal(restoredLegacy.hasValueHistory, true)
    const recalculate = (month, row, field, value, extra = {}) =>
      change(month, 'RECALCULATE', [selection(row)], { adjustment: { field, value, ...extra } })
    const editedGross = (await recalculate(legacyNovember, restoredLegacy, 'gross', 10000)).line
    assert.equal(editedGross.amountCents, -50, 'A fixed fee is kept when its base changes')
    assert.equal(editedGross.legacy.raw['Valor convênio R$'], 98)
    assert.equal(editedGross.legacy.raw['Instituição R$'], 100.5)
    const editedRule = (await recalculate(legacyNovember, editedGross, 'rule', 3000, { kind: 'percent' })).line
    assert.equal(editedRule.amountCents, 2940)
    assert.equal(editedRule.legacy.raw['Instituição R$'], 70.6)
    assert.equal(editedRule.originalCents, -50)
    await assert.rejects(() => recalculate(legacyNovember, editedGross, 'gross', 5000), { status: 409 })
    const legacyEdits = await months.history(db, branchId, legacyNovember.id, legacyLine.id)
    assert.ok(legacyEdits[0].changes.some(change => change.label === 'Regra executante' && change.after === '30%'))
    assert.equal((await months.exportV1(db, branchId, legacyNovember.id, executor)).items[0].legacy.raw['Valor bruto R$'], 100)
    assert.equal((await months.printable(db, branchId, legacyNovember.id)).items[0].amountCents, 2940)

    const referredLine = (await readLines(december, referrer)).items.find(item => item.amountCents === 2000)
    const editedUnit = (await recalculate(december, referredLine, 'unitCents', 12000, { procedureIndex: 0 })).line
    assert.equal(editedUnit.amountCents, 2400)
    const editedIndication = (await recalculate(december, editedUnit, 'indicationBps', 1500, { procedureIndex: 0 })).line
    assert.equal(editedIndication.amountCents, 3600)
    assert.equal(editedIndication.procedures[0].regularCents, null)
    assert.equal((await months.detail(db, branchId, december.id)).professionals.find(item => item.id === referrer).totalCents, 3600)
    await assert.rejects(() => recalculate(december, editedIndication, 'regularBps', 1500, { procedureIndex: 0 }), { status: 422 })
    assert.equal((await months.printable(db, branchId, legacyNovember.id)).items[0].procedureCode, '20103492')
    await assert.rejects(() => months.saveV1(db, branchId, actor, legacy, legacyRows), { status: 409 })
    const newV2 = { referenceMonth: '2026-12', professionalIds: [referrer], insuranceIds: [insurer], label: 'Unidade Hauer' }
    const v2Now = new Date('2026-12-30T18:00:00Z')
    const east = await months.generate(db, branchId, { ...newV2, allowSameMonth: true }, actor, v2Now)
    assert.equal(east.skipped, 2, 'The same appointments cannot be paid twice')
    assert.deepEqual(east.overlaps.map(source => [source.id, source.items.length]), [[december.id, 2]])
    assert.notEqual(east.id, december.id)
    assert.equal((await months.list(db, branchId)).find(row => row.id === east.id).label, 'Unidade Hauer')
    await setMonthPolicy(false)
    assert.equal((await transfers.saveSettings(db, { origin: 'ATTENDANCE' })).allowMultiplePerMonth, false)
    await assert.rejects(() => months.generate(db, branchId, { ...newV2, allowSameMonth: true }, actor, v2Now),
      { code: 'TRANSFER_SAME_MONTH_DISABLED' })
    assert.ok((await months.generate(db, branchId, { ...newV2, referenceMonth: '2026-08' }, actor, v2Now)).id)
    const revisedDecember = await months.generationSelection(db, branchId, december.id, 'V2')
    const recalcV2 = (target, input) => months.generate(db, branchId, input, actor, v2Now, target.id)
    await assert.rejects(() => recalcV2(december, { ...newV2, revision: revisedDecember.revision - 1 }), { status: 409 })
    await recalcV2(december, { ...newV2, professionalIds: [executor], revision: revisedDecember.revision })
    assert.equal((await readLines(december, referrer)).total, 0)
    assert.equal((await readLines(november)).total, 0, 'Deleted items remain deleted')
    const eastSelection = await months.generationSelection(db, branchId, east.id, 'V2')
    assert.deepEqual(eastSelection.professionalIds, [referrer])
    const updatedEast = await recalcV2(east, { ...newV2, revision: eastSelection.revision })
    assert.equal(updatedEast.id, east.id)
    assert.equal(updatedEast.total, 2, 'Recalculation releases omitted allocations for another run')
    const eastLine = (await readLines(east, referrer)).items[0]
    await change(east, 'TRANSFER', [selection(eastLine)], { destinationId: december.id })
    const moved = (await months.history(db, branchId, december.id, eastLine.id))[0]
    assert.equal(moved.fromMonth, moved.toMonth)
    assert.equal(moved.fromRun, 'Unidade Hauer')
    const beforeRecalc = await months.generationSelection(db, branchId, december.id, 'V2')
    await recalcV2(december, { ...newV2, professionalIds: [executor], revision: beforeRecalc.revision })
    assert.equal((await readLines(december, referrer)).items[0].id, eastLine.id, 'A manual transfer remains in its destination')

    const oldV1 = await months.generationSelection(db, branchId, legacyNovember.id, 'V1')
    const legacyRecalc = await months.prepareV1(db, branchId, { referenceMonth: oldV1.referenceMonth,
      revision: oldV1.revision, label: 'Unidade Matriz', professionalIds: oldV1.professionalIds,
      insuranceIds: oldV1.insuranceIds }, new Date('2026-12-20T18:00:00Z'), legacyNovember.id)
    const changedWorkbookLine = { ...legacyRows.items[0], id: 'v1-changed-source-value', amountCents: 99 }
    const recalculatedV1 = await months.saveV1(db, branchId, actor, legacyRecalc, {
      professionals: [{ ...legacyRecalc.professionals[0], full_name: 'Fisio executor' }],
      items: [{ ...changedWorkbookLine, professionalId: oldV1.professionalIds[0] }],
    })
    assert.equal(recalculatedV1.id, legacyNovember.id)
    const preserved = (await readLines(legacyNovember)).items[0]
    assert.equal(preserved.id, legacyLine.id)
    assert.equal(preserved.amountCents, 2940, 'Manual calculation survives an update from the Stenci')
    assert.equal((await months.exportV1(db, branchId, legacyNovember.id, executor)).label, 'Unidade Matriz')
    const newV1 = { referenceMonth: oldV1.referenceMonth, allowSameMonth: true, label: 'Unidade Tatuquara',
      professionalIds: [executor], insuranceIds: [legacyInsurer] }
    const v1Now = new Date('2026-12-20T18:00:00Z')
    await assert.rejects(() => months.prepareV1(db, branchId, newV1, v1Now), { code: 'TRANSFER_SAME_MONTH_DISABLED' })
    await setMonthPolicy(true)
    const separateV1 = await months.prepareV1(db, branchId, newV1, v1Now)
    await setMonthPolicy(false)
    await assert.rejects(() => months.saveV1(db, branchId, actor, separateV1, legacyRows), { code: 'TRANSFER_SAME_MONTH_DISABLED' })
    await setMonthPolicy(true)
    const secondV1 = await months.saveV1(db, branchId, actor, separateV1, { ...legacyRows, items: [changedWorkbookLine] })
    assert.equal(secondV1.skipped, 1)
    assert.equal((await months.list(db, branchId, 'V1')).filter(row => row.referenceMonth === oldV1.referenceMonth).length, 2)
    const externalId = '6'.repeat(24)
    const generateExternal = async referenceMonth => {
      const prepared = await months.prepareV1(db, branchId, { referenceMonth, professionalIds: [externalId], insuranceIds: [legacyInsurer] })
      assert.deepEqual(prepared.query.professionals, [{ id: externalId, external_id: externalId }])
      return months.saveV1(db, branchId, actor, prepared, {
        professionals: [{ ...prepared.query.professionals[0], full_name: 'Profissional de outra unidade' }],
        items: [{ ...legacyRows.items[0], professionalId: externalId }], duplicates: { [externalId]: { other: 1 } },
      })
    }
    const externalMonth = await generateExternal('2026-10')
    const externalPerson = (await months.detail(db, branchId, externalMonth.id)).professionals[0]
    assert.ok(Number.isSafeInteger(externalPerson.id) && externalPerson.id !== executor)
    assert.equal(externalPerson.name, 'Profissional de outra unidade')
    assert.equal(await db('professionals').where({ external_id: externalId }).first(), undefined)
    const externalReport = await months.exportV1(db, branchId, externalMonth.id, externalPerson.id)
    assert.equal(externalReport.items[0].amountCents, -50)
    assert.equal(externalReport.duplicates.other, 1)
    const nextMonth = await generateExternal('2026-09')
    assert.equal(nextMonth.skipped, 1)
    assert.equal((await months.detail(db, branchId, nextMonth.id)).professionals[0].id, externalPerson.id)
    const movedId = externalReport.items[0].id
    assert.deepEqual(nextMonth.overlaps, [{ id: externalMonth.id, label: null, referenceMonth: '2026-10',
      items: [{ id: movedId, revision: externalReport.items[0].revision }] }])
    assert.equal((await months.exportV1(db, branchId, externalMonth.id, externalPerson.id)).items.length, 1)
    assert.equal((await months.exportV1(db, branchId, nextMonth.id, externalPerson.id)).items.length, 0)
    const proposal = { revision: nextMonth.revision, sources: nextMonth.overlaps }
    const staleProposal = { ...proposal, sources: [{ id: externalMonth.id,
      items: [...nextMonth.overlaps[0].items, { id: legacyLine.id, revision: 1 }] }] }
    await assert.rejects(() => months.transferOverlaps(db, branchId, nextMonth.id, actor, staleProposal), { status: 409 })
    assert.deepEqual(await months.transferOverlaps(db, branchId, nextMonth.id, actor, proposal), { changed: 1 })
    assert.equal((await months.exportV1(db, branchId, externalMonth.id, externalPerson.id)).items.length, 0)
    assert.equal((await months.exportV1(db, branchId, nextMonth.id, externalPerson.id)).items[0].amountCents, -50)
    assert.equal((await months.history(db, branchId, nextMonth.id, movedId))[0].event, 'TRANSFER')
    const revisionOf = async transfer => (await months.detail(db, branchId, transfer.id)).revision
    await assert.rejects(() => months.removeMonth(db, 'another-unit', nextMonth.id, 2), { status: 404 })
    await assert.rejects(() => months.removeMonth(db, branchId, nextMonth.id, nextMonth.revision), { status: 409 })
    assert.deepEqual(await months.removeMonth(db, branchId, externalMonth.id, await revisionOf(externalMonth)), { removed: 0 })
    assert.equal((await months.history(db, branchId, nextMonth.id, movedId))[0].event, 'TRANSFER')
    const movedLine = (await readLines(nextMonth, externalPerson.id)).items[0]
    await change(nextMonth, 'DELETE', [selection(movedLine)])
    const reserved = await generateExternal('2026-08')
    assert.equal(reserved.skipped, 1)
    assert.equal(reserved.overlaps, undefined, 'Manually excluded items are not offered for transfer')
    assert.deepEqual(await months.removeMonth(db, branchId, nextMonth.id, await revisionOf(nextMonth)), { removed: 1 })
    assert.equal(await db('financial_transfer_lines').where({ id: movedId }).first(), undefined)
    assert.equal(await db('financial_transfer_line_history').where({ line_id: movedId }).first(), undefined)
    await assert.rejects(() => months.exportV1(db, branchId, nextMonth.id, externalPerson.id), { status: 404 })
    const regenerated = await generateExternal('2026-09')
    assert.equal(regenerated.total, 1)
    assert.equal(regenerated.skipped, 0)
    console.log('PASS separação V1/V2: meses, regras legadas, itens, transferências e valores assinados.')
    console.log('PASS repasses mensais: períodos por convênio, unicidade, valores congelados, revisão, lote atômico, impressão, transferências e histórico.')
    console.log('PASS repasses: parcelas para profissionais distintos e para a mesma pessoa, evolução obrigatória, atendimento único com duas evoluções, vigência, pendências e paginação.')
  } finally {
    if (db) await db.destroy()
    if (created) await admin.query('DROP DATABASE ??', [name])
    await admin.end()
  }
}
main().catch(error => { console.error(error.code || error.name, error.message); process.exitCode = 1 })
