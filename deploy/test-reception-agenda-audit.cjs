// Disposable MySQL database and simulated Stenci. No request reaches Stenci.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomBytes, randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const dep = name => require(path.join(root, 'backend/node_modules', name))
const migration = name => require(path.join(root, 'backend/migrations', name))
const id = n => n.toString(16).padStart(24, '0')

async function main() {
  const env = dep('dotenv').parse(fs.readFileSync(path.join(root, 'backend/.env')))
  const connection = { host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER, password: env.DB_PASS }
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(connection.host))
  const database = 'realmed_verify_reception_' + randomBytes(8).toString('hex')
  const admin = await dep('mysql2/promise').createConnection(connection)
  let db, created = false
  try {
    await admin.query('CREATE DATABASE ??', [database])
    created = true
    db = dep('knex')({ client: 'mysql2', connection: { ...connection, database } })
    await db.schema.createTable('users', t => t.increments('id'))
    await db.schema.createTable('professionals', t => t.increments('id'))
    await db.schema.createTable('patients', t => { t.increments('id'); t.string('external_id'); t.string('external_source') })
    await db.schema.createTable('guide_processes', t => {
      t.increments('id'); t.integer('patient_id'); t.integer('guide_number'); t.integer('authorized_sessions');
      t.string('treatment_status'); t.string('authorization_status'); t.date('assessment_date');
      t.date('expected_start_date'); t.dateTime('deleted_at')
    })
    await db.schema.createTable('billing_stenci_appointments', t => t.increments('id'))
    for (const file of ['20261117000001_whatsapp_automation', '20261124000001_whatsapp_service_mappings',
      '20261126000001_whatsapp_integration_handoff', '20261126000004_whatsapp_absence_settings', '20261127000002_reception_agenda_audit','20261127000003_whatsapp_absence_contact_events']) {
      await migration(file).up(db)
    }
    await db('users').insert([{ id: 1 }, { id: 2 }])
    await db('patients').insert({ id: 1, external_id: id(900), external_source: 'STENCI' })
    const branch = id(700), now = new Date()
    const lineup = require('../backend/services/receptionAuditProposals')
    const reports = require('../backend/services/receptionAudit')
    const { period } = require('../backend/services/receptionAuditCollection')
    const { daysBetween, localToday } = require('../backend/services/billingAgendaCollection')
    const day = offset => localToday(new Date(+now + offset * 86400000))
    const fixture = [
      [day(-11), 'missed'], [day(-9), 'missed'], [day(-4), 'missed'],
      [day(3), 'scheduled'], [day(5), 'confirmed'], [day(7), 'scheduled'],
    ].map(([date, status], index, rows) => ({
      id: id(index + 1), bundleId: id(1), patientId: id(900), scheduleId: id(901), professionalId: id(902), planId: id(903), specialty: '223605',
      patientName: 'Paciente simulado', scheduleName: 'Fisioterapia', professionalName: 'Profissional simulado',
      date, startAt: date + 'T13:00', endAt: date + 'T13:01', status, current: index + 1, total: rows.length,
      physio: true, evaluation: false, arrived: false, hasExpenses: false, placeId: null,
    }))
    const { from, through } = period(now)
    await db('reception_audit_days').insert(daysBetween(from, through).map(service_date => ({ branch_id: branch, service_date, collected_at: now })))
    await db('reception_audit_appointments').insert(fixture.map(row => ({
      branch_id: branch, appointment_id: row.id, patient_id: row.patientId, service_date: row.date, snapshot: JSON.stringify(row), status: row.status,
    })))
    const selectedDates = { date_from: day(-11), date_to: day(-4) }
    const pastAppointments = await reports.appointmentsInPeriod(db, branch, { ...selectedDates, page_size: 2 }, now)
    assert.equal(pastAppointments.total, 3)
    assert.deepEqual(pastAppointments.items.map(item => item.row.date), [day(-4), day(-9)])
    assert.ok(pastAppointments.items.every(item => item.detail === 'missed' && item.action === null))
    const lastPage = await reports.appointmentsInPeriod(db, branch, { ...selectedDates, page: 2, page_size: 2, search: 'Paciente simulado' }, now)
    assert.equal(lastPage.items[0].row.date, day(-11))
    assert.equal((await reports.appointmentsInPeriod(db, 'other', selectedDates, now)).total, 0)
    assert.equal((await reports.report(db, branch, now, selectedDates)).period.complete, true)
    assert.equal((await reports.report(db, branch, now, { date_from: day(-150), date_to: day(-150) })).period.coveredDays, 0)
    const { finalizedIssuesInPeriod } = require('../backend/services/receptionAuditFinalized')
    await db.schema.createTable('insurance_providers', t => { t.increments('id'); t.string('external_source'); t.string('external_id'); t.boolean('active') })
    await db.schema.createTable('procedures', t => { t.increments('id'); t.string('code'); t.boolean('active') })
    await db.schema.createTable('insurance_procedures', t => { t.integer('insurance_provider_id'); t.integer('procedure_id'); t.boolean('active') })
    await migration('20261119000001_physio_evolutions').up(db)
    await migration('20261130000003_physio_evolutions_by_treatment').up(db)
    await db('professionals').insert({ id: 1 })
    await db('insurance_providers').insert({ id: 1, external_source: 'STENCI', external_id: id(904), active: true })
    await db('procedures').insert([{ id: 1, code: 'A-123', active: true }, { id: 2, code: 'Z999', active: true }])
    await db('insurance_procedures').insert([{ insurance_provider_id: 1, procedure_id: 1, active: true },
      { insurance_provider_id: 1, procedure_id: 2, active: false }])
    const finalizedRows = [[], ['a123', 'Z999'], ['A123']].map((procedureCodes, index) => ({ ...fixture[0],
      id: id(3100 + index), patientId: id(3100), bundleId: null, patientName: 'Paciente finalizado sem futuros', status: 'finished',
      date: day(-2), startAt: day(-2) + 'T13:00', insuranceId: id(904), procedureCodes, hasExpenses: Boolean(procedureCodes.length) }))
    await db('reception_audit_appointments').insert(finalizedRows.map(row => ({ branch_id: branch, appointment_id: row.id,
      patient_id: row.patientId, service_date: row.date, status: row.status, snapshot: JSON.stringify(row) })))
    await db('physio_evolutions').insert({ branch_id: branch, appointment_external_id: finalizedRows[2].id,
      patient_external_id: finalizedRows[2].patientId, schedule_external_id: finalizedRows[2].scheduleId, stenci_record_id: id(3300),
      professional_id: 1, created_by: 1, state: 'FINISHED', content_hash: 'a'.repeat(64), service_date: day(-2) })
    const [boundTreatment] = await db('guide_processes').insert({ patient_id: 1 })
    await db('physio_evolutions').insert([null, boundTreatment].map(guide_process_id => ({
      branch_id: branch, appointment_external_id: finalizedRows[1].id, patient_external_id: finalizedRows[1].patientId,
      schedule_external_id: finalizedRows[1].scheduleId, guide_process_id, professional_id: 1, created_by: 1,
      state: 'UNCERTAIN', content_hash: 'b'.repeat(64), service_date: day(-2),
    })))
    const finalizedRange = { date_from: day(-2), date_to: day(-2), page_size: 1, search: 'sem futuros' }
    const finalized = await finalizedIssuesInPeriod(db, branch, finalizedRange, now)
    assert.equal(finalized.total, 2)
    assert.deepEqual(finalized.items[0].finalized.invalidCodes, ['Z999'])
    assert.ok(finalized.items[0].finalized.issues.includes('Registro da evolução não confirmado'))
    const missing = await finalizedIssuesInPeriod(db, branch, { ...finalizedRange, page: 3 }, now)
    assert.equal(missing.page, 2)
    assert.ok(missing.items[0].finalized.issues.includes('Sem procedimentos no Stenci'))
    assert.equal((await finalizedIssuesInPeriod(db, 'other', finalizedRange, now)).total, 0)
    const [batch] = await db('whatsapp_absence_batches').insert({
      branch_id: branch, report_date: day(-4), history_start: day(-17), minimum_misses: 3,
      rule: 'total3', coverage: '{}',
    })
    const [absence] = await db('whatsapp_absence_cases').insert({
      batch_id: batch, case_token: 'fake-case', patient_external_id: id(900), patient_name: 'Paciente simulado',
      phone: '41999990000', absence_snapshot: JSON.stringify({ history: fixture.slice(0, 3).map(row => ({ id: row.id })) }),
    })
    await db('whatsapp_absence_contacts').insert({ case_id: absence, external_event_id: 'test-send-1', sent_at: new Date(+now - 49 * 3600000) })
    const anchor = fixture[3].id
    let sets = 0, duplicates = 0
    const stenci = {
      receptionSeries: async () => structuredClone(fixture),
      receptionSetStatus: async (expected, status) => {
        const row = fixture.find(row => row.id === expected.id)
        if (row.status !== expected.status) duplicates++
        sets++
        row.status = status
        return structuredClone(row)
      },
    }
    const report = await reports.report(db, branch, now)
    assert.equal(report.coverage.complete, true)
    assert.equal(report.alerts.find(alert => alert.type === 'ABSENCE').action, 'CANCEL')
    const events=require('../backend/services/whatsappContactEvents'),notifications=require('../backend/services/whatsappPatientNotifications')
    assert.equal((await notifications.settings(db,branch)).enabled,false)
    const savedConfig=await notifications.saveSettings(db,branch,{enabled:false,url:'',revision:0},1)
    assert.equal(savedConfig.revision,1);assert.equal(savedConfig.secretConfigured,false)
    await assert.rejects(()=>notifications.saveSettings(db,branch,{enabled:true,url:'',revision:1},1),e=>e.code==='NOTIFICATION_SETTINGS_INCOMPLETE')
    await assert.rejects(()=>notifications.saveSettings(db,branch,{enabled:false,url:'',revision:0},1),e=>e.code==='NOTIFICATION_SETTINGS_CONFLICT')
    assert.equal((await notifications.settings(db,branch)).revision,1)
    const sendEvent={externalEventId:'new-send-receipt',event:'SENT',occurredAt:new Date(+now-48.5*3600000).toISOString()}
    await events.record(db,branch,'fake-case',sendEvent,now)
    assert.equal((await events.record(db,branch,'fake-case',sendEvent,now)).repeated,true)
    const callback={externalEventId:'receipt-delivered',event:'DELIVERED',occurredAt:new Date(+now-48*3600000).toISOString(),messageId:'partner-msg-1'}
    assert.equal((await events.record(db,branch,'fake-case',callback,now)).repeated,false)
    assert.equal((await events.record(db,branch,'fake-case',callback,now)).repeated,true)
    await assert.rejects(()=>events.record(db,branch,'fake-case',{...callback,event:'READ'},now),e=>e.code==='EXTERNAL_EVENT_CONFLICT')
    await assert.rejects(()=>events.record(db,'other','fake-case',callback,now),e=>e.code==='ABSENCE_CASE_NOT_FOUND')
    const contactView=(await reports.report(db,branch,now)).alerts.find(a=>a.type==='ABSENCE').contact
    assert.ok(contactView.deliveredAt);assert.equal(contactView.caseToken,'fake-case');assert.ok(contactView.timeline.some(e=>e.event==='DELIVERED'))
    const getPlan = () => lineup.propose(db, stenci, branch, 1, { action: 'CANCEL', appointmentId: anchor, reason: 'Prazo de contato vencido' }, now)
    const plan = await getPlan()
    assert.equal(plan.rows.length, 3)
    assert.ok(plan.rows.every(row => row.after === 'professional_canceled'))
    assert.equal(sets, 0)
    await assert.rejects(() => lineup.startApply(db, stenci, branch, 1, plan.id, false, now))
    await assert.rejects(() => lineup.startApply(db, stenci, branch, 2, plan.id, true, now), e => e.code === 'RECEPTION_PROPOSAL_NOT_FOUND')
    const settle = async id => {
      for (let i = 0; i < 100; i++) {
        const current = await lineup.executionResult(db, branch, 1, id)
        if (current.status !== 'PENDING') return current
        await delay(40)
      }
      throw Error('A proposta não terminou')
    }
    await db('whatsapp_absence_cases').where({ id: absence }).update({ choice: 'CONTINUE_TREATMENT', responded_at: now })
    assert.equal((await lineup.startApply(db, stenci, branch, 1, plan.id, true, now)).status, 'PENDING')
    assert.equal((await settle(plan.id)).errorCode, 'RECEPTION_PROPOSAL_CHANGED')
    assert.equal(sets, 0)
    await db('whatsapp_absence_cases').where({ id: absence }).update({ choice: 'PENDING', responded_at: null })
    const approved = await getPlan()
    await Promise.all([
      lineup.startApply(db, stenci, branch, 1, approved.id, true, now),
      lineup.startApply(db, stenci, branch, 1, approved.id, true, now),
    ])
    const result=await settle(approved.id)
    assert.equal(result.status,'SUCCEEDED');assert.equal(result.applied,3);assert.ok(result.notification)
    assert.equal((await lineup.startApply(db, stenci, branch, 1, approved.id, true, now)).applied, 3)
    assert.equal(sets, 3)
    assert.equal(duplicates, 0)
    assert.equal(fixture.filter(row => row.status === 'missed').length, 3)
    assert.equal((await reports.report(db, branch, now)).patients, 0)
    const contactHistory=(await reports.report(db,branch,now)).contacts
    assert.equal(contactHistory.length,1);assert.equal(contactHistory[0].contact.notification.eventId,result.notification.eventId)
    const notificationId=result.notification.eventId
    let sends=0;const sent=[]
    const connector={history:async()=>({items:fixture.map(r=>({appointmentId:r.id,patientId:r.patientId,startDate:r.startAt,status:r.status}))}),patient:async()=>({id:id(900),phone:'41999990000'})}
    await notifications.dispatch(db,notificationId,{connector,sender:async()=>{sends++}})
    assert.equal(sends,0);assert.equal((await notifications.forProposal(db,branch,approved.id)).status,'WAITING_CONFIGURATION')
    assert.equal(await db('whatsapp_patient_notifications').where({proposal_id:approved.id}).count({n:'*'}).first().then(x=>Number(x.n)),1)
    const env={JWT_SECRET:'test-secret-only'},transport=require('../backend/services/whatsappNotificationTransport')
    await db('whatsapp_pause_settings').where({branch_id:branch}).update({enabled:true,webhook_url:'https://partner.example/notifications',secret_envelope:transport.encrypt('test-shared-secret-at-least-24-characters',branch,env)})
    await db('whatsapp_patient_notifications').where({event_id:notificationId}).update({retry_at:null})
    const sender=async(_config,payload)=>{sends++;sent.push(structuredClone(payload));if(sends===1)throw Object.assign(Error('timeout'),{code:'PAUSE_WEBHOOK_TIMEOUT'})}
    await notifications.dispatch(db,notificationId,{connector,sender,env})
    assert.equal((await notifications.forProposal(db,branch,approved.id)).status,'RETRY')
    await db('whatsapp_patient_notifications').where({event_id:notificationId}).update({retry_at:null})
    await notifications.dispatch(db,notificationId,{connector,sender,env})
    assert.equal(sends,2);assert.deepEqual(sent[0],sent[1]);assert.equal((await notifications.forProposal(db,branch,approved.id)).status,'ACCEPTED')
    assert.equal((await notifications.forProposal(db,branch,approved.id)).deliveredAt,null)
    const read={externalEventId:'notice-read',event:'READ',occurredAt:new Date().toISOString()}
    assert.equal((await notifications.callback(db,branch,notificationId,read)).status,'READ')
    assert.equal((await notifications.callback(db,branch,notificationId,read)).repeated,true)
    await notifications.callback(db,branch,notificationId,{externalEventId:'late-sent',event:'SENT',occurredAt:new Date().toISOString()})
    assert.equal((await notifications.forProposal(db,branch,approved.id)).status,'READ')
    await assert.rejects(()=>notifications.callback(db,'other',notificationId,read),e=>e.code==='PATIENT_NOTIFICATION_NOT_FOUND')
    await assert.rejects(()=>notifications.retry(db,branch,notificationId,1,true),e=>e.code==='NOTIFICATION_RETRY_NOT_ALLOWED')
    await events.record(db,branch,'fake-case',{event:'RESPONSE',externalEventId:'patient-continues',occurredAt:new Date().toISOString(),choice:'CONTINUE_TREATMENT',text:'Quero continuar.'})
    assert.equal((await db('whatsapp_absence_cases').where({id:absence}).first()).choice,'CONTINUE_TREATMENT')

    fixture[3].status = 'scheduled'
    fixture[4].status = 'confirmed'
    fixture[5].status = 'scheduled'
    await db('reception_audit_appointments').where({ branch_id: branch, appointment_id: anchor })
      .update({ snapshot: JSON.stringify(fixture[3]), status: fixture[3].status })
    await db('whatsapp_absence_cases').where({ id: absence }).update({ choice: 'CONTINUE_TREATMENT', responded_at: now })
    await db('guide_processes').insert({ id: 11, patient_id: 1, guide_number: 2, authorized_sessions: 5,
      authorization_status: 'AUTHORIZED', treatment_status: 'IN_PROGRESS', expected_start_date: day(-11) })
    const binding = await lineup.propose(db, stenci, branch, 1, { action: 'GUIDE', appointmentId: anchor, guideId: 11, reason: 'Série conferida' }, now)
    assert.equal(binding.target, 5)
    assert.equal((await lineup.apply(db, stenci, branch, 1, binding.id, true, now)).status, 'SUCCEEDED')
    const slots = [day(9), day(11)].map(date => ({
      date, startDate: date + 'T13:00', endDate: date + 'T13:01', scheduleId: id(901), professionalId: id(902),
    }))
    let posts = 0, blocked = true
    stenci.receptionSlots = async (_series, quantity) => {
      assert.equal(quantity, 2, 'linked guide has five sessions, out of which three are already booked')
      return slots
    }
    stenci.receptionVerifySlots = async (_series, chosen) => {
      assert.deepEqual(chosen, slots)
      if (blocked) throw require('../backend/services/whatsappAutomation').fail('Vaga indisponível', 409, 'STENCI_SLOT_CONFLICT')
    }
    stenci.replicateAppointment = async (source, target, patientId, { expectedMembers }) => {
      assert.equal(patientId, id(900))
      assert.equal(expectedMembers.length, fixture.length)
      assert.equal(fixture.find(row => row.id === source.appointmentId).status, 'missed')
      const current = fixture.length + 1, appointmentId = id(100 + current)
      fixture.forEach(row => { row.total = current })
      fixture.push({ ...fixture[0], id: appointmentId, date: target.date, startAt: target.startDate,
        endAt: target.endDate, status: 'scheduled', current, total: current })
      posts++
      return { appointmentId, status: 'scheduled', startDate: target.startDate, endDate: target.endDate, bundle: { current, total: current }, total: current }
    }
    const replacement = () => lineup.propose(db, stenci, branch, 1, { action: 'REPLACE', appointmentId: anchor }, now)
    const proposal = await replacement()
    assert.equal(proposal.target, 5)
    assert.equal(proposal.rows.length, 2)
    assert.equal(posts, 0)
    await assert.rejects(() => lineup.apply(db, stenci, branch, 1, proposal.id, true, now), e => e.code === 'STENCI_SLOT_CONFLICT')
    assert.equal(posts, 0)
    blocked = false
    const newPlan = await replacement()
    assert.deepEqual(await lineup.apply(db, stenci, branch, 1, newPlan.id, true, now), { status: 'SUCCEEDED', applied: 2, intended: 2 })
    assert.equal(posts, 2)
    assert.equal(fixture.filter(row => row.status === 'missed').length, 3)
    assert.equal((await reports.report(db, branch, now)).alerts.some(alert => alert.type === 'BALANCE' || alert.type === 'REVIEW'), false)
    await db('whatsapp_absence_cases').where({id:absence}).update({choice:'PENDING',responded_at:null})
    const partialPlan=await getPlan(),originalSet=stenci.receptionSetStatus;let partialSets=0
    stenci.receptionSetStatus=async(...args)=>{if(++partialSets===2)throw Object.assign(Error('changed'),{status:409,code:'RECEPTION_PROPOSAL_CHANGED'});return originalSet(...args)}
    const partial=await lineup.apply(db,stenci,branch,1,partialPlan.id,true,now)
    assert.equal(partial.status,'PARTIAL');const partialNotice=await notifications.forProposal(db,branch,partialPlan.id)
    const beforeSends=sends
    await notifications.dispatch(db,partialNotice.eventId,{connector,sender:async()=>{sends++},env})
    assert.equal(sends,beforeSends);assert.equal((await notifications.forProposal(db,branch,partialPlan.id)).status,'NEEDS_REVIEW')

    const uncontacted = fixture.slice(0, 6).map((row, index) => ({ ...row, id: id(201 + index), bundleId: id(201), patientId: id(904),
      status: ['confirmed', 'scheduled', 'missed'][index] || 'scheduled', current: index + 1, total: 6 }))
    await db('reception_audit_appointments').insert(uncontacted.map(row => ({
      branch_id: branch, appointment_id: row.id, patient_id: row.patientId, service_date: row.date,
      snapshot: JSON.stringify(row), status: row.status,
    })))
    await db('reception_audit_days').where({ branch_id: branch }).whereBetween('service_date', [uncontacted[0].date, day(0)])
      .update({ collected_at: now, error_code: null, retry_at: null })
    let manualChanges = 0
    const manualConnector = {
      receptionSeries: async () => structuredClone(uncontacted),
      receptionHistory: async () => structuredClone(uncontacted),
      receptionAppointment: async locator => structuredClone(uncontacted.find(row => row.id === locator.appointmentId)),
      receptionSlots: async (_series, count) => Array.from({ length: count }, (_, index) => {
        const date = day(9 + index * 2)
        return { date, startDate: date + 'T13:00', endDate: date + 'T13:01', scheduleId: id(901), professionalId: id(902) }
      }),
      receptionSetStatus: async (expected, status) => {
        assert.ok(['professional_canceled', 'missed'].includes(status))
        const row = uncontacted.find(item => item.id === expected.id)
        row.status = status
        manualChanges++
        return structuredClone(row)
      },
    }
    const manualPreview = () => lineup.propose(db, manualConnector, branch, 1, {
      action: 'CANCEL', appointmentId: uncontacted[3].id, reason: 'Conferência manual da recepção',
    }, now)
    const balances = (await reports.report(db, branch, now)).alerts.filter(alert => alert.patientId === id(904))
    assert.equal(balances.find(alert => alert.type === 'ABSENCE').misses.length, 3)
    const history = await lineup.historyForAudit(db, manualConnector, branch, uncontacted[3].id, now)
    assert.equal(history.length, 3)
    assert.equal(history.filter(item => item.provisionalMiss && item.editable).length, 2)
    const proposeRefill = continueTreatment => lineup.propose(db, manualConnector, branch, 1, {
      action: 'REPLACE', appointmentId: uncontacted[3].id, continueTreatment,
    }, now)
    await assert.rejects(() => proposeRefill(false), /Confirme que o paciente vai continuar/)
    const refill = await proposeRefill(true)
    assert.equal(refill.rows.length, 7)
    assert.equal(refill.preservesPastStatuses, true)
    const slotsForRefill = manualConnector.receptionSlots
    manualConnector.receptionSlots = async (...args) => (await slotsForRefill(...args)).slice(0, 2)
    const partialRefill = await proposeRefill(true)
    assert.equal(partialRefill.rows.length, 2)
    assert.equal(partialRefill.remaining, 5)
    manualConnector.receptionSlots = slotsForRefill
    const statusBatch = edits => lineup.propose(db, manualConnector, branch, 1, { action: 'STATUS_BATCH', appointmentId: uncontacted[3].id,
      reason: 'Histórico conferido', edits }, now)
    await assert.rejects(() => statusBatch([{ id: fixture[0].id, status: 'missed' }]), e => e.code === 'RECEPTION_PROPOSAL_CHANGED')
    const originalManual = await manualPreview()
    const statusPlan = await statusBatch(uncontacted.slice(0, 2).map(row => ({ id: row.id, status: 'missed' })))
    assert.deepEqual(statusPlan.rows.map(row => row.before), ['confirmed', 'scheduled'])
    assert.equal(uncontacted[0].status, 'confirmed')
    assert.equal(manualChanges, 0)
    assert.equal((await lineup.apply(db, manualConnector, branch, 1, statusPlan.id, true, now)).applied, 2)
    assert.equal((await lineup.apply(db, manualConnector, branch, 1, statusPlan.id, true, now)).applied, 2)
    assert.equal(manualChanges, 2)
    await assert.rejects(() => lineup.apply(db, manualConnector, branch, 1, originalManual.id, true, now), e => e.code === 'RECEPTION_PROPOSAL_CHANGED')
    const manual = await manualPreview()
    assert.equal(manual.withoutPatientConfirmation, true)
    assert.equal(manual.contact.sentAt, null)
    assert.equal(manual.notification, null)
    assert.equal(manualChanges, 2)
    await assert.rejects(() => lineup.startApply(db, manualConnector, branch, 1, manual.id, false, now))
    assert.equal(manualChanges, 2)
    await lineup.startApply(db, manualConnector, branch, 1, manual.id, true, now)
    const manualResult = await settle(manual.id)
    assert.equal(manualResult.applied, 3)
    assert.equal(manualChanges, 5)
    assert.equal(await notifications.forProposal(db, branch, manual.id), null)
    const pastToday = {
      ...uncontacted[0], id: id(287), bundleId: null, patientId: id(982),
      date: day(0), startAt: day(0) + 'T09:00', endAt: day(0) + 'T09:01', status: 'scheduled', arrived: true,
    }
    await db('reception_audit_appointments').insert({
      branch_id: branch, service_date: pastToday.date, appointment_id: pastToday.id,
      patient_id: pastToday.patientId, status: pastToday.status, snapshot: JSON.stringify(pastToday),
    })
    const afterVisit = new Date(day(0) + 'T15:00:00-03:00')
    const historyPage = await reports.appointmentsInPeriod(db, branch, { date_from: day(0), date_to: day(0) }, afterVisit)
    assert.equal(historyPage.items.find(item => item.row.id === pastToday.id).action, 'STATUS')
    let historicalWrites = 0
    const historical = {
      receptionAppointment: async () => structuredClone(pastToday),
      receptionHistory: async () => [structuredClone(pastToday)],
      receptionSetStatus: async (row, status) => {
        assert.equal(row.id, pastToday.id)
        historicalWrites++
        return { ...row, status }
      },
    }
    const pastRequest = { action: 'STATUS', appointmentId: pastToday.id, reason: 'Presença conferida' }
    await assert.rejects(() => lineup.propose(db, historical, branch, 1, { ...pastRequest, status: 'missed' }, afterVisit), /registra chegada/)
    const finalization = await lineup.propose(db, historical, branch, 1, { ...pastRequest, status: 'finished' }, afterVisit)
    assert.equal(historicalWrites, 0)
    assert.equal((await lineup.apply(db, historical, branch, 1, finalization.id, true, afterVisit)).applied, 1)
    assert.equal(historicalWrites, 1)
    const batches = require('../backend/services/receptionAuditBatch')
    const { expenseProfile } = require('../integrations/stenci/receptionExpenseTerms')
    const session = { expense: { id: 'procedure', code: '1000', type: 'session' },
      quantity: 1, factor: 1, unitInsurance: 120, totalInsurance: 120, unitParticular: 0, totalParticular: 0,
      paid: false, return: false, billing: { accountId: null, status: null } }
    const electro = { ...session, expense: { id: 'electro', code: '2000', type: 'procedure' },
      quantity: 2, unitInsurance: 30, totalInsurance: 60 }
    const sessionExpense = expenseProfile({ expenses: [session, electro] })
    const automaticFixtures = Array.from({ length: 4 }, (_, index) => {
      const patientId = id(910 + index), bundleId = id(300 + index * 20)
      const sessions = ['finished', 'missed', 'finished', 'finished', 'finished', 'finished', 'scheduled', 'confirmed', 'scheduled', 'scheduled']
      return sessions.map((status, position) => {
        const date = day(position < 6 ? position - 12 : position - 4)
        return { ...fixture[0], id: id(300 + index * 20 + position), bundleId, patientId,
          status: index === 1 && position === 1 ? 'scheduled' : status, hasExpenses: index === 0 || index === 3,
          ...(index === 0 ? sessionExpense : {}),
          date, startAt: date + 'T13:00', endAt: date + 'T13:01', patientName: `Automático ${index + 1}`, current: position + 1, total: sessions.length }
      })
    })
    const evaluations = automaticFixtures.map((series, index) => ({ ...series[0], id: id(400 + index), bundleId: null, date: day(-15),
      startAt: day(-15) + 'T13:00', endAt: day(-15) + 'T13:01', evaluation: true, physio: false }))
    await db('reception_audit_appointments').insert([...automaticFixtures.flat(), ...evaluations].map(row => ({
      branch_id: branch, appointment_id: row.id, patient_id: row.patientId, service_date: row.date, snapshot: JSON.stringify(row), status: row.status,
    })))
    const candidates = [12, 14].map(offset => {
      const date = day(offset)
      return { date, startDate: date + 'T13:00', endDate: date + 'T13:01', scheduleId: fixture[0].scheduleId,
        professionalId: fixture[0].professionalId, scheduleName: 'Agenda lotes', professionalName: 'Fisio simulado' }
    })
    const bookedDates = new Set()
    let automaticPosts = 0
    let finishFirstSearch
    const firstSearch = new Promise(resolve => { finishFirstSearch = resolve })
    let holdSearch = true
    const batchConnector = {
      receptionSeries: async (_locator, patientId) => structuredClone(automaticFixtures.find(items => items[0].patientId === patientId)),
      receptionHistory: async patientId => structuredClone([
        ...automaticFixtures.find(items => items[0].patientId === patientId), ...evaluations.filter(row => row.patientId === patientId),
      ]),
      receptionSlots: async (_rows, count, _time, excluded, options = {}) => {
        const targets = candidates.filter(slot => !bookedDates.has(slot.date) && !excluded(slot)).slice(0, count)
        if (options.onProgress) {
          await options.onProgress({ date: candidates[0].date, index: 1, total: candidates.length, found: 0, needed: count })
          if (holdSearch) {
            holdSearch = false
            await firstSearch
          }
        }
        return targets
      },
      receptionVerifySlots: async (_rows, targets) => assert.ok(targets.every(slot => !bookedDates.has(slot.date))),
      receptionSetStatus: async (source, status, mode) => {
        const item = automaticFixtures.flat().find(row => row.id === source.id)
        assert.equal(item.status, 'scheduled')
        assert.equal(mode, 'past')
        assert.equal(status, 'missed')
        item.status = status
        return { id: item.id, status }
      },
      replicateAppointment: async (source, target, patientId, options) => {
        const items = automaticFixtures.find(rows => rows[0].patientId === patientId)
        assert.equal(source.appointmentId, items[1].id)
        assert.equal(items[1].status, 'missed')
        assert.equal(options.preservePastSource, false)
        assert.equal(options.appendOnly, false)
        assert.equal(options.expectedExpenseTerms, items[0].patientId === id(910) ? sessionExpense.expenseTerms : null)
        assert.ok(!bookedDates.has(target.date))
        const current = items.length + 1, appointmentId = id(500 + automaticPosts++)
        bookedDates.add(target.date)
        items.forEach(row => { row.total = current })
        items.push({ ...items[0], id: appointmentId, date: target.date, startAt: target.startDate, endAt: target.endDate,
          status: 'scheduled', current, total: current })
        return { appointmentId, status: 'scheduled', startDate: target.startDate, endDate: target.endDate, bundle: { current, total: current }, total: current,
          expenseRevision: items[0].expenseRevision }
      },
    }
    const single = await lineup.propose(db, batchConnector, branch, 1, { action: 'REPLACE', automatic: true, appointmentId: automaticFixtures[0][6].id })
    assert.equal(single.rows.length, 1)
    assert.equal(single.preservesPastStatuses, false)
    assert.equal(single.preservesExpenses, true)
    assert.equal((await lineup.propose(db, batchConnector, branch, 1,
      { action: 'REPLACE', appointmentId: automaticFixtures[0][6].id })).preservesExpenses, true)
    await assert.rejects(() => lineup.propose(db, { ...batchConnector, receptionSlots: async () => [] }, branch, 1,
      { action: 'REPLACE', automatic: true, appointmentId: automaticFixtures[0][6].id }), /repor todo o saldo/)
    const automatic = (await reports.report(db, branch)).alerts.filter(alert => alert.type === 'AUTOMATIC')
    assert.equal(automatic.length, 4)
    assert.ok(automatic.every(alert => alert.action === 'REPLACE'))
    const seriesReview = await reports.seriesForAudit(db, branch, automaticFixtures[1][6].id, now)
    assert.equal(seriesReview.complete, true)
    assert.equal(seriesReview.items.length, 11)
    assert.equal(seriesReview.items[0].evaluation, true)
    assert.equal(seriesReview.items[2].position, 2)
    assert.equal(seriesReview.items[2].provisionalMiss, true)
    assert.equal(seriesReview.items[7].selected, true)
    assert.equal(seriesReview.items.at(-1).status, 'scheduled')
    assert.equal((await reports.seriesForAudit(db, branch, automaticFixtures[3][6].id, now)).hasExpenses, true)
    const evaluationReview = await reports.seriesForAudit(db, branch, evaluations[1].id, now)
    assert.equal(evaluationReview.seriesKnown, false)
    assert.deepEqual(evaluationReview.items.map(row => row.id), [evaluations[1].id])
    await assert.rejects(() => reports.seriesForAudit(db, 'other', automaticFixtures[1][6].id, now), { code: 'RECEPTION_APPOINTMENT_NOT_FOUND' })
    const empty = await batches.prepare(db, batchConnector, branch, 1, { search: 'outro paciente' })
    assert.equal(empty.status, 'EMPTY')
    assert.deepEqual(empty.items, [])
    assert.deepEqual(empty.validation, { checking: null, entries: [] })
    const bulk = await batches.prepare(db, batchConnector, branch, 1, { search: 'automático' })
    try {
      let progress
      for (let attempt = 0; attempt < 100; attempt++) {
        progress = await batches.get(db, branch, 1, bulk.id)
        if (progress.validation.checking?.progress) break
        await delay(40)
      }
      assert.equal(progress.status, 'PREPARING')
      assert.deepEqual(progress.items, [])
      assert.equal(progress.validation.checking.phase, 'SLOTS')
      assert.equal(progress.validation.checking.progress.date, candidates[0].date)
      assert.ok(Date.parse(progress.validation.checking.updatedAt) >= Date.parse(progress.validation.checking.startedAt))
      await assert.rejects(() => batches.get(db, branch, 2, bulk.id), { code: 'RECEPTION_BATCH_NOT_FOUND' })
    } finally { finishFirstSearch() }
    const waitForBulk = async (status, batchId = bulk.id) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await batches.get(db, branch, 1, batchId)
        if (result.status !== status) return result
        await delay(40)
      }
      throw Error('O lote não terminou')
    }
    const ready = await waitForBulk('PREPARING')
    assert.equal(ready.status, 'READY')
    assert.equal(ready.total, 4)
    assert.equal(ready.items.length, 2)
    assert.ok(ready.items.every(item => item.anchorId === item.appointment.id && !item.remaining))
    assert.equal((await batches.prepare(db, batchConnector, branch, 1, { search: 'automático' })).id, bulk.id)
    assert.equal(ready.skipped.length, 2)
    assert.equal(ready.validation.checking, null)
    assert.deepEqual(ready.validation.entries.map(entry => entry.position), [1, 2, 3, 4])
    assert.equal(ready.validation.entries.filter(entry => entry.outcome === 'INCLUDED').length, 2)
    assert.ok(ready.validation.entries.some(entry => entry.outcome === 'EXCLUDED' && entry.phase === 'PROCEDURE' && /procedimentos ou valores/.test(entry.detail)))
    assert.ok(ready.validation.entries.every(entry => Date.parse(entry.finishedAt) >= Date.parse(entry.startedAt) && !('proposalId' in entry)))
    assert.ok(ready.skipped.some(item => /procedimentos ou valores/.test(item.detail)))
    assert.equal(ready.items.filter(item => item.preservesExpenses).length, 1)
    assert.ok(ready.items.every(item => !('proposalId' in item)))
    assert.equal(new Set(ready.items.flatMap(item => item.rows.map(row => row.startAt))).size, 2)
    await assert.rejects(() => batches.prepare(db, batchConnector, branch, 1, { anchorIds: ['invalid'] }), { code: 'RECEPTION_BATCH_INVALID' })
    const one = await batches.prepare(db, batchConnector, branch, 1, { anchorIds: [ready.items[0].anchorId] })
    assert.equal(one.total, 1)
    assert.notEqual(one.id, bulk.id)
    let oneResult = one
    for (let attempt = 0; attempt < 100 && oneResult.status === 'PREPARING'; attempt++) {
      await delay(40)
      oneResult = await batches.get(db, branch, 1, one.id)
    }
    assert.equal(oneResult.status, 'READY')
    assert.deepEqual(oneResult.items.map(item => item.anchorId), [ready.items[0].anchorId])
    let releaseRead
    let confirmStopped
    const inFlightRead = new Promise(resolve => { releaseRead = resolve })
    const stoppedRead = new Promise(resolve => { confirmStopped = resolve })
    let seriesReads = 0
    const cancelConnector = { ...batchConnector, receptionSeries: async (locator, patientId, bundleId, checkActive) => {
      if (++seriesReads === 2) {
        await inFlightRead
        try { await checkActive() }
        finally { confirmStopped() }
      }
      return batchConnector.receptionSeries(locator, patientId, bundleId)
    } }
    const cancelable = await batches.prepare(db, cancelConnector, branch, 1, { anchorIds: automatic.map(row => row.anchorId) })
    let beforeCancel
    try {
      for (let attempt = 0; attempt < 100 && seriesReads < 2; attempt++) await delay(40)
      assert.equal(seriesReads, 2)
      beforeCancel = await batches.get(db, branch, 1, cancelable.id)
      assert.equal(beforeCancel.prepared, 1)
      await assert.rejects(() => batches.cancel(db, branch, 2, cancelable.id), { code: 'RECEPTION_BATCH_NOT_FOUND' })
      const canceled = await batches.cancel(db, branch, 1, cancelable.id)
      assert.equal(canceled.status, 'CANCELED')
      assert.deepEqual(canceled.validation, { checking: null, entries: beforeCancel.validation.entries })
      assert.deepEqual(canceled.items, [])
      assert.equal((await batches.cancel(db, branch, 1, cancelable.id)).status, 'CANCELED')
      assert.equal((await batches.approve(db, cancelConnector, branch, 1, cancelable.id, true)).status, 'CANCELED')
    } finally { releaseRead() }
    await stoppedRead
    assert.equal(seriesReads, 2)
    assert.equal((await batches.get(db, branch, 1, cancelable.id)).status, 'CANCELED')
    assert.equal(automaticPosts, 0)
    await assert.rejects(() => batches.approve(db, batchConnector, branch, 1, bulk.id, false), { code: 'RECEPTION_BATCH_INVALID' })
    await assert.rejects(() => batches.approve(db, batchConnector, branch, 2, bulk.id, true), { code: 'RECEPTION_BATCH_NOT_FOUND' })
    await assert.rejects(() => lineup.startApply(db, batchConnector, branch, 1, bulk.id, true), { code: 'RECEPTION_PROPOSAL_CHANGED' })
    await assert.rejects(() => batches.approve(db, batchConnector, branch, 1, bulk.id, true, new Date(), [id(10101)]), { code: 'RECEPTION_BATCH_INVALID' })
    const readyAnchors = ready.items.map(item => item.anchorId)
    await Promise.all(readyAnchors.map(() => batches.approve(db, batchConnector, branch, 1, bulk.id, true, new Date(), readyAnchors)))
    const bulkResult = await waitForBulk('PENDING')
    assert.equal(bulkResult.status, 'SUCCEEDED')
    assert.equal(bulkResult.applied, 2)
    assert.equal(automaticPosts, 2)
    await assert.rejects(() => lineup.apply(db, batchConnector, branch, 1, single.id, true), { code: 'RECEPTION_PROPOSAL_CHANGED' })
    assert.equal(automaticFixtures[1][1].status, 'missed')
    assert.equal((await reports.report(db, branch)).alerts.filter(alert => alert.type === 'AUTOMATIC').length, 2)
    const [eligibleAnchor, blockedAnchor] = automaticFixtures.slice(2).map(series => series[6].id)
    await db('patients').insert({ id: 42, external_id: automaticFixtures[2][0].patientId, external_source: 'STENCI' })
    await db('guide_processes').insert({ id: 42, patient_id: 42, guide_number: 1, authorized_sessions: 9,
      treatment_status: 'IN_PROGRESS', authorization_status: 'DENIED' })
    const detected = (await reports.report(db, branch)).alerts.filter(alert => alert.anchorId === eligibleAnchor)
    assert.ok(detected.some(alert => alert.type === 'REVIEW' && alert.action === 'GUIDE'))
    assert.ok(detected.some(alert => alert.type === 'AUTOMATIC' && alert.action === 'REPLACE' && alert.balance.target === 10))
    const input = { execute: true, anchorIds: [eligibleAnchor, blockedAnchor] }
    await assert.rejects(() => batches.prepare(db, batchConnector, branch, 1, input), { code: 'RECEPTION_APPLY_DISABLED' })
    const check = await lineup.automaticReview(db, batchConnector, branch, eligibleAnchor)
    assert.equal(check.candidate, true)
    assert.equal(check.balance.target, 10)
    assert.match(check.issue, /vagas normais/)
    const shortage = await batches.prepare(db, batchConnector, branch, 1, { execute: true, anchorIds: [eligibleAnchor] }, new Date(), () => true)
    const shortageResult = await waitForBulk('PENDING', shortage.id)
    assert.equal(shortageResult.status, 'EMPTY')
    assert.equal(shortageResult.skipped[0].code, 'RECEPTION_FIT_IN_REVIEW')
    assert.equal(shortageResult.applied, 0)
    assert.equal(automaticPosts, 2)
    const date = day(16)
    candidates.push({ ...candidates[0], date, startDate: date + 'T13:00', endDate: date + 'T13:01' })
    const pendingOperationKey = 'test:previous-replacement-pending'
    const pendingSource = automaticFixtures[2][1]
    const originalStatus = pendingSource.status
    await db('whatsapp_stenci_operations').insert({ branch_id: branch, operation_key: pendingOperationKey,
      kind: 'SERIES_REPLACEMENT', request_hash: 'test', status: 'PENDING', source_appointment_id: pendingSource.id })
    const blockedByReceipt = (await reports.report(db, branch)).alerts.find(alert => alert.type === 'AUTOMATIC' && alert.anchorId === eligibleAnchor)
    assert.equal(blockedByReceipt.action, null)
    assert.match(blockedByReceipt.automaticIssue, /operação de agendamento/)
    let blockedReads = 0
    const blockedConnector = { ...batchConnector, receptionSeries: async (...args) => {
      blockedReads++
      return batchConnector.receptionSeries(...args)
    } }
    const blockedRequest = await batches.prepare(db, blockedConnector, branch, 1, { execute: true, anchorIds: [eligibleAnchor] }, new Date(), () => true)
    assert.equal(blockedRequest.status, 'PENDING')
    const blockedResult = await waitForBulk('PENDING', blockedRequest.id)
    assert.equal(blockedResult.status, 'EMPTY')
    assert.equal(blockedResult.applied, 0)
    assert.match(blockedResult.skipped[0].detail, /operação de agendamento/)
    assert.equal(blockedReads, 1)
    assert.equal(automaticPosts, 2)
    assert.equal(pendingSource.status, originalStatus)
    await db('whatsapp_stenci_operations').where({ branch_id: branch, operation_key: pendingOperationKey }).delete()
    await db('reception_audit_guide_links').insert({ branch_id: branch, bundle_id: automaticFixtures[2][0].bundleId,
      process_id: 42, linked_by: 1, linked_at: now })
    const obsolete = await lineup.propose(db, batchConnector, branch, 1, { action: 'REPLACE', automatic: true, appointmentId: eligibleAnchor })
    const record = await db('reception_audit_proposals').where({ id: obsolete.id }).first('snapshot')
    const oldPlan = JSON.parse(record.snapshot)
    delete oldPlan.automaticPolicy
    await db('reception_audit_proposals').where({ id: obsolete.id }).update({ snapshot: JSON.stringify(oldPlan) })
    await assert.rejects(() => lineup.apply(db, batchConnector, branch, 1, obsolete.id, true), { code: 'RECEPTION_PROPOSAL_CHANGED' })

    const interruptedSeries = automaticFixtures[2]
    const otherSeries = [-10, -8, -6, 3].map((offset, index, offsets) => {
      const date = day(offset)
      return { ...interruptedSeries[0], id: id(740 + index), bundleId: id(740), scheduleId: id(744), date,
        startAt: date + 'T09:00', endAt: date + 'T09:01', status: index < 3 ? 'missed' : 'scheduled',
        current: index + 1, total: offsets.length }
    })
    const absentConnector = { ...batchConnector, receptionHistory: async patientId => [
      ...await batchConnector.receptionHistory(patientId), ...otherSeries.filter(row => row.patientId === patientId),
    ] }
    const beforeAbsences = await lineup.propose(db, batchConnector, branch, 1, { action: 'REPLACE', automatic: true, appointmentId: eligibleAnchor })
    const updatedReview = await lineup.automaticReview(db, absentConnector, branch, eligibleAnchor)
    assert.equal(updatedReview.candidate, false)
    assert.match(updatedReview.issue, /Faltas consecutivas/)
    await assert.rejects(() => lineup.propose(db, absentConnector, branch, 1,
      { action: 'REPLACE', automatic: true, appointmentId: eligibleAnchor }), { code: 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE' })
    await assert.rejects(() => lineup.apply(db, absentConnector, branch, 1, beforeAbsences.id, true),
      { code: 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE' })
    assert.equal(automaticPosts, 2)
    await saveSeries(otherSeries)
    await db('reception_audit_days').where({ branch_id: branch }).whereBetween('service_date', [otherSeries[0].date, day(0)])
      .update({ collected_at: new Date(), error_code: null })
    const excluded = await batches.prepare(db, absentConnector, branch, 1, { execute: true, anchorIds: [eligibleAnchor] }, new Date(), () => true)
    assert.equal(excluded.status, 'EMPTY')
    assert.match(excluded.skipped[0].detail, /Faltas consecutivas/)
    assert.equal(automaticPosts, 2)
    await db('reception_audit_appointments').where({ branch_id: branch }).whereIn('appointment_id', otherSeries.map(row => row.id)).delete()

    async function saveSeries(items) {
      await db('reception_audit_appointments').insert(items.map(row => ({ branch_id: branch, appointment_id: row.id,
        patient_id: row.patientId, service_date: row.date, status: row.status, snapshot: JSON.stringify(row),
      }))).onConflict(['branch_id', 'appointment_id']).merge()
    }
    function addReplica(items, target, appointmentId) {
      const total = items.length + 1
      items.forEach(row => { row.total = total })
      const row = { ...items[0], id: appointmentId, status: 'scheduled', date: target.date,
        startAt: target.startDate, endAt: target.endDate, current: total, total }
      items.push(row)
      bookedDates.add(target.date)
      return row
    }
    async function seedInterrupted(planId, steps, confirmed, parentStatus = 'PENDING', childStatus = 'PENDING') {
      const parentKey = `reception:${planId}`
      const old = new Date(Date.now() - 180_000)
      const base = { branch_id: branch, request_hash: 'test', created_at: old, updated_at: old }
      const childKeys = steps.map((_, index) => `${parentKey}:replace:${index}`)
      await db('whatsapp_stenci_operations').insert([
        { ...base, operation_key: parentKey, kind: 'RECEPTION_REPLACE', status: parentStatus },
        ...steps.map(({ source, target }, index) => ({ ...base, operation_key: childKeys[index], kind: 'SERIES_REPLACEMENT',
          source_appointment_id: source.id, status: confirmed[index] ? 'SUCCEEDED' : childStatus,
          request_snapshot: JSON.stringify({ proposalId: parentKey, source: { appointmentId: source.id }, target }),
          result_snapshot: confirmed[index] ? JSON.stringify({ appointmentId: confirmed[index].id, reconciled: true }) : null,
        })),
      ])
      const last = steps.at(-1)
      const lastKey = childKeys.at(-1)
      const locks = [{ target_key: `${branch}:replacement:${last.source.id}`, operation_key: lastKey },
        { target_key: `${branch}:${last.target.scheduleId}:${last.target.startDate}`, operation_key: lastKey }]
      if (parentStatus === 'PENDING') locks.push({ target_key: `${branch}:reception-patient:${last.source.patientId}`, operation_key: parentKey })
      await db('whatsapp_stenci_slot_locks').insert(locks.map(lock => ({ ...lock, expires_at: old })))
      return { parentKey, lastKey }
    }
    const secondDate = day(18)
    candidates.push({ ...candidates[0], date: secondDate, startDate: secondDate + 'T13:00', endDate: secondDate + 'T13:01' })
    interruptedSeries[2].status = 'missed'
    await saveSeries(interruptedSeries)
    const oldProposal = await lineup.propose(db, batchConnector, branch, 1, { action: 'REPLACE', automatic: true, appointmentId: eligibleAnchor })
    const originalSteps = JSON.parse((await db('reception_audit_proposals').where({ id: oldProposal.id }).first('snapshot')).snapshot).steps
    assert.equal(originalSteps.length, 2)
    const firstReplacement = addReplica(interruptedSeries, originalSteps[0].target, id(1201))
    await saveSeries(interruptedSeries)
    const { parentKey, lastKey } = await seedInterrupted(oldProposal.id, originalSteps, [firstReplacement])
    const recoveryCandidate = (await reports.report(db, branch)).alerts.find(alert => alert.type === 'AUTOMATIC' && alert.anchorId === eligibleAnchor)
    assert.equal(recoveryCandidate.action, 'REPLACE')
    assert.equal(recoveryCandidate.balance.deficit, 1)
    assert.match(recoveryCandidate.automaticIssue, /verificar a tentativa anterior/)
    let targetReads = 0
    let inconsistentTarget = true
    const recoveryConnector = { ...batchConnector, receptionReplacementTarget: async (target, patientId) => {
      assert.equal(patientId, interruptedSeries[0].patientId)
      assert.deepEqual(target, originalSteps[1].target)
      targetReads++
      return inconsistentTarget ? [{ id: id(1202) }] : []
    } }
    const attempt = () => batches.prepare(db, recoveryConnector, branch, 1, { execute: true, anchorIds: [eligibleAnchor] }, new Date(), () => true)
    const parentRecord = () => db('whatsapp_stenci_operations').where({ branch_id: branch, operation_key: parentKey })
    await parentRecord().update({ updated_at: new Date() })
    const concurrent = await attempt()
    assert.match((await waitForBulk('PENDING', concurrent.id)).skipped[0].detail, /ainda está em execução/)
    assert.equal(targetReads, 0)
    await parentRecord().update({ updated_at: new Date(Date.now() - 180_000) })
    const divergent = await attempt()
    assert.match((await waitForBulk('PENDING', divergent.id)).skipped[0].detail, /diverge da reposição anterior/)
    assert.equal(targetReads, 1)
    assert.equal((await db('whatsapp_stenci_slot_locks').where({ operation_key: lastKey })).length, 2)
    assert.equal(automaticPosts, 2)

    inconsistentTarget = false
    const previewRecovery = await lineup.automaticReview(db, recoveryConnector, branch, eligibleAnchor)
    assert.equal(previewRecovery.issue, null)
    assert.equal(previewRecovery.rows.length, 1)
    assert.equal(previewRecovery.balance.deficit, 1)
    assert.equal((await db('whatsapp_stenci_operations').where({ operation_key: lastKey }).first('status')).status, 'PENDING')
    assert.equal((await db('whatsapp_stenci_slot_locks').where({ operation_key: lastKey })).length, 2)
    const direct = await batches.prepare(db, recoveryConnector, branch, 1, input, new Date(), () => true)
    assert.equal(direct.status, 'PENDING')
    const directResult = await waitForBulk('PENDING', direct.id)
    assert.equal(directResult.status, 'PARTIAL', JSON.stringify(directResult.skipped.map(({ code, detail }) => ({ code, detail }))))
    assert.equal(directResult.applied, 1)
    assert.equal(directResult.items[0].result.status, 'SUCCEEDED')
    assert.match(directResult.skipped[0].detail, /procedimentos ou valores/)
    assert.equal(automaticPosts, 3)
    assert.equal(targetReads, 3)
    assert.equal(interruptedSeries.length, 12)
    assert.equal(interruptedSeries.filter(row => row.id === firstReplacement.id).length, 1)
    assert.deepEqual(JSON.parse((await parentRecord().first('result_snapshot')).result_snapshot), { status: 'PARTIAL', applied: 1, intended: 2, markedMissed: 0 })
    assert.equal((await db('whatsapp_stenci_operations').where({ operation_key: lastKey }).first('status')).status, 'FAILED')
    assert.equal((await db('whatsapp_stenci_slot_locks').whereIn('operation_key', [lastKey, parentKey])).length, 0)
    const resolved = await lineup.automaticReview(db, batchConnector, branch, eligibleAnchor)
    assert.equal(resolved.candidate, false)
    assert.equal(resolved.balance.deficit, 0)

    const existingSeries = automaticFixtures[3]
    existingSeries.forEach(row => { row.hasExpenses = false })
    await saveSeries(existingSeries)
    const thirdDate = day(20)
    candidates.push({ ...candidates[0], date: thirdDate, startDate: thirdDate + 'T13:00', endDate: thirdDate + 'T13:01' })
    const ambiguousProposal = await lineup.propose(db, batchConnector, branch, 1, { action: 'REPLACE', automatic: true, appointmentId: blockedAnchor })
    const ambiguousSteps = JSON.parse((await db('reception_audit_proposals').where({ id: ambiguousProposal.id }).first('snapshot')).snapshot).steps
    const alreadyBooked = addReplica(existingSeries, ambiguousSteps[0].target, id(1203))
    const ambiguous = await seedInterrupted(ambiguousProposal.id, ambiguousSteps, [], 'SUCCEEDED', 'AMBIGUOUS')
    const alreadyDone = await batches.prepare(db, { ...batchConnector, receptionReplacementTarget: async () => [alreadyBooked] },
      branch, 1, { execute: true, anchorIds: [blockedAnchor] }, new Date(), () => true)
    const alreadyDoneResult = await waitForBulk('PENDING', alreadyDone.id)
    assert.match(alreadyDoneResult.skipped[0].detail, /já registra o saldo completo/)
    assert.equal(automaticPosts, 3)
    assert.equal((await db('whatsapp_stenci_operations').where({ operation_key: ambiguous.lastKey }).first('result_appointment_id')).result_appointment_id, alreadyBooked.id)

    const interruptedBatchId = randomUUID(), reviewProposalId = randomUUID()
    const plannedSlots = ['2026-12-09T09:34', '2026-12-11T09:33'].map(startAt => ({ id: startAt, startAt }))
    await db('reception_audit_proposals').insert({ id: interruptedBatchId, branch_id: branch, actor_id: 1,
      snapshot: JSON.stringify({ action: 'BULK_REPLACE', execute: true, total: 1, review: [
        { proposalId: reviewProposalId, anchorId: eligibleAnchor, rows: plannedSlots },
      ] }), expires_at: new Date(Date.now() + 60_000), started_at: new Date(), execution_state: 'PENDING' })
    const receipt = (index, status, result = null) => ({ branch_id: branch, operation_key: `reception:${reviewProposalId}:replace:${index}`,
      kind: 'SERIES_REPLACEMENT', request_hash: 'test', status, result_snapshot: JSON.stringify(result) })
    const confirmedResult = { reconciled: true, appointmentId: id(1101), startDate: plannedSlots[0].startAt }
    await db('whatsapp_stenci_operations').insert([
      receipt(0, 'SUCCEEDED', confirmedResult), receipt(1, 'PENDING'),
    ])
    const inProgress = await batches.get(db, branch, 1, interruptedBatchId)
    assert.equal(inProgress.status, 'PENDING')
    assert.equal(inProgress.applied, 1)
    assert.equal(inProgress.items[0].result, null)
    assert.deepEqual(inProgress.items[0].slotReceipts, ['CONFIRMED', 'PENDING'])
    const priorProcess = new Date(Date.now() - process.uptime() * 1000 - 2000)
    await db('reception_audit_proposals').where({ id: interruptedBatchId }).update({ started_at: priorProcess })
    const uncertain = await batches.get(db, branch, 1, interruptedBatchId)
    assert.equal(uncertain.status, 'UNCERTAIN')
    assert.equal(uncertain.applied, 1)
    await db('whatsapp_stenci_operations').where({ branch_id: branch, operation_key: receipt(1).operation_key })
      .update({ status: 'SUCCEEDED', result_snapshot: JSON.stringify({ ...confirmedResult, appointmentId: id(1102) }) })
    const mismatched = await batches.get(db, branch, 1, interruptedBatchId)
    assert.equal(mismatched.applied, 1)
    assert.deepEqual(mismatched.items[0].slotReceipts, ['CONFIRMED', null])
    console.log('PASS automatic reception correction: read-only review, direct execution, unique slots and rejection of obsolete or blocked series.')
    console.log('PASS reception audit MySQL: contact callbacks/idempotency/isolation, timeline after cancellation, durable final notice, missing configuration, stable retry, accepted versus delivered/read, explicit consent and corrections with simulated Stenci only.')
  } finally {
    if (db) await db.destroy()
    if (created && /^realmed_verify_reception_[0-9a-f]{16}$/.test(database)) await admin.query('DROP DATABASE ??', [database])
    await admin.end()
  }
}
main().catch(error => { console.error(error.code || error.name, error.message); process.exitCode = 1 })
