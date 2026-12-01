// Called with the existing disposable MySQL/HTTP integration fixture. No production data.
const assert=require('node:assert/strict')
module.exports=async function({db,branch,apiBase,headers,json,apiUserId}){
 const holidays=require('../backend/services/whatsappHolidayAudience'),{holidayPatientRead}=require('../integrations/stenci/holidayRead')
 const A='a'.repeat(24),B='b'.repeat(24),P=n=>(100+n).toString(16).padStart(24,'0'),R=n=>n.toString(16).padStart(24,'0'),now=new Date('2030-12-10T12:00:00Z')
 await db('whatsapp_locations').insert({branch_id:branch,place_id:B,name:'Unidade B teste',address:'Endereço B',revision:1})
 const [eventId]=await db('whatsapp_events').insert({branch_id:branch,type:'HOLIDAY',name:'Fechamento teste',start_date:'2030-12-20',end_date:'2030-12-22',status:'ACTIVE',place_ids:JSON.stringify([A,B]),notice_days:10})
 await assert.rejects(()=>holidays.validatePlaces(db,branch,{type:'HOLIDAY',place_ids:JSON.stringify(['f'.repeat(24)])}),e=>e.code==='HOLIDAY_PLACE_INVALID')
 const make=(patient,n,date,root,place=A,status='scheduled',phone='41999990000')=>({id:R(n),startDate:date+'T09:00',endDate:date+'T09:01',placeId:place,status,bundleId:R(root),bundle:{current:n===root?1:2,total:2},scheduleId:'d'.repeat(24),patient:{id:patient,name:'Pessoa '+patient.slice(-2),cellphone:phone},expenses:[]})
 const histories=new Map([
  [P(1),[make(P(1),1,'2030-12-01',1,A,'finished'),make(P(1),2,'2030-12-24',1),make(P(1),3,'2030-12-05',3,B,'finished'),make(P(1),4,'2030-12-30',3,B)]],
  [P(2),[make(P(2),5,'2030-12-01',5,A,'finished'),make(P(2),6,'2030-12-19',5)]],
  [P(3),[make(P(3),7,'2030-12-23',7),make(P(3),8,'2030-12-30',7)]],
  [P(4),[make(P(4),9,'2030-11-01',9,A,'finished'),make(P(4),10,'2030-12-10',9,A,'finished'),make(P(4),11,'2031-01-03',11),make(P(4),12,'2031-01-07',11)]],
  [P(5),[make(P(5),13,'2030-12-02',13,B,'finished',''),make(P(5),14,'2030-12-28',13,B,'scheduled','')]],
  [P(6),[]],
 ])
 await db('billing_stenci_appointments').insert([...histories.keys()].map((patient,i)=>({branch_id:branch,external_id:'holiday-source-'+i,patient_external_id:patient,patient_name:'Pessoa de teste',service_date:'2030-12-15',start_at:'2030-12-15T09:00:00',schedule_id:'d'.repeat(24),schedule_name:'Fisioterapia',status:'scheduled',is_session:1,is_evaluation:0,is_physiotherapy:1,schedule_memberships:JSON.stringify([{id:'d'.repeat(24),place_id:A}]),expenses:'[]'})))
 const url=q=>apiBase+'/holiday-notifications'+(q?'?'+q:'')
 const first=await json(await fetch(url(),{headers}),202);assert.equal(first.date,'2030-12-10');assert.equal(first.coverage.complete,false)
 let reads=0
 const readBatch=async ops=>Promise.all(ops.map(async input=>{
  reads++;const rows=histories.get(input.patientId)
  if(!rows)return {patientId:input.patientId,patientName:null,phone:null,treatments:[],needsReview:false}
  return holidayPatientRead({assertAuthenticated(){},request:async path=>path==='/v1/appointments'?{items:rows.map(r=>{const {bundleId,bundle,...row}=r;return row}),total:rows.length}:rows.find(r=>path==='/v1/appointments/'+r.id)},input)
 }))
 holidays.state.pauseUntil=0
 await holidays.tick(db,{branchId:branch,now,readBatch,maxPatients:100,seed:false});assert.equal(reads,0,'Missing collection must prevent a recipient snapshot')
 await db('billing_collection_days').where({branch_id:branch}).whereBetween('service_date',['2030-12-10','2030-12-22']).update({status:'COMPLETE',last_success_at:now})
 await Promise.all([holidays.tick(db,{branchId:branch,now,readBatch,maxPatients:100,seed:false}),holidays.tick(db,{branchId:branch,now,readBatch,maxPatients:100,seed:false})])
 const ready=await json(await fetch(url(),{headers}));assert.equal(ready.coverage.complete,true);assert.equal(ready.status,'READY');assert.deepEqual(ready.items.map(p=>p.patientId).sort(),[P(1),P(5)])
 const person=ready.items.find(p=>p.patientId===P(1));assert.equal(person.notifications.length,2);assert.ok(person.notifications.every(n=>n.notificationDate==='2030-12-10'))
 const missingPhone=ready.items.find(p=>p.patientId===P(5));assert.equal(missingPhone.phone,null);assert.equal(missingPhone.contactable,false,'An eligible person without phone must remain visible')
 const afterReads=reads,repeated=await json(await fetch(url(),{headers}));assert.equal(reads,afterReads);assert.deepEqual(repeated.items[0].notifications.map(n=>n.notificationKey),ready.items[0].notifications.map(n=>n.notificationKey))
 const filtered=await json(await fetch(url('placeId='+A),{headers}));assert.equal(filtered.items.length,1);assert.ok(filtered.items[0].notifications.every(n=>n.unit.placeId===A))
 assert.equal((await json(await fetch(url('date=2030-12-11'),{headers}))).items.length,0)
 assert.equal((await json(await fetch(url('date=2030-12-20'),{headers}))).items.length,0,'The closure itself does not restart the notice window')
 assert.equal((await json(await fetch(url('advanceDays=0'),{headers}),400)).code,'HOLIDAY_QUERY_INVALID')
 assert.equal((await json(await fetch(url('placeId='+('f'.repeat(24))),{headers}),404)).code,'HOLIDAY_PLACE_NOT_FOUND')
 assert.equal((await json(await fetch(url('date=2030-02-30'),{headers}),400)).code,'HOLIDAY_DATE_INVALID')
 assert.equal((await holidays.notifications(db,'another-branch',{date:'2030-12-10'},now)).items.length,0)
 await db('api_user_endpoint_permissions').where({user_id:apiUserId,endpoint_key:'GET /holiday-notifications'}).delete();assert.equal((await fetch(url(),{headers})).status,403)
 await db('api_user_endpoint_permissions').insert({user_id:apiUserId,endpoint_key:'GET /holiday-notifications'})
 await db('whatsapp_events').where({id:eventId}).update({revision:2,place_ids:JSON.stringify([A])})
 assert.equal((await json(await fetch(url(),{headers}),202)).items.length,0,'A new revision must not expose the old recipient snapshot')
 await holidays.tick(db,{branchId:branch,now,readBatch,maxPatients:100,seed:false})
 const revised=await json(await fetch(url(),{headers}));assert.equal(revised.items.length,1);assert.ok(revised.items[0].notifications.every(n=>n.holidayRevision===2))
 const oldKey=ready.items[0].notifications.find(n=>n.unit.placeId===A).notificationKey;assert.notEqual(revised.items[0].notifications[0].notificationKey,oldKey)
 await db('whatsapp_events').where({id:eventId}).update({status:'PAUSED'});assert.equal((await json(await fetch(url(),{headers}))).items.length,0)
 await db('whatsapp_events').where({id:eventId}).update({status:'ACTIVE',revision:3})
 const noSeries=make(P(6),15,'2030-12-21',15);delete noSeries.bundleId;histories.set(P(6),[noSeries])
 await json(await fetch(url(),{headers}),202);await holidays.tick(db,{branchId:branch,now,readBatch,maxPatients:100,seed:false})
 const review=await json(await fetch(url(),{headers}),409);assert.equal(review.coverage.complete,false);assert.equal(review.reviewRequired[0].patientId,P(6))
 await db('whatsapp_events').where({id:eventId}).update({revision:4});await json(await fetch(url(),{headers}),202)
 const broken=async ops=>ops.map(p=>({patientId:p.patientId,treatments:null,errorCode:'HOLIDAY_HISTORY_INCOMPLETE'}))
 for(let n=0;n<3;n++)await holidays.tick(db,{branchId:branch,now:new Date(+now+n*61000),readBatch:broken,maxPatients:100,seed:false})
 const failed=await json(await fetch(url(),{headers}),503);assert.equal(failed.coverage.complete,false);assert.equal(failed.items.length,0)
 console.log('PASS holiday audience: date/unit defaults, full collection, series overlap, deduplication, missing contact, revision, pause, incomplete history, review, branch and endpoint permissions.')
}
