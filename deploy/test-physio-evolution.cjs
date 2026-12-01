// Disposable localhost database and synthetic Stenci responses. No real clinical writes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dep=name=>require(path.join(root,'backend/node_modules',name));
(async()=>{
 const env=dep('dotenv').parse(fs.readFileSync(path.join(root,'backend/.env'))),connection={host:env.DB_HOST,port:Number(env.DB_PORT),user:env.DB_USER,password:env.DB_PASS};process.env.JWT_SECRET=env.JWT_SECRET||'synthetic-test-secret';
 assert.ok(['localhost','127.0.0.1','::1'].includes(connection.host));
 const name='realmed_evolution_verify_'+Date.now(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'realmed-evolution-')),admin=await dep('mysql2/promise').createConnection(connection);let db,created=false;
 try{
  await admin.query('CREATE DATABASE ??',[name]);created=true;
  const envPath=path.join(temp,'.env');fs.writeFileSync(envPath,Object.entries({...env,DB_NAME:name,NODE_ENV:'test'}).map(([k,v])=>k+'='+JSON.stringify(String(v))).join('\n'));process.env.DOTENV_CONFIG_PATH=envPath;
  db=dep('knex')({client:'mysql2',connection:{...connection,database:name}});
  await db.migrate.latest({directory:path.join(root,'backend/migrations')});
  const [person]=await db('people').insert({full_name:'Fisio Teste'}),[userId]=await db('users').insert({username:'clinical-test',person_id:person,role:'user',status:'active'});
  const [professionalId]=await db('professionals').insert({full_name:'Fisio Teste',type:'PHYSIOTHERAPIST',council:'CREFITO',council_number:'TEST-123',state:'PR'});
  const scheduleId='a'.repeat(24),date='2026-11-12';
  await db('physiotherapist_user_links').insert({user_id:userId,professional_id:professionalId});
  await db('physiotherapy_rotation_agendas').insert({schedule_id:scheduleId,schedule_name:'Agenda teste',professional_id:professionalId,place_id:'test-place'});
  const [patientId]=await db('patients').insert({external_source:'STENCI',external_id:'patient-a',full_name:'Paciente Teste',birth_date:'1980-01-01',phone:''});
  const [otherId]=await db('patients').insert({external_source:'STENCI',external_id:'patient-b',full_name:'Paciente Teste',birth_date:'1980-01-01',phone:''});
  const [guideId]=await db('guide_processes').insert({patient_id:patientId,created_by:userId}),[otherGuide]=await db('guide_processes').insert({patient_id:otherId,created_by:userId});
  await db('physiotherapy_evaluations').insert({guide_process_id:guideId,status:'COMPLETED',chief_complaint:'Sintoma sintético para consulta',responsible_name:'Avaliador teste',evaluation_date:date,created_by:userId,updated_by:userId});
  const session={mode:'physio-shared',userId,professionalId,stenciUserId:'shared-test'};let validSession=true,current=Date.parse(date+'T13:20:00-03:00'),reads=0,logins=0,logouts=0,clockCalls=0,expire=false,creates=0,updates=0;
  const remoteRecords=new Map();
  let appointmentStatus='scheduled',starts=0,misses=0,arrivedAt=null,waitingForFinalStatus=true;
  const progress={current:10,total:10,final:true};
  const store={get:()=>validSession?session:null,getCredentials:()=>({username:'shared',password:'synthetic'})};
  const serviceFactory=()=>({
   authenticateUser:async()=>{logins++;return{stenci_user_id:'shared-test'}},logout:async()=>{logouts++},
   physioRead:async options=>{assert.equal(options.scheduleId,scheduleId);reads++;return{slots:[{startDate:date+'T13:00:00-03:00'},{startDate:date+'T13:01:00-03:00'}],items:[{id:'appointment-a',patient_id:'patient-a',patient_name:'Paciente Teste',startDate:date+'T13:00:00-03:00',status:appointmentStatus,session_progress:progress}]}},
   physioAppointment:async()=>({id:'appointment-a',patient:{id:'patient-a'},schedule:{id:scheduleId},insurance:{id:'insurance-a'},status:appointmentStatus,startDate:date+'T13:00:00-03:00',endDate:date+'T13:10:00-03:00',arrivedAt}),
   physioMarkAppointmentMissed:async id=>{assert.equal(id,'appointment-a');misses++;appointmentStatus='missed';throw new Error('Resposta de falta perdida')},
   physioStartAppointment:async id=>{assert.equal(id,'appointment-a');starts++;appointmentStatus='in_attendance';throw new Error('Resposta de início perdida')},
   physioDefaultTemplate:async()=>({id:'template-a'}),
   physioCreateRecord:async body=>{
    creates++;
    assert.equal(body.professionalId,'shared-test');
    assert.equal(body.appointmentId,'appointment-a');
    if(creates>1)assert.equal(appointmentStatus,'finished');
    const record={id:'record-'+String.fromCharCode(96+creates),patientId:'patient-a',status:'pending',startDate:body.startDate,events:[{type:'status',value:'pending'}]};
    remoteRecords.set(record.id,record);
    return record;
   },
   physioReadRecord:async id=>remoteRecords.get(id),
   physioUpdateRecord:async(id,body)=>{
    const remote=remoteRecords.get(id);
    assert.ok(remote);
    updates++;
    if(body.status==='finished'&&!waitingForFinalStatus)appointmentStatus='finished';
    assert.match(body.anamnesis.inputs.content,/Fisio Teste/);
    assert.match(body.anamnesis.inputs.content,/CREFITO/);
    const record={...remote,...body,patientId:'patient-a',events:[...remote.events,{type:'status',value:body.status}]};
    remoteRecords.set(id,record);
    return record;
   },
  });
  const clinical=require(path.join(root,'backend/services/physioClinical')).createClinicalService({db,sessionStore:store,serviceFactory,configFactory:()=>({branchId:'test'}),now:()=>{clockCalls++;return expire&&clockCalls>1?Date.parse(date+'T13:45:00-03:00'):current}});
  const run=(action='read',body={},overrides={})=>clinical.run({sid:'test',userId,professionalId,date,appointmentId:'appointment-a',action,body,...overrides});
  for(const status of ['scheduled','confirmed','missed','patient_canceled','finished']){
    appointmentStatus=status;
    if(status!=='finished')await assert.rejects(()=>run(),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
    await assert.rejects(()=>run('start',{confirmed:true}),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
  }
  appointmentStatus='scheduled';
  await assert.rejects(()=>run('miss',{confirmed:false}),{code:'PHYSIO_MISS_CONFIRMATION_REQUIRED'});
  await assert.rejects(()=>run('miss',{confirmed:true,status:'finished'}),{code:'PHYSIO_MISS_CONFIRMATION_REQUIRED'});
  current=Date.parse(date+'T13:05:00-03:00');
  await assert.rejects(()=>run('miss',{confirmed:true}),{code:'PHYSIO_MISS_BEFORE_END'});
  current=Date.parse(date+'T13:20:00-03:00');
  arrivedAt=date+'T13:02:00-03:00';
  await assert.rejects(()=>run('miss',{confirmed:true}),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
  arrivedAt=null;
  for(const status of ['confirmed','waiting','in_attendance','finished']){
    appointmentStatus=status;
    await assert.rejects(()=>run('miss',{confirmed:true}),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
  }
  appointmentStatus='scheduled';
  assert.equal((await run('miss',{confirmed:true})).appointmentStatus,'missed');
  assert.equal((await run('miss',{confirmed:true})).appointmentStatus,'missed');
  assert.equal(misses,1);
  assert.equal((await db('whatsapp_automation_audit').where({event_type:'PHYSIO_APPOINTMENT_MISSED'}).first()).actor_user_id,userId);
  appointmentStatus='waiting';
  await assert.rejects(()=>run(),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
  await assert.rejects(()=>run('start',{confirmed:false}),{code:'PHYSIO_START_CONFIRMATION_REQUIRED'});
  await assert.rejects(()=>run('start',{confirmed:true,status:'finished'}),{code:'PHYSIO_START_CONFIRMATION_REQUIRED'});
  assert.equal(starts,0);
  const start=()=>run('start',{confirmed:true});
  assert.deepEqual((await Promise.all([start(),start()])).map(result=>result.appointmentStatus),['in_attendance','in_attendance']);
  assert.equal(starts,1);
  assert.equal(creates,0);
  const view=await run();assert.equal(view.writeEnabled,true);assert.equal(view.progress.final,true);assert.equal(view.professional.name,'Fisio Teste');assert.equal(logins,logouts);
  const options=await run('evaluation');assert.deepEqual(options.options.map(v=>v.id),[guideId]);
  const evaluation=await run('evaluation',{processId:guideId});assert.equal(evaluation.evaluation.chief_complaint,'Sintoma sintético para consulta');
  await assert.rejects(()=>run('evaluation',{processId:otherGuide}),{status:404});
  await db('physiotherapy_evaluations').where({guide_process_id:guideId}).update({status:'DRAFT'});assert.equal((await run('evaluation',{processId:guideId})).evaluation,null);
  const answers=Object.fromEntries(['arrival','findings','procedures','response','events','guidance','plan','comparison','goals','limitations','outcome'].map(k=>[k,'Dado sintético '+k]));answers.painBefore='3';answers.painAfter='2';
  current=Date.parse(date+'T15:15:00-03:00');
  await assert.rejects(()=>run('preview',{answers,expectedProgress:JSON.stringify(progress)}),{code:'PHYSIO_OUTSIDE_SESSION'});
  await db('physio_mode_config').where({id:1}).update({evolution_access_policy:'DAY',revision:1});
  assert.equal((await run()).writeEnabled,true);
  const preview=await run('preview',{answers,expectedProgress:JSON.stringify(progress),professional_name:'Spoofed'});assert.match(preview.signedText,/Fisio Teste/);assert.ok(!preview.signedText.includes('Spoofed'));assert.match(preview.text,/Sessão 10\/10/);
  await assert.rejects(()=>run('preview',{answers,expectedProgress:'null'}),{code:'PHYSIO_SESSION_PROGRESS_CHANGED'});
  await assert.rejects(()=>run('save',{text:'Test'}),{code:'PHYSIO_CLINICAL_CONTRACT_PENDING'});
  const finalPayload={text:preview.text,expectedProgress:JSON.stringify(progress)};
  appointmentStatus='waiting';
  await assert.rejects(()=>run('finish',finalPayload),{code:'PHYSIO_APPOINTMENT_STATUS_LOCKED'});
  assert.equal(creates,0);
  appointmentStatus='in_attendance';
  await assert.rejects(()=>run('finish',finalPayload),{code:'PHYSIO_APPOINTMENT_NOT_FINALIZED'});
  assert.equal((await db('physio_evolutions').first('state')).state,'PENDING');
  waitingForFinalStatus=false;
  appointmentStatus='finished';
  const finished=await run('finish',{text:preview.text,expectedProgress:JSON.stringify(progress)});assert.equal(finished.finished,true);assert.equal(creates,1);assert.equal(updates,2);
  const stored=await db('physio_evolutions').where({appointment_external_id:'appointment-a'}).first();assert.equal(stored.state,'FINISHED');assert.equal(stored.stenci_record_id,'record-a');assert.equal(stored.snapshot_envelope.includes('Dado sintético'),false);
  const completedView=await run();assert.match(completedView.evolution.snapshot.text,/Fisio Teste/);await run('finish',{text:preview.text,expectedProgress:JSON.stringify(progress)});assert.equal(creates,1);assert.equal(updates,2);
  await assert.rejects(()=>run('finish',{text:preview.text+' alterado',expectedProgress:JSON.stringify(progress)}),{code:'PHYSIO_EVOLUTION_IMMUTABLE'});
  const [secondGuide]=await db('guide_processes').insert({patient_id:patientId,created_by:userId});
  const [continuation]=await db('guide_processes').insert({patient_id:patientId,created_by:userId,treatment_root_id:guideId,continuation_of_id:guideId,guide_number:2});
  const selection=await run();
  assert.equal(selection.processId,null);
  assert.equal(selection.writeEnabled,false);
  assert.deepEqual(selection.treatments.map(item=>item.id).sort((a,b)=>a-b),[guideId,secondGuide]);
  await assert.rejects(()=>run('preview',{answers,expectedProgress:'null'}),{code:'PHYSIO_TREATMENT_REQUIRED'});
  await assert.rejects(()=>run('read',{processId:otherGuide}),{code:'PHYSIO_TREATMENT_UNAVAILABLE'});
  await assert.rejects(()=>run('finish',{...finalPayload,processId:continuation}),{code:'PHYSIO_TREATMENT_UNAVAILABLE'});
  const storedSecond=()=>db('physio_evolutions').where({guide_process_id:secondGuide}).first();
  assert.equal(await storedSecond(),undefined);
  const secondView=await run('read',{processId:secondGuide});
  assert.equal(secondView.writeEnabled,true);
  assert.equal(secondView.progress,null);
  const secondPreview=await run('preview',{answers:{...answers,findings:'Registro separado para o segundo tratamento'},processId:secondGuide,expectedProgress:'null'});
  assert.doesNotMatch(secondPreview.text,/REAVALIAÇÃO AO FINAL/);
  const secondPayload={text:secondPreview.text,expectedProgress:'null',processId:secondGuide};
  const repeated=await Promise.all([run('finish',secondPayload),run('finish',secondPayload)]);
  assert.deepEqual(repeated.map(item=>item.recordId),['record-b','record-b']);
  assert.equal(creates,2);
  assert.equal(updates,4);
  assert.equal((await storedSecond()).state,'FINISHED');
  assert.equal((await run('read',{processId:guideId})).evolution.recordId,'record-a');
  assert.match((await run('read',{processId:secondGuide})).evolution.snapshot.text,/Registro separado para o segundo tratamento/);
  assert.doesNotMatch((await run('read',{processId:guideId})).evolution.snapshot.text,/Registro separado/);
  assert.equal((await run('finish',{...finalPayload,processId:guideId})).recordId,'record-a');
  assert.equal((await run('read',{processId:secondGuide})).writeEnabled,false);
  const [thirdGuide]=await db('guide_processes').insert({patient_id:patientId,created_by:userId});
  const [fourthGuide]=await db('guide_processes').insert({patient_id:patientId,created_by:userId});
  const [uncertain]=await db('physio_evolutions').insert({branch_id:'test',appointment_external_id:'appointment-a',
   guide_process_id:thirdGuide,patient_external_id:'patient-a',schedule_external_id:scheduleId,
   professional_id:professionalId,created_by:userId,state:'UNCERTAIN',content_hash:'x'.repeat(64),service_date:date});
  assert.equal((await run('read',{processId:fourthGuide})).writeEnabled,false);
  await assert.rejects(()=>run('finish',{...secondPayload,processId:fourthGuide}),{code:'PHYSIO_EVOLUTION_PENDING_OTHER'});
  assert.equal(creates,2);
  await db('physio_evolutions').where({id:uncertain}).del();
  await db('guide_processes').whereIn('id',[thirdGuide,fourthGuide]).update({deleted_at:db.fn.now()});
  const [pointTreatment]=await db('guide_processes').insert({patient_id:patientId,created_by:userId});
  const [generalTreatment]=await db('guide_processes').insert({patient_id:patientId,created_by:userId});
  const marks=[{x:0.33,y:0.47,kind:'ATTENTION'},{x:0.62,y:0.21,kind:'PAIN'}];
  await db('physiotherapy_evaluations').insert([pointTreatment,generalTreatment].map(guide_process_id=>({
    guide_process_id,status:'COMPLETED',created_by:userId,updated_by:userId,body_marks:JSON.stringify(marks),
  })));
  const map=async(processId,bodyPointKey)=>(await run('read',{processId,bodyPointKey})).bodyFocus;
  const initialMap=await map(pointTreatment);
  const [point1,point2]=initialMap.points;
  assert.deepEqual(initialMap.points.map(item=>item.covered),[false,false]);
  assert.equal(initialMap.canChooseGeneral,true);
  await assert.rejects(()=>run('preview',{answers,expectedProgress:'null',processId:pointTreatment,bodyPointKey:'c'.repeat(64)}),{code:'PHYSIO_BODY_POINT_UNAVAILABLE'});
  const firstPoint={processId:pointTreatment,bodyPointKey:point1.key,expectedProgress:'null'};
  const firstPointPreview=await run('preview',{...firstPoint,answers});
  assert.match(firstPointPreview.signedText,/Ponto do mapa corporal: Ponto 1 · Atenção/);
  const firstPointFinish={...firstPoint,text:firstPointPreview.text};
  const firstPointNote=await run('finish',firstPointFinish);
  assert.equal(firstPointNote.recordId,'record-c');
  assert.equal((await run('finish',firstPointFinish)).recordId,firstPointNote.recordId);
  await assert.rejects(()=>run('finish',{...firstPointFinish,text:'Texto diferente'}),{code:'PHYSIO_EVOLUTION_IMMUTABLE'});
  const partialMap=await map(pointTreatment);
  assert.deepEqual(partialMap.points.map(item=>item.covered),[true,false]);
  assert.equal(partialMap.requiresPoint,true);
  await assert.rejects(()=>run('finish',{...firstPointFinish,bodyPointKey:''}),{code:'PHYSIO_BODY_POINT_REQUIRED'});
  const secondPoint={...firstPoint,bodyPointKey:point2.key,text:'Evolução de outro ponto'};
  assert.equal((await run('finish',secondPoint)).recordId,'record-d');
  assert.deepEqual((await map(pointTreatment)).points.map(item=>item.covered),[true,true]);
  assert.deepEqual((await map(generalTreatment)).points.map(item=>item.covered),[false,false]);
  assert.equal((await run('finish',{processId:generalTreatment,expectedProgress:'null',text:'Evolução geral do tratamento'})).recordId,'record-e');
  assert.deepEqual((await map(generalTreatment)).points.map(item=>item.covered),[true,true]);
  await assert.rejects(()=>run('finish',{...secondPoint,processId:generalTreatment}),{code:'PHYSIO_BODY_SCOPE_COVERED'});
  assert.equal(creates,5);
  assert.match((await run('read',{processId:pointTreatment,bodyPointKey:point2.key})).evolution.snapshot.text,/Ponto 2 · Dor/);
  console.log('PASS body map: two independent points, already covered points remain locked, general scope covers all, treatments stay independent.');
  await db('guide_processes').whereIn('id',[secondGuide,continuation]).update({deleted_at:db.fn.now()});
  assert.equal((await run('read',{processId:secondGuide})).evolution.recordId,'record-b');
  await db('physio_evolutions').where({guide_process_id:guideId}).update({guide_process_id:null});
  assert.equal((await run()).evolution.recordId,'record-a','A legacy snapshot remains individually readable');
  console.log('PASS multiple clinical notes: two distinct Stenci records for one appointment, treatment isolation and immutable receipts.');
  await assert.rejects(()=>run('read',{}, {appointmentId:'other'}),{status:404});
  assert.equal((await run()).writeEnabled,false);
  await db('physio_mode_config').where({id:1}).update({evolution_access_policy:'CURRENT_SESSION',revision:2});await assert.rejects(()=>run(),{code:'PHYSIO_OUTSIDE_SESSION'});
  current=Date.parse(date+'T13:20:00-03:00');expire=true;clockCalls=0;await assert.rejects(()=>run('evaluation',{processId:guideId}),{code:'PHYSIO_OUTSIDE_SESSION'});expire=false;
  await db('physiotherapist_user_links').where({user_id:userId}).delete();await assert.rejects(()=>run(),{code:'PHYSIO_ACCESS_UNAVAILABLE'});
  validSession=false;await assert.rejects(()=>run(),{code:'PHYSIO_SESSION_REQUIRED'});assert.equal(logins,logouts);
  assert.equal((await db('physiotherapy_evaluations').where({guide_process_id:guideId}).first()).chief_complaint,'Sintoma sintético para consulta');
  // Administrative preview bypasses only time, preserving clinical scope and disabled writes.
  const [adminPerson]=await db('people').insert({full_name:'Administrador teste'}),[adminId]=await db('users').insert({username:'admin-preview',person_id:adminPerson,role:'admin',status:'active'});
  session.userId=adminId;session.adminPreview=true;validSession=true;current=Date.parse(date+'T20:00:00-03:00');
  const adminRun=(action='read',body={},overrides={})=>run(action,body,{userId:adminId,...overrides});
  assert.equal((await adminRun()).professional.name,'Fisio Teste');assert.equal((await adminRun()).writeEnabled,false);
  await db('physiotherapy_evaluations').where({guide_process_id:guideId}).update({status:'COMPLETED'});
  assert.equal((await adminRun('evaluation',{processId:guideId})).evaluation.chief_complaint,'Sintoma sintético para consulta');
  assert.match((await adminRun('preview',{answers,expectedProgress:'null'})).signedText,/Fisio Teste/);
  await assert.rejects(()=>adminRun('evaluation',{processId:otherGuide}),{status:404});
  await assert.rejects(()=>adminRun('read',{}, {appointmentId:'other'}),{status:404});
  await assert.rejects(()=>adminRun('start',{confirmed:true}),{code:'PHYSIO_PREVIEW_READ_ONLY'});
  await assert.rejects(()=>adminRun('miss',{confirmed:true}),{code:'PHYSIO_PREVIEW_READ_ONLY'});
  await assert.rejects(()=>adminRun('finish',{text:'Test',expectedProgress:JSON.stringify(progress)}),{code:'PHYSIO_PREVIEW_READ_ONLY'});
  await db('users').where({id:adminId}).update({role:'user'});await assert.rejects(()=>adminRun(),{code:'PHYSIO_PREVIEW_UNAVAILABLE'});
  await db('users').where({id:adminId}).update({role:'admin'});await db('professionals').where({id:professionalId}).update({active:0});await assert.rejects(()=>adminRun(),{code:'PHYSIO_PREVIEW_UNAVAILABLE'});
  assert.equal(logins,logouts);
  console.log('PASS administrative clinical preview: time exception, selected professional, patient/cycle scope, role/status revalidation, no writes.');
  console.log('PASS clinical evolution: counter, questionnaire, individual server signature, immutable/idempotent Stenci finalization, encrypted snapshot, evaluation isolation and session guards. Reads: '+reads);
 }finally{if(db)await db.destroy();if(created)await admin.query('DROP DATABASE ??',[name]);await admin.end();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(error=>{console.error(error.message);process.exitCode=1});
