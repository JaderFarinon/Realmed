const test = require('node:test')
const assert = require('node:assert/strict')
const { equalSecret } = require('../middleware/serviceAuth')
const { normalizeEvent, normalizeAbsenceChoice, normalizeSurvey, validateResumptionSource } = require('../services/whatsappAutomation')
const { createWhatsAppStenci } = require('../services/whatsappStenci')

test('live appointment contact is read from Stenci without persisting personal fields in write receipts',async()=>{
 const source={id:'a'.repeat(24),scheduleId:'b'.repeat(24),patient:{id:'c'.repeat(24),name:'Nome anterior'},startDate:'2026-11-27T08:00',endDate:'2026-11-27T08:20',status:'scheduled'};
 let contactReads=0;
 const connector=createWhatsAppStenci({env:{STENCI_FISIO_USERNAME:'test',STENCI_FISIO_PASSWORD:'test'},configFactory:()=>({}),serviceFactory:()=>({authenticateUser:async()=>{},logout:async()=>{},client:{request:async path=>{
   if(path==='/v1/calendar')return {items:[source]};
   assert.equal(path,'/v1/patients/'+source.patient.id);contactReads++;return {name:'Paciente de teste',cellphone:'41999991234',patient:{insurance:{id:'insurance'}},notes:'PRIVATE',identity:{value:'PRIVATE'},birthDate:'PRIVATE'};
 }}})});
 const locator={appointmentId:source.id,scheduleId:source.scheduleId,date:'2026-11-27'};
 const receipt=await connector.readAppointment(locator);assert.equal(contactReads,0);assert.ok(!('phone'in receipt));assert.ok(!('patientName'in receipt));
 const live=await connector.readAppointment(locator,{includeContact:true});assert.equal(contactReads,1);assert.equal(live.phone,'41999991234');assert.equal(live.patientName,'Paciente de teste');assert.equal(live.contactChecked,true);assert.ok(!JSON.stringify(live).includes('PRIVATE'));
 const inspected=await connector.inspectSchedulePeriod({scheduleId:source.scheduleId,professionalId:'d'.repeat(24),startDate:source.startDate,endDate:source.endDate});assert.equal(inspected.appointments[0].phone,'41999991234');assert.equal(inspected.appointments[0].patientName,'Paciente de teste');assert.ok(!JSON.stringify(inspected).includes('PRIVATE'));
});

test('chatbot service secrets use exact comparison without accepting missing values', () => {
  assert.equal(equalSecret('secret-value', 'secret-value'), true)
  assert.equal(equalSecret('secret-value', 'secret-other'), false)
  assert.equal(equalSecret('', 'secret-value'), false)
  assert.equal(equalSecret('secret-value', ''), false)
})

test('WhatsApp events validate period, campaign text and explicit audience fields', () => {
  const event = normalizeEvent({
    type: 'campaign', name: 'Outubro Rosa', startDate: '2026-10-01', endDate: '2026-10-31',
    message: 'Mensagem aprovada', status: 'draft', sendAt: '2026-10-01T08:00', sendDeadlineAt: '2026-10-01T18:00',
    audience: { patientStatus: 'active', gender: 'female', ageMin: 18, ageMax: 80, services: ['Pilates', 'Pilates'] },
  })
  assert.equal(event.type, 'CAMPAIGN')
  assert.deepEqual(JSON.parse(event.audience), { patientStatus: 'ACTIVE', gender: 'FEMALE', ageMin: 18, ageMax: 80, services: ['Pilates'] })
  assert.throws(() => normalizeEvent({ type: 'campaign', name: 'Sem texto', startDate: '2026-10-01', endDate: '2026-10-31' }), error => error.status === 422)
  assert.throws(() => normalizeEvent({ type: 'holiday', name: 'Inválido', startDate: '2026-12-02', endDate: '2026-12-01' }), error => error.status === 422)
})

test('absence responses and final survey accept only closed business values', () => {
  assert.equal(normalizeAbsenceChoice('stop_treatment'), 'STOP_TREATMENT')
  assert.throws(() => normalizeAbsenceChoice('charge-now'), error => error.status === 422)
  assert.deepEqual(normalizeSurvey({ structureRating: 5, serviceRating: 4, professionalsRating: 5, overallRating: 5, wouldRecommend: 9, comment: 'Muito bom' }), {
    structureRating: 5, serviceRating: 4, professionalsRating: 5, overallRating: 5, wouldRecommend: 9, comment: 'Muito bom',
  })
  assert.throws(() => normalizeSurvey({ structureRating: 6, serviceRating: 4, professionalsRating: 5, overallRating: 5, wouldRecommend: 9 }), error => error.status === 422)
})

test('resumption sources must belong to the case snapshot and cannot be reused', () => {
  const caseRow = { patient_external_id: 'patient-a', absence_snapshot: JSON.stringify({ history: [{ id: 'miss-a', date: '2026-11-17', source_schedule_id: 'schedule-a', schedule_ids: ['schedule-a'] }] }) }
  const used = new Set()
  assert.equal(validateResumptionSource(caseRow, { appointmentId: 'miss-a', date: '2026-11-17', scheduleId: 'schedule-a' }, used).id, 'miss-a')
  assert.throws(() => validateResumptionSource(caseRow, { appointmentId: 'miss-a', date: '2026-11-17', scheduleId: 'schedule-a' }, used), error => error.code === 'RESUMPTION_SOURCE_MISMATCH')
  assert.throws(() => validateResumptionSource(caseRow, { appointmentId: 'miss-other', date: '2026-11-17', scheduleId: 'schedule-a' }, new Set()), error => error.code === 'RESUMPTION_SOURCE_MISMATCH')
})

test('recommendation accepts integer scores 1 through 10, never boolean or implicit conversion',()=>{
 const base={structureRating:5,serviceRating:4,professionalsRating:5,overallRating:4}
 for(let score=1;score<=10;score++)assert.equal(normalizeSurvey({...base,wouldRecommend:score}).wouldRecommend,score)
 for(const score of [true,false,0,-1,11,8.5,'9',null,undefined,NaN,Infinity])assert.throws(()=>normalizeSurvey({...base,wouldRecommend:score}),e=>e.code==='SURVEY_RECOMMENDATION_INVALID')
})

test('Stenci writes revalidate a free slot, copy the source and reconcile through the calendar', async () => {
  const sourceId = 'a'.repeat(24), sourceSchedule = 'b'.repeat(24), targetSchedule = 'c'.repeat(24), professionalId = 'd'.repeat(24), patientId = 'e'.repeat(24)
  const calendars = new Map([
    [`2026-11-17:${sourceSchedule}`, [{ id: sourceId, key: 'f'.repeat(32), scheduleId: sourceSchedule, startDate: '2026-11-17T08:00', endDate: '2026-11-17T08:01', status: 'missed', isSlot: false, patient: { id: patientId, name: 'Paciente' }, professional: { id: professionalId }, insurance: { id: 'insurance', planId: 'plan' }, expenses: [{ expense: { id: 'expense' } }], reserves: 1 }]],
    [`2026-11-18:${targetSchedule}`, [{ scheduleId: targetSchedule, startDate: '2026-11-18T09:00', endDate: '2026-11-18T09:01', status: 'available', isSlot: false, available: { professionals: [{ id: professionalId, specialties: ['223605'] }], insurancePlans: ['plan'] } }]],
  ])
  const calls = []
  const serviceFactory = () => ({
    authenticateUser: async () => {}, logout: async () => {},
    client: { request: async (path, options = {}) => {
      calls.push([path, options.method || 'GET'])
      if (path === '/v1/calendar') return { items: calendars.get(`${options.query.date}:${options.query.scheduleId}`) || [] }
      if (path === '/v1/appointments' && options.method === 'POST') {
        const created = { ...options.body, id: '1'.repeat(24), key: '2'.repeat(32), patient: options.body.patient, status: 'scheduled', isSlot: false }
        calendars.set(`2026-11-18:${targetSchedule}`, [created])
        return created
      }
      throw new Error(`Unexpected ${options.method || 'GET'} ${path}`)
    } },
  })
  const connector = createWhatsAppStenci({ env: { STENCI_FISIO_USERNAME: 'test', STENCI_FISIO_PASSWORD: 'secret' }, configFactory: () => ({}), serviceFactory })
  const result = await connector.copyAppointment({ appointmentId: sourceId, date: '2026-11-17', scheduleId: sourceSchedule }, { scheduleId: targetSchedule, professionalId, startDate: '2026-11-18T09:00', endDate: '2026-11-18T09:01' })
  assert.equal(result.appointmentId, '1'.repeat(24))
  assert.equal(result.patientId, patientId)
  assert.ok(calls.some(([path, method]) => path === '/v1/appointments' && method === 'POST'))
  await assert.rejects(() => connector.copyAppointment({ appointmentId: sourceId, date: '2026-11-17', scheduleId: sourceSchedule }, { scheduleId: targetSchedule, professionalId, startDate: '2026-11-18T09:00', endDate: '2026-11-18T09:01' }, '9'.repeat(24)), error => error.code === 'RESUMPTION_PATIENT_MISMATCH')
})

test('Stenci fit-in uses the captured slot contract and reconciles the duplicated minute', async () => {
  const sourceId = 'a'.repeat(24), scheduleId = 'b'.repeat(24), professionalId = 'c'.repeat(24), patientId = 'd'.repeat(24)
  const source = { id: sourceId, key: 'e'.repeat(32), scheduleId, startDate: '2026-11-23T11:00', endDate: '2026-11-23T11:01', status: 'rescheduled', isSlot: false,
    patient: { id: patientId, name: 'Paciente' }, professional: { id: professionalId, name: 'Fisio', specialty: { id: 'specialty' } }, insurance: { id: 'insurance', planId: 'plan' }, expenses: [], reserves: 1 }
  const calendars = new Map([
    [`2026-11-23:${scheduleId}`, [source]],
    [`2026-11-25:${scheduleId}`, [{ id: 'f'.repeat(24), scheduleId, startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:01', status: 'scheduled', isSlot: false, patient: { id: '1'.repeat(24) }, professional: { id: professionalId } }]],
  ])
  let posted
  const serviceFactory = () => ({ authenticateUser: async () => {}, logout: async () => {}, client: { request: async (path, options = {}) => {
    if (path === '/v1/calendar') return { items: calendars.get(`${options.query.date}:${options.query.scheduleId}`) || [] }
    if (path === '/v1/appointments' && options.method === 'POST') {
      posted = options.body
      const created = { ...posted, id: '2'.repeat(24), key: '3'.repeat(32), patient: posted.patient, isSlot: true }
      calendars.get(`2026-11-25:${scheduleId}`).push(created)
      return created
    }
    throw new Error(`Unexpected ${options.method || 'GET'} ${path}`)
  } } })
  const connector = createWhatsAppStenci({ env: { STENCI_FISIO_USERNAME: 'test', STENCI_FISIO_PASSWORD: 'secret' }, configFactory: () => ({}), serviceFactory })
  const result = await connector.copyAppointmentFitIn({ appointmentId: sourceId, date: '2026-11-23', scheduleId }, { scheduleId, professionalId, startDate: '2026-11-25T11:00', endDate: '2026-11-25T11:00' }, patientId)
  assert.equal(posted.slot, true)
  assert.equal(posted.startDate, posted.endDate)
  assert.equal(result.appointmentId, '2'.repeat(24))
})

test('Stenci unblock uses the captured DELETE contract and confirms the block left the calendar', async () => {
  const appointmentId = 'a'.repeat(24), scheduleId = 'b'.repeat(24), professionalId = 'c'.repeat(24)
  let calendar = [{ id: appointmentId, key: 'd'.repeat(32), scheduleId, startDate: '2026-11-24T08:00', endDate: '2026-11-24T08:01', status: 'blocked', isSlot: false, patient: null, professional: { id: professionalId } }]
  const calls = []
  const serviceFactory = () => ({ authenticateUser: async () => {}, logout: async () => {}, client: { request: async (path, options = {}) => {
    calls.push([path, options.method || 'GET'])
    if (path === '/v1/calendar') return { items: calendar }
    if (path === `/v1/appointments/${appointmentId}` && options.method === 'DELETE') { calendar = []; return { acknowledged: true, deletedCount: 1 } }
    throw new Error(`Unexpected ${options.method || 'GET'} ${path}`)
  } } })
  const connector = createWhatsAppStenci({ env: { STENCI_FISIO_USERNAME: 'test', STENCI_FISIO_PASSWORD: 'secret' }, configFactory: () => ({}), serviceFactory })
  const result = await connector.releaseBlock({ appointmentId, date: '2026-11-24', scheduleId })
  assert.equal(result.released, true)
  assert.deepEqual(calls.filter(([path]) => path === `/v1/appointments/${appointmentId}`), [[`/v1/appointments/${appointmentId}`, 'DELETE']])
  assert.equal(calls.filter(([path]) => path === '/v1/calendar').length, 2)
})

test('rescheduling exposes only future positions of the original agenda, professional, plan and duration', async () => {
  const scheduleId='b'.repeat(24), professionalId='c'.repeat(24), appointmentId='a'.repeat(24)
  const source={id:appointmentId,key:'e'.repeat(32),scheduleId,startDate:'2026-11-17T08:00',endDate:'2026-11-17T08:20',status:'scheduled',patient:{id:'d'.repeat(24),name:'Protected patient',cellphone:'private'},professional:{id:professionalId},insurance:{planId:'plan'}}
  const slot=(time,end,extra={})=>({scheduleId,startDate:'2030-12-02T'+time,endDate:'2030-12-02T'+end,status:'available',isSlot:false,available:{insurancePlans:['plan'],professionals:[{id:professionalId}]},...extra})
  const rows=[slot('09:00','09:20'),slot('09:20','09:40',{available:{insurancePlans:['other'],professionals:[{id:professionalId}]}}),slot('09:40','10:00',{available:{insurancePlans:['plan'],professionals:[{id:'f'.repeat(24)}]}}),slot('10:00','10:20',{id:'1'.repeat(24),status:'scheduled',patient:{id:'2'.repeat(24)}}),slot('10:20','10:40'),slot('10:30','10:31',{id:'3'.repeat(24),status:'blocked'}),slot('11:00','11:01'),slot('12:00','12:20'),slot('12:00','12:00',{id:'4'.repeat(24),status:'scheduled',isSlot:true,patient:{id:'5'.repeat(24)}})]
  const calls=[]
  const connector=createWhatsAppStenci({env:{STENCI_FISIO_USERNAME:'test',STENCI_FISIO_PASSWORD:'secret'},configFactory:()=>({}),serviceFactory:()=>({authenticateUser:async()=>{},logout:async()=>{},client:{request:async(path,opts)=>{calls.push({path,opts});return {items:opts.query.date==='2026-11-17'?[source]:rows}}}})})
  const result=await connector.rescheduleAvailability({appointmentId,scheduleId,date:'2026-11-17'},['2030-12-02'])
  assert.equal(result.reserved,false);assert.equal(result.durationMinutes,20);assert.equal(result.items.length,1)
  assert.equal(result.items[0].startDate,'2030-12-02T09:00')
  assert.ok(calls.every(x=>x.path==='/v1/calendar'&&!x.opts.method))
  assert.ok(!JSON.stringify(result).includes('Protected patient'));assert.ok(!JSON.stringify(result).includes('private'))
})

test('rescheduling availability rejects inactive sources, invalid dates and incomplete calendar before any write', async () => {
  const scheduleId='b'.repeat(24),appointmentId='a'.repeat(24),locator={scheduleId,appointmentId,date:'2026-11-17'}
  let status='finished', incomplete=false, calls=0
  const source={id:appointmentId,scheduleId,startDate:'2026-11-17T08:00',endDate:'2026-11-17T08:20',patient:{id:'d'.repeat(24)},professional:{id:'c'.repeat(24)},insurance:{planId:'plan'}}
  const connector=createWhatsAppStenci({env:{STENCI_FISIO_USERNAME:'test',STENCI_FISIO_PASSWORD:'secret'},configFactory:()=>({}),serviceFactory:()=>({authenticateUser:async()=>{},logout:async()=>{},client:{request:async(path,opts)=>{calls++;assert.equal(path,'/v1/calendar');assert.ok(!opts.method);return {items:[{...source,status}],hasMore:incomplete}}}})})
  await assert.rejects(()=>connector.rescheduleAvailability(locator,['2030-12-02']),e=>e.code==='STENCI_RESCHEDULE_SOURCE_INACTIVE')
  await assert.rejects(()=>connector.rescheduleAppointment(locator,{}),e=>e.code==='STENCI_RESCHEDULE_SOURCE_INACTIVE')
  const prior=calls;await assert.rejects(()=>connector.rescheduleAvailability(locator,['2030-02-30']));assert.equal(calls,prior)
  status='scheduled';incomplete=true
  await assert.rejects(()=>connector.rescheduleAvailability(locator,['2030-12-02']),e=>e.code==='STENCI_CALENDAR_INVALID')
})
