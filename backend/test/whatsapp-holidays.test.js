const test=require('node:test'),assert=require('node:assert/strict')
const {holidayPatientRead,day}=require('../../integrations/stenci/holidayRead')
const {normalizeEvent}=require('../services/whatsappAutomation')
const ids={patient:'a'.repeat(24),place:'b'.repeat(24),other:'c'.repeat(24),schedule:'d'.repeat(24)}
const id=n=>String(n).padStart(24,'0')
const row=(n,date,status='scheduled',root=1,place=ids.place)=>({id:id(n),startDate:date+'T09:00',endDate:date+'T09:01',status,placeId:place,scheduleId:ids.schedule,bundleId:id(root),bundle:{current:n,total:30},patient:{id:ids.patient,name:'Paciente teste',cellphone:'41999990000',identity:{value:'PRIVATE'}},notes:'PRIVATE',professional:{id:'e'.repeat(24)},expenses:[]})
const inspect=async(rows,options={})=>{
 const calls=[]
 const client={assertAuthenticated(){},request:async(path,opts)=>{calls.push([path,opts?.method||'GET']);if(path==='/v1/appointments')return {items:rows.map(r=>{const {bundleId,bundle,...h}=r;return h}),total:rows.length,...options.response};return rows.find(r=>path==='/v1/appointments/'+r.id)}}
 const result=await holidayPatientRead(client,{patientId:ids.patient,startDate:'2030-12-20',endDate:'2030-12-22',placeIds:[ids.place],...options.input});return {result,calls}
}

test('holiday audience includes an ongoing series even without a session on any closure day',async()=>{
 const {result,calls}=await inspect([row(1,'2030-12-10','finished'),row(2,'2030-12-24')])
 assert.equal(result.treatments.length,1);assert.deepEqual(result.treatments[0],{seriesId:id(1),placeId:ids.place,startDate:'2030-12-10',endDate:'2030-12-24'})
 assert.equal(result.phone,'41999990000');assert.equal(result.needsReview,false);assert.ok(calls.every(([,method])=>method==='GET'))
 assert.ok(!JSON.stringify(result).includes('PRIVATE'))
})
test('patients whose final planned session is before the closure are excluded',async()=>{
 const {result}=await inspect([row(1,'2030-12-10','finished'),row(2,'2030-12-19','scheduled')]);assert.deepEqual(result.treatments,[])
})
test('patients who start after the whole closure interval are excluded',async()=>{
 const {result}=await inspect([row(1,'2030-12-23'),row(2,'2030-12-26')]);assert.deepEqual(result.treatments,[]);assert.equal(result.needsReview,false)
})
test('two independent series do not create a fictitious treatment across their gap',async()=>{
 const {result}=await inspect([row(1,'2030-12-01','finished'),row(2,'2030-12-10','finished'),row(3,'2031-01-03','scheduled',3),row(4,'2031-01-07','scheduled',3)]);assert.deepEqual(result.treatments,[])
})
test('starting or ending during the closure is included, with inclusive dates',async()=>{
 const {result}=await inspect([row(1,'2030-12-22'),row(2,'2030-12-28')]);assert.equal(result.treatments.length,1)
 const ended=await inspect([row(1,'2030-12-01','finished'),row(2,'2030-12-20')]);assert.equal(ended.result.treatments.length,1)
})
test('missed, rescheduled and canceled positions do not extend a concluded treatment',async()=>{
 const {result}=await inspect([row(1,'2030-12-10','finished'),row(2,'2030-12-19','finished'),row(3,'2030-12-24','patient_canceled'),row(4,'2030-12-25','rescheduled'),row(5,'2030-12-26','missed')]);assert.deepEqual(result.treatments,[])
})
test('a transfer whose first appointment in the affected unit is after the closure is excluded',async()=>{
 const {result}=await inspect([row(1,'2030-12-01','finished',1,ids.other),row(2,'2030-12-24','scheduled',1,ids.place)]);assert.deepEqual(result.treatments,[])
})
test('an appointment from another unit never enters the selected unit audience',async()=>{
 const {result}=await inspect([row(1,'2030-12-01','finished',1,ids.other),row(2,'2030-12-24','scheduled',1,ids.other)]);assert.deepEqual(result.treatments,[])
})
test('unknown series and missing root history require review rather than assuming treatment ended',async()=>{
 const source=row(1,'2030-12-21');delete source.bundleId;const first=await inspect([source]);assert.equal(first.result.needsReview,true)
 const absent=await inspect([row(2,'2030-12-24','scheduled',1)]);assert.equal(absent.result.needsReview,true)
})
test('incomplete history and wrong patient are errors instead of an empty audience',async()=>{
 await assert.rejects(()=>inspect([row(1,'2030-12-21')],{response:{total:2}}),e=>e.code==='HOLIDAY_HISTORY_INCOMPLETE')
 const r=row(1,'2030-12-21');r.patient.id='f'.repeat(24);await assert.rejects(()=>inspect([r]),e=>e.code==='HOLIDAY_HISTORY_INVALID')
})
test('evaluation is excluded by explicit mapping or consultation service',async()=>{
 const r=row(1,'2030-12-21');const mapped=await inspect([r],{input:{evaluationScheduleIds:[ids.schedule]}});assert.deepEqual(mapped.result.treatments,[]);assert.equal(mapped.result.needsReview,false)
 r.expenses=[{expense:{type:'consultation',code:'50000144'}}];const result=await inspect([r]);assert.deepEqual(result.result.treatments,[])
})
test('holiday configuration validates units, notice days, real dates and allows incomplete draft',()=>{
 const input={type:'HOLIDAY',name:'Feriado',startDate:'2030-12-20',endDate:'2030-12-22',status:'ACTIVE',placeIds:[ids.place,ids.place],advanceDays:10}
 const value=normalizeEvent(input);assert.equal(value.notice_days,10);assert.deepEqual(JSON.parse(value.place_ids),[ids.place])
 for(const changed of [{placeIds:[]},{advanceDays:-1},{advanceDays:1.5},{advanceDays:366},{placeIds:['invalid']},{startDate:'2030-02-30'}])assert.throws(()=>normalizeEvent({...input,...changed}))
 assert.deepEqual(JSON.parse(normalizeEvent({...input,status:'DRAFT',placeIds:[]}).place_ids),[])
 assert.equal(normalizeEvent({...input,type:'RECESS'}).type,'RECESS');assert.equal(normalizeEvent({...input,type:'COLLECTIVE_VACATION'}).type,'COLLECTIVE_VACATION')
})
test('civil dates are normalized in Sao Paulo for local minute, second and UTC timestamps',()=>{
 assert.equal(day('2030-12-20T09:00'),'2030-12-20');assert.equal(day('2030-12-20T09:00:00'),'2030-12-20');assert.equal(day('2030-12-20T01:00:00Z'),'2030-12-19')
})
