// Synthetic data in an isolated temporary database; no production rows or Stenci calls.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dep=name=>require(path.join(root,'backend/node_modules',name));
async function main(){
  const env=dep('dotenv').parse(fs.readFileSync(path.join(root,'backend/.env'))),connection={host:env.DB_HOST,port:Number(env.DB_PORT),user:env.DB_USER,password:env.DB_PASS};
  assert.ok(['localhost','127.0.0.1','::1'].includes(connection.host));
  const name='realmed_physio_verify_'+Date.now()+'_'+crypto.randomBytes(3).toString('hex'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'realmed-physio-'));
  const admin=await dep('mysql2/promise').createConnection(connection);let db,pool,server,guideDb,userDb,store;
  try{
    await admin.query('CREATE DATABASE ??',[name]);
    const secret=crypto.randomBytes(32).toString('hex'),settings={...env,DB_NAME:name,JWT_SECRET:secret,NODE_ENV:'test',PERMISSIONS_ENABLED:'true',STENCI_BRANCH_ID:'test-branch'};
    const envPath=path.join(temp,'.env');fs.writeFileSync(envPath,Object.entries(settings).map(([k,v])=>k+'='+JSON.stringify(String(v))).join('\n'),{mode:0o600});process.env.DOTENV_CONFIG_PATH=envPath;
    pool=require(path.join(root,'backend/db'));db=dep('knex')({client:'mysql2',connection:{...connection,database:name}});
    for(const file of ['001_create_people.js','002_create_users.js','20250520000031_create_user_permissions.js','20260916000001_add_stenci_users.js','20260915000002_create_guide_center.js','20261014000001_create_inventory.js','20261020000006_billing_agenda_collection.js','20261020000007_billing_agenda_filters.js','20261028000001_physiotherapy_rotation.js','20261029000001_physiotherapist_face_access.js','20261106000001_add_local_authentication.js','20261111000001_system_notifications.js','20261116000001_physio_admin_preview_audit.js','20261123000005_physio_evolution_access_policy.js'])await require(path.join(root,'backend/migrations',file)).up(db);
    for(const file of ['20260916000002_add_stenci_treatment_catalog_ids.js','20261117000001_whatsapp_automation.js','20261124000002_whatsapp_schedule_block_plans.js','20261130000001_physio_schedule_requests.js','20261202000001_physio_schedule_request_rejections.js'])await require(path.join(root,'backend/migrations',file)).up(db);
    // This minimal fixture also needs the account fields used by the shared auth guard.
    await db.schema.alterTable('users', t=>{t.string('account_type',20).notNullable().defaultTo('STAFF');t.integer('supplier_id').unsigned().nullable()});
    const [person]=await db('people').insert({full_name:'Admin fictício A'}),[actor]=await db('users').insert({username:'admin-a',person_id:person,role:'admin',status:'active'});
    const [personB]=await db('people').insert({full_name:'Admin fictício B'}),[actorB]=await db('users').insert({username:'admin-b',person_id:personB,role:'admin',status:'active'});
    const [professionalA]=await db('professionals').insert({full_name:'Fisio A',type:'PHYSIOTHERAPIST',council:'CREFITO',council_number:'TEST-A',state:'PR',external_id:'c'.repeat(24)});
    const [professionalB]=await db('professionals').insert({full_name:'Fisio B',type:'PHYSIOTHERAPIST',council:'CREFITO',council_number:'TEST-B',state:'PR'});
    const scheduleA='a'.repeat(24),scheduleB='b'.repeat(24);
    await db('physiotherapy_rotation_agendas').insert([{schedule_id:scheduleA,schedule_name:'Agenda A',professional_id:professionalA,place_id:'test-place'},{schedule_id:scheduleB,schedule_name:'Agenda B',professional_id:professionalB,place_id:'test-place'}]);
    const remote=[],configFactory=()=>({branchId:'test-branch'}),serviceFactory=()=>({
      authenticateUser:async(username,password)=>{assert.equal(username,'shared-test');assert.equal(password,'shared-test-password');remote.push('login');return{stenci_user_id:'shared-id'}},
      logout:async()=>{remote.push('logout')},
      physioRead:async op=>{remote.push(op.scheduleId);
        if(op.date==='2026-11-09'){
          const times=['15:30','15:31','16:15','16:16','16:17','16:18','16:19','16:20','16:33'];
          const slots=times.map(time=>({startDate:op.date+'T'+time+':00-03:00'}));
          return{slots,items:slots.slice(2).map((slot,index)=>({...slot,id:'fit-test-'+index,patient_id:'patient-fit-'+index,patient_name:'Paciente fictício '+index,status:'in_attendance',expenses:[]}))};
        }
        return{slots:Array.from({length:6},(_,i)=>({startDate:op.date+`T12:0${i}:00Z`})),items:[{id:'today-'+op.scheduleId,patient_id:op.scheduleId===scheduleA?'patient-new':'patient-b',patient_name:op.scheduleId===scheduleA?'Paciente novo A':'Paciente B',startDate:op.date+'T12:05:00Z',status:'in_attendance',expenses:[]}]}},
      searchPatients:async()=>({items:[{id:'patient-a',name:'Paciente A',cellphone:'11999999999',email:'paciente-a@example.test',addresses:[{street:'Rua privada A'}]},{id:'patient-b',name:'Paciente B',phone:'11888888888',email:'paciente-b@example.test'},{id:'patient-new',name:'Paciente novo A',cellphone:'11777777777',addresses:[{street:'Rua privada B'}]}],hasMore:false}),
    });
    const shared=require(path.join(root,'backend/services/physioStenciSession')),createShared=shared.createPhysioSession;
    shared.createPhysioSession=options=>createShared({...options,env:{STENCI_FISIO_USERNAME:'shared-test',STENCI_FISIO_PASSWORD:'shared-test-password'},configFactory,serviceFactory});
    const refresh=require(path.join(root,'backend/services/stenciRefreshService')),originalRefresh=refresh.refreshStenci;
    refresh.refreshStenci=options=>originalRefresh({...options,configFactory,serviceFactory});
    const face=require(path.join(root,'backend/services/physiotherapistFaceRecognition'));let faceUser;
    face.enrollmentTemplates=async()=>[Array(1024).fill(1)];face.encryptTemplates=()=>({encrypted_templates:'test-only',iv:'test',auth_tag:'test'});
    face.authenticateFrames=async()=>[Array(1024).fill(1),Array(1024).fill(1)];face.matchDescriptors=async()=>faceUser;
    const express=dep('express'),jwt=dep('jsonwebtoken'),app=express();app.use(express.json());
    const users=require(path.join(root,'backend/routes/usuarios'));userDb=users.knex;app.use('/api/usuarios',users);
    app.use('/api/auth',require(path.join(root,'backend/routes/auth')));
    let accessNow=Date.parse('2026-11-11T12:00:00Z'),accessClockSequence=[];
    require(path.join(root,'backend/services/physioAgenda')).serverNow=()=>accessClockSequence.length?accessClockSequence.shift():accessNow;
    app.use('/api/physio',require(path.join(root,'backend/routes/physiotherapist-mode')));
    let periodReads=0, blockWrites=0;
    const connectors={inspectSchedulePeriod:async target=>{
      periodReads++;
      assert.equal(target.scheduleId,scheduleA);
      return {blocked:[],appointments:target.startDate.endsWith('16:00')?[]:[{appointmentId:'reserved-a',patientId:'patient-a',patientName:'Paciente fictício',phone:'11999999999',startDate:target.startDate,scheduleId:scheduleA}]};
    },block:async target=>{assert.ok(target.startDate.endsWith('16:00'),'Only the unoccupied period can be blocked');blockWrites++;return {appointmentId:'synthetic-block-a'};}};
    app.use('/api/notifications',require(path.join(root,'backend/routes/notifications')).createNotificationsRouter(db,{config:configFactory,connector:connectors}));
    app.use((e,_req,res,_next)=>{console.error(e.code||e.name);res.status(e.status||500).json({error:e.message})});
    guideDb=require(path.join(root,'backend/routes/guide-center')).knex;store=require(path.join(root,'backend/services/StenciSessionStore')).stenciSessionStore;
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))}),base='http://127.0.0.1:'+server.address().port+'/api';
    const adminToken=id=>jwt.sign({id,role:'admin'},secret,{expiresIn:'1h'});
    const call=async(method,url,body,token=adminToken(actor),expected=200)=>{
      const response=await fetch(base+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),data=response.status===204?null:await response.json();
      assert.equal(response.status,expected,`${method} ${url}: ${JSON.stringify(data)}`);return data;
    };
    const payload={nome:'Fisio local A',login:'physio.a',authProvider:'LOCAL',role:'user',status:'active',senha:'test-local-password-123',confirmarSenha:'test-local-password-123'};
    let evolutionConfig=await call('GET','/physio/config/evolution-access');assert.equal(evolutionConfig.evolution_access_policy,'CURRENT_SESSION');assert.equal(evolutionConfig.revision,0);
    await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'INVALID',revision:0},undefined,400);
    const a=await call('POST','/usuarios',payload,undefined,201),b=await call('POST','/usuarios',{...payload,nome:'Fisio local B',login:'physio.b'},undefined,201);faceUser=a.id;
    await call('PUT',`/usuarios/${a.id}/physiotherapist`,{professionalId:professionalA});await call('PUT',`/usuarios/${b.id}/physiotherapist`,{professionalId:professionalB});
    await call('PUT',`/usuarios/${b.id}/physiotherapist`,{professionalId:professionalA},undefined,409);
    await call('POST',`/usuarios/${a.id}/face`,{images:['synthetic']},undefined,201);
    assert.equal(Number((await db('user_permissions').where({user_id:a.id}).count({n:'*'}).first()).n),0,'No automatic permission grants');
    await call('POST','/auth/login',{username:'physio.a',password:'incorrect'},undefined,401);
    assert.equal((await call('GET','/notifications')).unread,0);
    const login=await call('POST','/auth/login',{username:'physio.a',password:payload.senha});assert.equal(login.user.authProvider,'LOCAL');assert.equal(login.user.physiotherapistId,professionalA);assert.equal(remote.length,0);
    const notices=await call('GET','/notifications');assert.equal(notices.unread,1);assert.match(notices.items[0].message,/Fisio local A/);
    assert.ok(!JSON.stringify(notices).includes(payload.senha));await call('GET','/notifications',undefined,login.token,403);
    await call('POST',`/notifications/${notices.items[0].id}/read`,{},undefined,204);await call('POST',`/notifications/${notices.items[0].id}/read`,{},undefined,204);
    assert.equal((await call('GET','/notifications')).unread,0);assert.equal((await call('GET','/notifications',undefined,adminToken(actorB))).unread,1);
    const future='2035-03-05',requested={scheduleId:scheduleA,date:future,kind:'pontual',action:'bloquear',currentStart:'13:00',currentEnd:'15:00',reason:'Teste sintético de bloqueio',requestKey:crypto.randomUUID()};
    await call('POST','/physio/schedule-requests',{...requested,scheduleId:scheduleB},login.token,409);
    const sendRequest=body=>call('POST','/physio/schedule-requests',body,login.token,201);
    const requests=await Promise.all([sendRequest(requested),sendRequest(requested)]),requestId=requests[0].id;
    assert.equal(requestId,requests[1].id);assert.equal(requests[0].status,'PENDING');assert.equal(periodReads,0);
    await call('POST','/physio/schedule-requests',{...requested,reason:'Alterado'},login.token,409);
    assert.deepEqual((await call('GET','/physio/schedule-requests',undefined,login.token)).items.map(item=>item.id),[requestId]);
    const adjustmentNotices=await call('GET','/notifications');assert.equal(adjustmentNotices.unread,1);assert.equal(adjustmentNotices.items[0].schedule_request_id,requestId);
    assert.ok(!JSON.stringify(adjustmentNotices).includes(requested.reason));
    const detailPath=`/notifications/schedule-requests/${requestId}`,approvePath=detailPath+'/approve';
    await call('GET',detailPath,undefined,login.token,403);
    await call('POST',approvePath,{confirmed:true},login.token,403);
    await call('POST',approvePath,{},undefined,422);
    assert.equal((await call('GET',detailPath)).automaticBlock,true);
    const approved=await Promise.all([call('POST',approvePath,{confirmed:true}),call('POST',approvePath,{confirmed:true},adminToken(actorB))]);
    assert.equal(approved[0].plan.id,approved[1].plan.id);assert.equal(approved[0].plan.status,'AWAITING_PATIENTS');assert.equal(approved[0].plan.impactedTotal,1);
    const scheduleBlocks=require(path.join(root,'backend/services/whatsappScheduleBlocks'));
    assert.deepEqual((await scheduleBlocks.listPending(db,'test-branch')).items.map(plan=>plan.id),[approved[0].plan.id]);
    const previousReads=periodReads;
    const manual=await sendRequest({...requested,kind:'definitivo',days:[1,3],requestKey:crypto.randomUUID()});
    const manualApproval=await call('POST',`/notifications/schedule-requests/${manual.id}/approve`,{confirmed:true});
    assert.equal(manualApproval.status,'APPROVED_MANUAL');assert.equal(manualApproval.plan,null);assert.equal(periodReads,previousReads);
    const rejected=await sendRequest({...requested,kind:'definitivo',days:[2,4],requestKey:crypto.randomUUID()});
    const rejectPath=`/notifications/schedule-requests/${rejected.id}/reject`;
    await call('POST',rejectPath,{},undefined,422);await call('POST',rejectPath,{confirmed:true},login.token,403);
    const rejectedResults=await Promise.all([call('POST',rejectPath,{confirmed:true}),call('POST',rejectPath,{confirmed:true},adminToken(actorB))]);
    assert.equal(rejectedResults[0].status,'REJECTED');assert.equal(rejectedResults[1].status,'REJECTED');assert.ok(rejectedResults[0].rejectedAt);assert.equal(rejectedResults[0].plan,null);
    assert.equal((await call('POST',`/notifications/schedule-requests/${rejected.id}/approve`,{confirmed:true})).status,'REJECTED');
    const rejectedList=await call('GET','/notifications/schedule-requests?status=REJECTED&search=Fisio&page=1&pageSize=5');
    assert.equal(rejectedList.pagination.total,1);assert.deepEqual(rejectedList.items.map(item=>item.id),[rejected.id]);assert.ok(['Admin fictício A','Admin fictício B'].includes(rejectedList.items[0].decidedBy));
    await call('GET','/notifications/schedule-requests?status=INVALID&pageSize=5',undefined,undefined,422);
    assert.equal(Number((await db('whatsapp_automation_audit').where({event_type:'PHYSIO_SCHEDULE_REQUEST_REJECTED',entity_id:String(rejected.id)}).count({n:'*'}).first()).n),1);
    const overlap=await sendRequest({...requested,currentStart:'14:00',requestKey:crypto.randomUUID()});
    await call('POST',`/notifications/schedule-requests/${overlap.id}/approve`,{confirmed:true},undefined,409);
    assert.equal((await call('GET',`/notifications/schedule-requests/${overlap.id}`)).status,'PENDING');
    const empty=await sendRequest({...requested,currentStart:'16:00',currentEnd:'17:00',requestKey:crypto.randomUUID()});
    assert.equal(blockWrites,0);
    const emptyPath=`/notifications/schedule-requests/${empty.id}/approve`;
    assert.equal((await call('POST',emptyPath,{confirmed:true})).plan.status,'BLOCKED');
    assert.equal((await call('POST',emptyPath,{confirmed:true})).plan.status,'BLOCKED');
    assert.equal(blockWrites,1);
    console.log('PASS schedule requests: linked scope, idempotent receipt, admin bell, management list, approval/rejection audit, occupied block queue, overlap, and manual classification.');
    assert.equal((await call('GET','/physio/me',undefined,login.token)).needsSession,true);
    const access=await call('POST','/physio/session',{},login.token);let token=access.token;
    await call('GET','/physio/config/evolution-access',undefined,token,403);
    assert.equal(access.profile.developmentMode,false);assert.equal(jwt.decode(token).authProvider,'LOCAL');assert.ok(jwt.decode(token).exp<=jwt.decode(login.token).exp);
    assert.deepEqual(remote,['login','logout']);const before=remote.length;assert.equal((await call('POST','/physio/session',{},token)).token,undefined);assert.equal(remote.length,before);
    const agenda=await call('GET',`/physio/agenda?date=2026-11-11&professionalId=${professionalB}&scheduleId=${scheduleB}`,undefined,token);
    assert.equal(agenda.items.length,1);assert.equal(agenda.items[0].schedule_id,scheduleA);assert.ok(!remote.includes(scheduleB));assert.deepEqual(remote.slice(-3),['login',scheduleA,'logout']);
    const visit={branch_id:'test-branch',service_date:'2026-11-10',schedule_name:'Agenda A',patient_name:'Paciente A',insurance_name:'Teste',start_at:'2026-11-10T12:00:00Z',status:'finished',is_evaluation:false,is_session:true,expenses:'[]',collected_at:new Date()};
    await db('billing_stenci_appointments').insert([{...visit,external_id:'visit-a',patient_external_id:'patient-a',schedule_id:scheduleA},{...visit,external_id:'visit-b',patient_external_id:'patient-a',schedule_id:scheduleB,schedule_name:'Agenda B'},{...visit,external_id:'visit-b2',patient_external_id:'patient-b',schedule_id:scheduleB,schedule_name:'Agenda B'}]);
    await db('billing_stenci_appointments').insert({...visit,external_id:'visit-shared',patient_external_id:'patient-a',schedule_id:scheduleB,schedule_name:'Agenda B',schedule_memberships:JSON.stringify([{id:scheduleB,name:'Agenda B'},{id:scheduleA,name:'Agenda A'}])});
    const patients=await call('GET','/physio/patients/search?search=Paciente',undefined,token);
    assert.deepEqual(patients.items.map(p=>p.external_id).sort(),['patient-a','patient-new']);assert.deepEqual(patients.items[0].appointments.map(a=>a.schedule),['Agenda A','Agenda A']);
    assert.ok(!JSON.stringify(patients).includes('11999999999'));assert.ok(!JSON.stringify(patients).includes('@example.test'));assert.ok(!JSON.stringify(patients).includes('Rua privada'));
    for(const patient of patients.items)assert.deepEqual(Object.keys(patient).sort(),['appointments','birth_date','cpf','external_id','full_name']);
    await db('billing_stenci_appointments').insert(['scheduled','waiting','in_attendance','missed'].map(status=>({
      ...visit,status,external_id:'not-completed-'+status,patient_external_id:'patient-a',schedule_id:scheduleA,
    })));
    const production=await call('GET','/physio/production?start=2026-11-01&end=2026-11-30',undefined,token);
    assert.deepEqual(production.totals,{appointments:2,completed:2,sessions:2});
    assert.equal(agenda.sessions.length,1);assert.equal(agenda.sessions[0].start_time,'09:00');assert.equal(agenda.sessions[0].end_time,'09:45');
    await db('billing_stenci_appointments').insert({...visit,external_id:'private-patient-new',patient_external_id:'patient-new',schedule_id:scheduleB,schedule_name:'Agenda B'});
    const detail=await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-11`,undefined,token);
    assert.equal(detail.appointment.patient_id,'patient-new');assert.deepEqual(detail.history,[]);assert.deepEqual(detail.capabilities,{start:false,saveEvolution:false,finish:true});assert.equal(detail.clinicalHistoryAvailable,true);
    assert.equal(detail.server_time,'2026-11-11T12:00:00.000Z');assert.equal(detail.session.end_minute,585);
    accessNow=Date.parse('2026-11-11T11:59:59.999Z');
    const outside=await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-11&now=2026-11-11T12:15:00Z&server_time=2026-11-11T12:15:00Z`,undefined,token,409);
    assert.equal(outside.code,'PHYSIO_OUTSIDE_SESSION');assert.equal(outside.appointment,undefined);
    accessNow=Date.parse('2026-11-11T12:45:00Z');await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-11`,undefined,token,409);
    accessClockSequence=[Date.parse('2026-11-11T12:44:59.999Z'),Date.parse('2026-11-11T12:45:00Z')];
    await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-11`,undefined,token,409);assert.equal(accessClockSequence.length,0,'Revalidate the window after reading history');
    accessNow=Date.parse('2026-11-11T12:00:00Z');
    await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-10`,undefined,token,409);
    await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-12`,undefined,token,409);
    evolutionConfig=await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'DAY',revision:evolutionConfig.revision});
    accessNow=Date.parse('2026-11-11T12:45:00Z');
    assert.equal((await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-11`,undefined,token)).evolution_access_policy,'DAY');
    await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-12`,undefined,token,409);
    evolutionConfig=await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'UNRESTRICTED',revision:evolutionConfig.revision});
    assert.equal((await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-11-12`,undefined,token)).evolution_access_policy,'UNRESTRICTED');
    evolutionConfig=await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'CURRENT_AND_ADJACENT',revision:evolutionConfig.revision});
    evolutionConfig=await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'CURRENT_SESSION',revision:evolutionConfig.revision});
    assert.equal(Number((await db('physio_mode_config_audit').count({n:'*'}).first()).n),4);
    await call('PUT','/physio/config/evolution-access',{evolution_access_policy:'DAY',revision:0},undefined,409);
    accessNow=Date.parse('2026-11-11T12:00:00Z');
    await call('GET',`/physio/agenda/today-${scheduleB}?date=2026-11-11`,undefined,token,404);
    await call('GET',`/physio/agenda/today-${scheduleA}?date=2026-02-31`,undefined,token,400);
    accessNow=Date.parse('2026-11-09T16:40:00-03:00');
    const fitted=await call('GET','/physio/agenda?date=2026-11-09',undefined,token);
    assert.equal(fitted.sessions.length,1);assert.equal(fitted.sessions[0].start_time,'16:15');assert.equal(fitted.sessions[0].end_time,'17:00');assert.equal(fitted.sessions[0].items.length,7);
    for(let index=0;index<7;index++){
      const current=await call('GET',`/physio/agenda/fit-test-${index}?date=2026-11-09`,undefined,token);
      assert.equal(current.session.end_minute,1020);assert.equal(current.appointment.id,'fit-test-'+index);
    }
    accessNow=Date.parse('2026-11-09T17:00:00-03:00');
    for(const id of ['fit-test-0','fit-test-6'])assert.equal((await call('GET',`/physio/agenda/${id}?date=2026-11-09`,undefined,token,409)).code,'PHYSIO_OUTSIDE_SESSION');
    accessNow=Date.parse('2026-11-11T12:00:00Z');
    const challenge=await call('POST','/physio/auth/challenge',{});const facial=await call('POST','/physio/auth/face',{challenge:challenge.id,frames:['synthetic']});assert.equal(jwt.decode(facial.token).authProvider,'LOCAL');assert.equal(Number((await db('system_notifications').where({type:'PHYSIO_PASSWORD_LOGIN'}).count({n:'*'}).first()).n),1,'Facial login does not notify admins');
    store.delete(jwt.decode(token).sid);await call('GET','/physio/agenda?date=2026-11-11',undefined,token,428);
    token=(await call('POST','/physio/session',{},token)).token;await call('GET','/physio/agenda?date=2026-11-11',undefined,token);
    await db('users').where({id:a.id}).update({status:'blocked'});for(const url of ['/physio/me','/physio/agenda?date=2026-11-11','/physio/production?start=2026-11-01&end=2026-11-30'])await call('GET',url,undefined,token,403);
    await db('users').where({id:actorB}).update({role:'user'});await call('GET','/notifications',undefined,adminToken(actorB),403);
    await db('users').where({id:a.id}).update({status:'active'});await db('physiotherapist_user_links').where({user_id:a.id}).delete();await call('GET','/physio/patients/search?search=Paciente',undefined,token,403);
    // Admin access stays separate from the regular login, and is confined to the selected professional.
    const previewToken=adminToken(actor), previewBase='/physio/admin-preview/'+professionalA;
    await call('GET',previewBase+'/me',undefined,token,403);
    await call('GET',previewBase+'/me',undefined,adminToken(actorB),403);
    assert.equal((await call('GET',previewBase+'/me',undefined,previewToken)).needsSession,true);
    const auditBefore=Number((await db('physio_admin_preview_audit').count({n:'*'}).first()).n);
    const previewOpened=await Promise.all([1,2,3].map(()=>call('POST',previewBase+'/session',{},previewToken)));
    for(const opened of previewOpened){assert.equal(opened.token,undefined);assert.equal(opened.sid,undefined);assert.equal(opened.profile.adminPreview,true);assert.equal(opened.profile.professionalName,'Fisio A')}
    assert.equal(Number((await db('physio_admin_preview_audit').count({n:'*'}).first()).n),auditBefore+1,'Concurrent openings share one session and audit');
    await call('POST',previewBase+'/session',{},previewToken);
    assert.equal(Number((await db('physio_admin_preview_audit').count({n:'*'}).first()).n),auditBefore+1);
    const adminAgenda=await call('GET',previewBase+'/agenda?date=2026-11-10&professionalId='+professionalB,undefined,previewToken);
    assert.deepEqual(adminAgenda.items.map(i=>i.schedule_id),[scheduleA]);
    for(const day of ['2026-11-10','2026-11-12']){
      const outsidePreview=await call('GET',previewBase+'/agenda/today-'+scheduleA+'?date='+day,undefined,previewToken);
      assert.equal(outsidePreview.adminPreview,true);assert.equal(outsidePreview.appointment.patient_id,'patient-new');assert.equal(outsidePreview.capabilities.start,false);
    }
    await call('GET',previewBase+'/agenda/today-'+scheduleB+'?date=2026-11-11',undefined,previewToken,404);
    for(const action of ['start','save','finish'])await call('POST',previewBase+'/agenda/today-'+scheduleA+'/clinical/'+action,{},previewToken,403);
    await call('POST',previewBase+'/agenda/today-'+scheduleA+'/start?date=2026-11-11',{confirmed:true},previewToken,403);
    await call('POST',previewBase+'/agenda/today-'+scheduleA+'/miss?date=2026-11-11',{confirmed:true},previewToken,403);
    await call('DELETE',previewBase+'/session',{},previewToken,403);
    const previewBScope='/physio/admin-preview/'+professionalB;
    await call('POST',previewBScope+'/session',{},previewToken);
    assert.equal((await call('GET',previewBScope+'/agenda?date=2026-11-11',undefined,previewToken)).items[0].schedule_id,scheduleB);
    await db('professionals').where({id:professionalA}).update({active:0});await call('GET',previewBase+'/me',undefined,previewToken,404);
    await db('professionals').where({id:professionalA}).update({active:1});
    await db('users').where({id:actor}).update({role:'user'});await call('GET',previewBase+'/agenda?date=2026-11-11',undefined,previewToken,403);
    await db('users').where({id:actor}).update({role:'admin'});
    assert.ok(store.get(jwt.decode(token).sid),'Admin preview preserves the other Stenci sessions');
    const adminSids=[...store.sessions].filter(([,s])=>s.session.adminPreview).map(([sid])=>sid);
    assert.equal(adminSids.length,2);for(const sid of adminSids)store.delete(sid);
    assert.equal((await call('GET',previewBase+'/me',undefined,previewToken)).needsSession,true);
    await call('GET',previewBase+'/agenda?date=2026-11-11',undefined,previewToken,428);
    console.log('PASS admin preview: roles, revocation, coalescing, audit, per-professional isolation, past/future access, blocked writes, session expiry, no token replacement.');
    console.log('PASS isolated MySQL/API: local creation/link/face, password notification, individual read receipts/admin revocation, no grants, shared login/logoff, bound agenda/patients/production, grouped sessions and appointment detail scope, session recovery, blocked/unlinked accounts, no facial notification.');
  }finally{
    if(store)for(const sid of store.sessions.keys())store.delete(sid);
    if(server)await new Promise(r=>server.close(r));if(pool)await pool.end();for(const pool of [db,guideDb,userDb])if(pool)await pool.destroy();
    await admin.query('DROP DATABASE ??',[name]);await admin.end();
    assert.equal(path.dirname(path.resolve(temp)),path.resolve(os.tmpdir()));assert.ok(path.basename(temp).startsWith('realmed-physio-'));fs.rmSync(temp,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
