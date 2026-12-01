const test = require('node:test'), assert = require('node:assert/strict')
const { createEvaluationWriter, priceFrom, patientBody, proposalChanges } = require('../services/whatsappEvaluationStenci')
const { createWhatsAppEvaluations } = require('../routes/whatsapp-evaluations')
const r = require('../services/evaluationBooking')
const date = '2026-11-27', startDate = date + 'T08:20', endDate = date + 'T08:40'
const settings = { ...r.DEFAULT_CONFIG, enabled: true, scheduleIds: ['agenda'], serviceId: 'evaluation', insuranceKeys: ['insurance:plan'], revision: 1 }
const options = { schedules: [{ id: 'agenda', placeId: 'matrix' }], services: [{ id: 'evaluation', name: 'Avaliação', scheduleIds: ['agenda'], insuranceIds: ['insurance'] }], insurances: [{ key: 'insurance:plan', insuranceId: 'insurance', planId: 'plan', scheduleIds: ['agenda'] }] }
const priceRow = { id: 'price', code: '50000144', expense: { id: 'evaluation', name: 'Avaliação', type: 'evaluation', specialty: { code: '223605', name: 'Fisioterapia' } }, insurance: { id: 'insurance', plan: { id: 'plan' } }, table: { id: 'table' }, source: 'plan', hasAggregates: false, definition: { insuranceValue: 0, particularValue: 0 } }
const details = { name: 'Paciente Ficticio', birthDate: '1990-01-01', phone: '41999991234', gender: 'male', insuranceKey: 'insurance:plan', cardNumber: '', cardExpiry: '' }
test('proposal comparison ignores catalog ordering and labels but preserves every booking and price identity',()=>{
 const original={target:{scheduleId:'schedule',professionalId:'professional',placeId:'place',startDate,endDate,specialty:'223605'},insurance:{insuranceId:'insurance',planId:'plan',scheduleIds:['one','two'],planName:'Nome'},price:{priceId:'price',tableId:'table',source:'plan',expense:priceRow.expense,totalInsurance:0,totalParticular:100}};
 const reordered=structuredClone(original);reordered.insurance.scheduleIds.reverse();reordered.insurance.planName='Descrição atualizada';reordered.price.expense.name='Nome atualizado';assert.deepEqual(proposalChanges(original,reordered),[]);
 for(const [section,key,value]of [['target','scheduleId','other'],['target','professionalId','other'],['target','placeId','other'],['target','startDate',date+'T09:20'],['insurance','planId','other'],['price','priceId','other'],['price','tableId','other'],['price','totalInsurance',1],['price','totalParticular',99]]){const changed=structuredClone(original);changed[section][key]=value;assert.ok(proposalChanges(original,changed).length,section+'.'+key)}
})
function fixture(changes = {}) {
  let rows = [{ scheduleId: 'agenda', startDate, endDate, status: 'available', isSlot: false, available: { insurancePlans: ['plan'], professionals: [{ id: 'physio', specialties: ['223605'] }] } }]
  const calls = [], context = { cpf: '52998224725', patient: null, details }, pricing = structuredClone(priceRow)
  const service = { client: { request: async (path, opts) => {
    calls.push({ path, ...opts })
    if (path === '/v1/calendar') return { items: rows }
    if (path.endsWith('/expense-prices')) return { hasMore: false, items: [pricing] }
    if (path === '/v1/appointments') {
      const body = opts.body
      rows = [{ ...body, id: 'appointment', patient: { ...body.patient, id: 'patient' }, expenses: [{ ...body.expenses[0], pricing: { priced: true, tableId: 'table', expenseInsuranceId: 'price' } }] }]
      const response = structuredClone(rows[0])
      if (changes.duplicate) rows.push({ ...rows[0], id: 'other', patient: { id: 'other-patient' } })
      if (changes.timeout) throw new Error('Network timed out AFTER commit')
      if (changes.badPrice) response.expenses[0].pricing.priced = false
      return response
    }
    throw new Error('Unexpected path ' + path)
  } } }
  const writer = createEvaluationWriter({ run: async (_, fn) => fn(service), options: async () => options, lookup: async () => changes.createdElsewhere ? { externalId: 'existing' } : null, now: () => Date.parse(date + 'T06:00:00-03:00') })
  return { writer, context, calls, pricing, setRows: value => { rows = value } }
}
test('evaluation uses explicit vendor zero, embeds new patient and reconciles before success', async () => {
  const f = fixture(), q = await f.writer.quote(settings, details, date, '08:20')
  assert.equal(q.price.totalInsurance, 0)
  const result = await f.writer.book(settings, f.context, q, async () => {})
  assert.equal(result.reconciled, true)
  const body = f.calls.find(x => x.method === 'POST').body
  assert.equal(body.patient.canSave, true); assert.equal(body.patient.id, null)
  assert.equal(body.patient.identity.value, f.context.cpf); assert.equal(body.status, 'scheduled')
  assert.equal(body.slot, false); assert.equal(body.reserves, 1); assert.equal(body.endDate, endDate)
  assert.equal(f.calls.at(-1).path, '/v1/calendar')
})
test('missing price never becomes zero; duplicate or mismatched rows are refused', () => {
  for (const definition of [{ insuranceValue: null, particularValue: 0 }, { particularValue: 0 }, { insuranceValue: '0', particularValue: 0 }])
    assert.throws(() => priceFrom([{ ...priceRow, definition }], 'evaluation', options.insurances[0]), { code: 'BOOKING_PRICE_REVIEW' })
  assert.throws(() => priceFrom([priceRow, priceRow], 'evaluation', options.insurances[0]), { code: 'BOOKING_PRICE_REVIEW' })
  assert.throws(() => priceFrom([priceRow], 'other', options.insurances[0]), { code: 'BOOKING_PRICE_REVIEW' })
})
test('preflight blocks occupied slots and changed prices without a POST', async () => {
  for (const scenario of ['occupied', 'price']) {
    const f = fixture(), q = await f.writer.quote(settings, details, date, '08:20')
    if (scenario === 'occupied') f.setRows([{ ...q.target, id: 'other', patient: { id: 'other-patient' }, status: 'scheduled', isSlot: false }])
    else f.pricing.definition.particularValue = 10
    await assert.rejects(() => f.writer.book(settings, f.context, q, async () => {}), { code: scenario === 'occupied' ? 'STENCI_SLOT_CONFLICT' : 'BOOKING_PRICE_CHANGED' })
    assert.equal(f.calls.filter(x => x.method === 'POST').length, 0)
  }
})
test('vendor accepts a collision, invalid receipt or timeout: never report success or retry POST', async () => {
  for (const changes of [{ duplicate: true }, { badPrice: true }, { timeout: true }]) {
    const f = fixture(changes), q = await f.writer.quote(settings, details, date, '08:20')
    await assert.rejects(() => f.writer.book(settings, f.context, q, async () => {}), { code: 'STENCI_WRITE_AMBIGUOUS' })
    assert.equal(f.calls.filter(x => x.method === 'POST').length, 1)
  }
})
test('new registration elsewhere and config revision changes abort before write', async () => {
  const f = fixture({ createdElsewhere: true }), q = await f.writer.quote(settings, details, date, '08:20')
  await assert.rejects(() => f.writer.book(settings, f.context, q, async () => {}), { code: 'BOOKING_PATIENT_REVIEW' })
  assert.equal(f.calls.filter(x => x.method === 'POST').length, 0)
  const g = fixture(), quote = await g.writer.quote(settings, details, date, '08:20')
  await assert.rejects(() => g.writer.book(settings, g.context, quote, async () => { throw r.fail('Changed', 409, 'BOOKING_CONFIG_CHANGED') }), { code: 'BOOKING_CONFIG_CHANGED' })
  assert.equal(g.calls.filter(x => x.method === 'POST').length, 0)
})
test('minute positions are not silently converted into 20 reserves', async () => {
  const f = fixture()
  f.setRows(Array.from({ length: 20 }, (_, i) => ({ scheduleId: 'agenda', startDate: date + `T08:${20 + i}`, endDate: date + `T08:${21 + i}`, status: 'available', isSlot: false, available: { insurancePlans: ['plan'], professionals: [{ id: 'physio', specialties: ['223605'] }] } })))
  await assert.rejects(() => f.writer.quote(settings, details, date, '08:20'), { code: 'STENCI_SLOT_CONFLICT' })
})
test('existing patient read is preserved and conversation never overwrites registration', () => {
  const context = { cpf: '52998224725', patient: { externalId: 'patient' } }, current = { id: 'patient', identity: { type: 'cpf', value: '52998224725' }, birthDate: details.birthDate, name: 'Nome existente', notes: 'preserved' }
  const result = patientBody(context, details, options.insurances[0], current)
  assert.equal(result.canSave, false); assert.equal(result.name, current.name); assert.equal(result.notes, current.notes)
  assert.throws(() => patientBody(context, details, options.insurances[0], { ...current, id: 'other' }), { code: 'BOOKING_PATIENT_REVIEW' })
})
test('partner permits anonymous availability but protects existing patient until birth validation', async t => {
  const express = require('express'), config = { ...settings, address: 'Matriz', horizonDays: 30 }
  const db = () => ({ where: () => ({ first: async () => ({ settings: config, revision: 1 }) }) })
  const app = express(); app.use(express.json()); app.use(createWhatsAppEvaluations({ db, branch: () => 'branch', connector: { ready: () => true, options: async () => options, lookup: async () => ({ externalId: 'patient', name: 'Protected Person', birthDate: '1990-01-01', phone: '41999991234' }) } }))
  const server = app.listen(0); t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const call = async (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Booking-Context': token } : {}) }, body: JSON.stringify(body) })
  const identified = await (await call('/identify', { cpf: '52998224725' })).json()
  assert.equal(identified.needsBirthDate, true); assert.ok(!JSON.stringify(identified).includes('Protected Person'))
  assert.equal((await call('/details', details, identified.context)).status, 403)
  assert.equal((await call('/birth-date', { birthDate: '1991-01-01' }, identified.context)).status, 422)
  const verified = await (await call('/birth-date', { birthDate: '1990-01-01' }, identified.context)).json()
  assert.equal(verified.patient.name, 'Protected Person')
})
test('partner scopes availability and quote to the selected unit and its address', async t => {
  const express=require('express'),config={...settings,scheduleIds:['agenda','hauer'],address:'Endereço Matriz',unitAddresses:{hauer:'Endereço Hauer'},horizonDays:30};
  const catalogs={...options,schedules:[{id:'agenda',placeId:'matrix',placeName:'Realmed Matriz'},{id:'hauer',placeId:'hauer',placeName:'Realmed Hauer'}],services:[{...options.services[0],scheduleIds:['agenda','hauer']}],insurances:[{...options.insurances[0],scheduleIds:['agenda','hauer']}]};
  const db=()=>({where:()=>({first:async()=>({settings:config,revision:1})})});
  const connector={ready:()=>true,options:async()=>catalogs,lookup:async()=>null,
    availability:async scoped=>{assert.deepEqual(scoped.scheduleIds,['hauer']);return {options:catalogs,calendars:{hauer:[{scheduleId:'hauer',startDate,endDate,status:'available',occupied:false,isSlot:false,planIds:['plan']}]}}},
    quote:async(scoped,details)=>{assert.deepEqual(scoped.scheduleIds,['hauer']);assert.equal(details.placeId,'hauer');return {target:{scheduleId:'hauer',startDate,endDate},price:{totalInsurance:0,totalParticular:0}}}};
  const app=express();app.use(express.json());app.use(createWhatsAppEvaluations({db,branch:()=> 'branch',connector,now:()=>Date.parse(date+'T06:00:00-03:00')}));
  const server=app.listen(0);t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,body,context)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(context?{'X-Booking-Context':context}:{})},body:JSON.stringify(body)});
  assert.equal((await call('/availability',{date,insuranceKey:'insurance:plan'})).status,422);
  const available=await call('/availability',{date,insuranceKey:'insurance:plan',placeId:'hauer'});assert.equal(available.status,200);assert.equal((await available.json()).unit,'Realmed Hauer');
  const {context}=await(await call('/identify',{cpf:'52998224725'})).json();
  assert.equal((await call('/details',{...details,placeId:'hauer'},context)).status,200);
  const quote=await call('/quote',{date,time:'08:20'},context);assert.equal(quote.status,200);
  const quoted=await quote.json();assert.equal(quoted.placeId,'hauer');assert.equal(quoted.unit,'Realmed Hauer');assert.equal(quoted.address,'Endereço Hauer');
  config.unitAddresses={};
  const missing=await call('/quote',{date,time:'08:20'},context);assert.equal(missing.status,503);assert.equal((await missing.json()).code,'BOOKING_LOCATION_PENDING');
})
