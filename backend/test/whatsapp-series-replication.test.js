const test = require('node:test')
const assert = require('node:assert/strict')
const { createWhatsAppStenci } = require('../services/whatsappStenci')
const ids = { root:'a'.repeat(24), schedule:'b'.repeat(24), professional:'c'.repeat(24), patient:'d'.repeat(24), plan:'e'.repeat(24) }
const date = '2035-01-08'
const at = n => `${date}T09:${String(n).padStart(2,'0')}`
test('an interrupted validation stops querying the remaining dates of the series', async () => {
 const { readSeries } = require('../services/whatsappSeriesReplication')
 const first = { id: ids.root, bundleId: ids.root, startDate: at(0), scheduleId: ids.schedule, patient: { id: ids.patient } }
 const second = { ...first, id: '1'.repeat(24), startDate: '2035-01-09T09:00' }
 const queried = []
 const checkActive = async () => { if (queried.length) throw Object.assign(Error('Canceled'), { code: 'RECEPTION_BATCH_CANCELED' }) }
 await assert.rejects(() => readSeries({ client: { request: async () => ({ items: [first, second] }) } },
   first, async (_service, day) => { queried.push(day); return [first] }, checkActive), { code: 'RECEPTION_BATCH_CANCELED' })
 assert.deepEqual(queried, [date])
})

function fixture({ timeout = false, corrupt = false, incomplete = false, copiedExpenses = expenses => expenses } = {}) {
 const rows = Array.from({length:10},(_,i)=>({id:i?String(i).repeat(24):ids.root,scheduleId:ids.schedule,startDate:at(i),endDate:at(i+1),status:i===1?'missed':i===2?'patient_canceled':i===3?'rescheduled':'scheduled',bundleId:ids.root,bundle:{current:i+1,total:10},patient:{id:ids.patient,notes:'PRIVATE'},professional:{id:ids.professional,specialty:'223605'},insurance:{planId:ids.plan},expenses:[],isSlot:false}))
 const posts = [], statuses = []
 const target = n => ({scheduleId:ids.schedule,professionalId:ids.professional,startDate:at(n),endDate:at(n+1)})
 const connector = createWhatsAppStenci({env:{STENCI_FISIO_USERNAME:'test',STENCI_FISIO_PASSWORD:'test'},configFactory:()=>({}),serviceFactory:()=>({authenticateUser:async()=>{},logout:async()=>{},client:{request:async(path,options={})=>{
  if(path==='/v1/appointments'){const patientRows=rows.filter(row=>row.patient?.id===ids.patient);return {items:patientRows.map(row=>({...row})),total:patientRows.length+(incomplete?1:0)}}
  if(path==='/v1/calendar')return {items:[...rows,...Array.from({length:7},(_,i)=>10+i).filter(n=>!rows.some(row=>row.startDate===at(n))).map(n=>({...target(n),status:'available',isSlot:false,available:{professionals:[{id:ids.professional,specialties:['223605']}],insurancePlans:[ids.plan]}}))]}
  if(options.method==='PUT'){
   const row=rows.find(row=>path==='/v1/appointments/'+row.id);assert.ok(row);statuses.push(options.body);Object.assign(row,options.body);return {...row}
  }
  if(path==='/v1/multiple-appointments'){
   posts.push(options.body)
   const item=options.body.items[0],total=rows.length+1
   rows.forEach(row=>{row.bundle={...row.bundle,total}})
   rows.push({...rows[0],id:String(total).padStart(24,'0'),startDate:item.startDate.replace(' ','T'),endDate:item.endDate.replace(' ','T'),status:'scheduled',bundle:{current:total,total},bundleId:corrupt?'f'.repeat(24):ids.root,
    expenses:copiedExpenses(structuredClone(rows[0].expenses))})
   if(timeout)throw Error('Network timeout after write')
   return {bundleId:ids.root,status:'OK'}
  }
  throw Error('Unexpected provider operation')
 }}})})
 return {connector,rows,posts,statuses,target,locator:n=>({appointmentId:rows[n].id,date,scheduleId:ids.schedule})}
}

test('native replication preserves three origins and grows the same series from 10 to 13',async()=>{
 const f=fixture()
 for(const [index,n]of [1,2,3].entries()){
  const result=await f.connector.replicateAppointment(f.locator(n),f.target(10+index),ids.patient)
  assert.equal(result.bundleId,ids.root);assert.equal(result.previousTotal,10+index);assert.equal(result.total,11+index)
  assert.equal(result.bundle.current,11+index);assert.equal(result.reconciled,true)
  assert.ok(!JSON.stringify(result).includes('PRIVATE'))
 }
 assert.deepEqual(f.rows.slice(1,4).map(row=>row.status),['missed','patient_canceled','rescheduled'])
 assert.equal(f.rows.length,13);assert.ok(f.rows.every(row=>row.bundle.total===13))
 assert.deepEqual(f.posts[0],{addCurrentAppointment:true,appointmentId:ids.root,defaultExpense:null,items:[{startDate:date+' 09:10',endDate:date+' 09:11',scheduleId:ids.schedule,professionalId:ids.professional,specialty:'223605',slot:false}]})
 assert.equal(f.statuses.length,0)
})

test('an active occurrence is preserved as rescheduled before appending its replacement',async()=>{
 const f=fixture()
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(0),f.target(10)),e=>e.code==='STENCI_REPLACEMENT_SOURCE_INVALID')
 const result=await f.connector.replicateAppointment(f.locator(0),f.target(10),null,{sourceStatus:'rescheduled'})
 assert.equal(result.sourceStatus,'rescheduled');assert.equal(f.rows[0].startDate,at(0));assert.equal(f.rows.length,11)
 assert.deepEqual(f.statuses,[{status:'rescheduled',arrivedAt:null}])
})

test('a timeout after native replication is reconciled without posting twice',async()=>{
 const f=fixture({timeout:true}), result=await f.connector.replicateAppointment(f.locator(1),f.target(10))
 assert.equal(result.reconciled,true);assert.equal(f.posts.length,1);assert.equal(f.rows.length,11)
})

test('reception looks up the exact patient and date of a previous attempt without writing', async () => {
 const f = fixture()
 const target = { ...f.target(10), date }
 f.rows.push({ ...f.rows[0], id: 'f'.repeat(24), startDate: at(10), endDate: at(11), patient: { id: '1'.repeat(24) } })
 assert.deepEqual(await f.connector.receptionReplacementTarget(target, ids.patient), [])
 const previous = { ...f.rows[0], id: '2'.repeat(24), startDate: at(10), endDate: at(11) }
 f.rows.push(previous)
 const found = await f.connector.receptionReplacementTarget(target, ids.patient)
 assert.deepEqual(found.map(row => row.id), [previous.id])
 assert.equal(f.posts.length, 0)
 assert.equal(f.statuses.length, 0)
})

test('a wrong series after the write is ambiguous, never a successful copy',async()=>{
 const f=fixture({corrupt:true})
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(1),f.target(10)),e=>e.code==='STENCI_WRITE_AMBIGUOUS')
 assert.equal(f.posts.length,1)
})

test('incomplete history, mismatched patient, occupied slot and a destination before the tail prevent writing',async()=>{
 const incomplete=fixture({incomplete:true})
 await assert.rejects(()=>incomplete.connector.replicateAppointment(incomplete.locator(1),incomplete.target(10)),e=>e.code==='STENCI_SERIES_INCOMPLETE')
 assert.equal(incomplete.posts.length,0)
 const f=fixture()
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(1),f.target(10),'f'.repeat(24)),e=>e.code==='RESUMPTION_PATIENT_MISMATCH')
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(1),f.target(8)),e=>e.code==='STENCI_REPLICATION_NOT_AT_TAIL')
 f.rows.push({...f.rows[0],id:'f'.repeat(24),patient:{id:'1'.repeat(24)},bundleId:null,startDate:at(10),endDate:at(11)})
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(1),f.target(10)),e=>e.code==='STENCI_SLOT_CONFLICT')
 assert.equal(f.posts.length,0)
})

test('unvalidated financial rows and transferred series are refused before the native POST',async()=>{
 const f=fixture();f.rows[1].expenses=[{expense:{id:'expense'}}]
 await assert.rejects(()=>f.connector.replicateAppointment(f.locator(1),f.target(10)),e=>e.code==='STENCI_REPLICATION_EXPENSE_PENDING')
 assert.equal(f.posts.length,0)
 const g=fixture();g.rows[0].professional.id='f'.repeat(24)
 await assert.rejects(()=>g.connector.replicateAppointment(g.locator(1),g.target(10)),e=>['STENCI_REPLICATION_SCHEDULE_MISMATCH','STENCI_REPLICATION_MIXED_SERIES'].includes(e.code))
 assert.equal(g.posts.length,0)
})

const pricedSession = () => ({ id: 'provider-expense', expense: { id: 'procedure', code: '12345', type: 'session' },
  quantity: 1, factor: 1, unitInsurance: 120, totalInsurance: 120, unitParticular: 0, totalParticular: 0,
  paid: false, return: false, paidAt: null, accountId: null, cashRegisterEntryId: null, billing: { accountId: null, status: null } })

const procedureSet = () => {
  const session = pricedSession()
  const electro = { ...pricedSession(), id: 'provider-electro', expense: { id: 'electro', code: '54321', type: 'procedure' },
    quantity: 2, unitInsurance: 30, totalInsurance: 60 }
  return [session, electro, { ...electro, id: 'provider-electro-repeat' }]
}

async function financialOptions(f, expenses = [pricedSession()]) {
  const { members } = require('../services/receptionAuditProposals')
  for (const row of f.rows) row.expenses = structuredClone(expenses)
  const series = await f.connector.receptionSeries(f.locator(0), ids.patient, ids.root)
  return { expectedMembers: members(series, true), expectedExpenseTerms: series.find(row => row.id === ids.root).expenseTerms }
}

test('reception verifies a priced physiotherapy procedure using the native series POST and checks the new item', async () => {
  const f = fixture()
  f.rows[0].placeId = { id: 'same-verified-place' }
  const opts = await financialOptions(f)
  assert.ok(opts.expectedExpenseTerms)
  const result = await f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, opts)
  assert.equal(result.total, 11)
  assert.equal(result.placeId, 'same-verified-place')
  assert.ok(result.expenseRevision)
  assert.equal(f.posts[0].defaultExpense, null)
  assert.equal(f.posts[0].appointmentId, ids.root)
  assert.deepEqual(f.rows.at(-1).expenses, [pricedSession()])
  assert.equal(f.rows[1].status, 'missed')
  assert.equal(f.statuses.length, 0)
})

test('reception reconciles all procedures, including repeated items and a different order on the new appointment', async () => {
  const f = fixture({ copiedExpenses: expenses => expenses.reverse() })
  const expenses = procedureSet()
  const opts = await financialOptions(f, expenses)
  assert.ok(opts.expectedExpenseTerms)
  assert.equal((await f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, opts)).reconciled, true)
  assert.equal(f.posts.length, 1)
  assert.deepEqual(f.rows[0].expenses, expenses)
  assert.deepEqual(f.rows.at(-1).expenses, [...expenses].reverse())
})

test('reception accepts a billed original when the new appointment has independent financial state', async () => {
  const f = fixture({ copiedExpenses: expenses => expenses.map(expense => ({ ...expense, paid: false, paidAt: null,
    accountId: null, cashRegisterEntryId: null, billing: { accountId: null, status: null } })) })
  const opts = await financialOptions(f, procedureSet())
  f.rows[0].status = 'finished'
  f.rows[0].expenses[1].paid = true
  f.rows[0].expenses[1].billing.accountId = 'existing-account'
  f.rows[9].expenses[0].billing.accountId = 'future-account'
  const before = structuredClone(f.rows.map(row => row.expenses))
  const { members } = require('../services/receptionAuditProposals')
  const current = await f.connector.receptionSeries(f.locator(0), ids.patient, ids.root)
  const result = await f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient,
    { ...opts, expectedMembers: members(current, true) })
  assert.equal(result.reconciled, true)
  assert.equal(f.posts.length, 1)
  assert.equal(f.posts[0].defaultExpense, null)
  assert.deepEqual(f.rows.slice(0, -1).map(row => row.expenses), before)
  assert.deepEqual(f.rows.at(-1).expenses, procedureSet())
})

test('a new appointment returned with a billing link is ambiguous, even if the procedure terms match', async () => {
  const f = fixture()
  const opts = await financialOptions(f, procedureSet())
  f.rows[0].expenses[1].billing.accountId = 'existing-account'
  const { members } = require('../services/receptionAuditProposals')
  const current = await f.connector.receptionSeries(f.locator(0), ids.patient, ids.root)
  await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient,
    { ...opts, expectedMembers: members(current, true) }), error =>
    error.code === 'STENCI_WRITE_AMBIGUOUS' && /novo agendamento retornou com vínculo financeiro/.test(error.message))
  assert.equal(f.posts.length, 1)
  assert.equal(f.statuses.length, 0)
})

test('a partial procedure set on the new appointment leaves the single replica awaiting reconciliation', async () => {
  const f = fixture({ copiedExpenses: expenses => expenses.slice(0, -1) })
  const opts = await financialOptions(f, procedureSet())
  await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, opts), { code: 'STENCI_WRITE_AMBIGUOUS' })
  assert.equal(f.posts.length, 1)
  assert.equal(f.rows[0].expenses.length, 3)
})

test('two explicit places in the reviewed series refuse the native POST', async () => {
  const f = fixture()
  f.rows[0].placeId = 'one-place'
  f.rows[9].placeId = 'another-place'
  const opts = await financialOptions(f)
  await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, opts),
    { code: 'STENCI_REPLICATION_LOCATION_MISMATCH' })
  assert.equal(f.posts.length, 0)
})

test('changed terms or a future appointment with different procedures block the native POST', async () => {
  for (const change of [
    f => { f.rows[0].expenses[0].totalInsurance++ },
    f => { f.rows[9].expenses[0].expense.code = 'another-procedure' },
    f => { f.rows[9].expenses.pop() },
  ]) {
    const f = fixture()
    const options = await financialOptions(f)
    change(f)
    const { members } = require('../services/receptionAuditProposals')
    const reread = await f.connector.receptionSeries(f.locator(0), ids.patient, ids.root)
    const changed = { ...options, expectedMembers: members(reread, true) }
    await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, options), { code: 'RECEPTION_PROPOSAL_CHANGED' })
    await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, changed), { code: 'RECEPTION_PROPOSAL_CHANGED' })
    assert.equal(f.posts.length, 0)
  }
})

test('unmatched values on a newly replicated session leave exactly one attempt awaiting manual reconciliation', async () => {
  const f = fixture({ copiedExpenses: expenses => expenses.map(expense => ({ ...expense, totalInsurance: 0 })) })
  const opts = await financialOptions(f)
  await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, opts), { code: 'STENCI_WRITE_AMBIGUOUS' })
  assert.equal(f.posts.length, 1)
  assert.equal(f.rows[0].expenses[0].totalInsurance, 120)
  assert.equal(f.rows.at(-1).expenses[0].totalInsurance, 0)
})

test('replacement options read the full series, require an explicit uncertain pattern and return real slots without writing',async()=>{
 const f=fixture()
 const review=await f.connector.replacementOptions(f.locator(1))
 assert.equal(review.requiresPatientPreference,true);assert.equal(review.context.total,10)
 const result=await f.connector.replacementOptions(f.locator(1),{weekdays:['MONDAY'],preferredTime:'09:10',horizonDays:7})
 assert.equal(result.items.length,1);assert.equal(result.items[0].startDate,at(10));assert.equal(result.bookingEnabled,true)
 assert.equal(f.posts.length,0);assert.equal(f.statuses.length,0)
 f.rows[1].expenses=[{id:'expense'}]
 const blocked=await f.connector.replacementOptions(f.locator(1),{weekdays:['MONDAY'],preferredTime:'09:10',horizonDays:7})
 assert.equal(blocked.bookingEnabled,false);assert.ok(blocked.context.blockers.includes('FINANCIAL_CONTRACT_REQUIRED'))
})

test('reception accepts only the exact reviewed members and can extend a short series without changing the root', async () => {
  const { members } = require('../services/receptionAuditProposals')
  const f = fixture()
  const original = members(await f.connector.receptionSeries(f.locator(0), ids.patient, ids.root))
  f.rows[2].status = 'confirmed'
  await assert.rejects(() => f.connector.replicateAppointment(f.locator(1), f.target(10), ids.patient, { expectedMembers: original }),
    error => error.code === 'RECEPTION_PROPOSAL_CHANGED')
  assert.equal(f.posts.length, 0)
  f.rows[2].status = 'patient_canceled'
  const appended = await f.connector.replicateAppointment(f.locator(0), f.target(10), ids.patient, { expectedMembers: original, appendOnly: true })
  assert.equal(appended.total, 11)
  assert.equal(f.rows[0].status, 'scheduled')
  assert.equal(f.statuses.length, 0)
  assert.equal(f.posts.length, 1)
})

test('reception can replicate after an overdue open booking without any status PUT', async () => {
  const { members } = require('../services/receptionAuditProposals')
  const f = fixture()
  f.rows[0].startDate = '2024-01-08T09:00'
  f.rows[0].endDate = '2024-01-08T09:01'
  const locator = { ...f.locator(0), date: '2024-01-08' }
  const original = members(await f.connector.receptionSeries(locator, ids.patient, ids.root))
  await assert.rejects(() => f.connector.replicateAppointment(locator, f.target(10), ids.patient),
    error => error.code === 'STENCI_REPLACEMENT_SOURCE_INVALID')
  const result = await f.connector.replicateAppointment(locator, f.target(10), ids.patient, { expectedMembers: original, preservePastSource: true })
  assert.equal(result.total, 11)
  assert.equal(f.rows[0].status, 'scheduled')
  assert.equal(f.statuses.length, 0)
  assert.equal(f.posts.length, 1)
})
