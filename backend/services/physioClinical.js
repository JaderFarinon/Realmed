const crypto=require('node:crypto');
const {serializePhysioStenci}=require('./physioStenciSession');
const {withTransientStenci}=require('./transientStenciService');
const {groupSessions,serverNow}=require('./physioAgenda');
const {forAppointment,canAccessEvolution}=require('./physioEvolutionAccess');
const StenciClient=require('../../integrations/stenci/StenciClient');
const StenciService=require('../../integrations/stenci/StenciService');
const {generateText,signedText,toHtml}=require('./physioEvolutionText');
const {seal,unseal}=require('./physioEvolutionSnapshot');
const {treatmentOptions,readEvaluation,evolutionContext}=require('./physioClinicalContext');
const {localStart}=require('./physiotherapyRotation');
const {enqueueRange}=require('./billingAgendaCollection');
const {timestamp}=require('../../integrations/stenci/receptionAgendaRead');
const {audit}=require('./whatsappAutomation');
const fail=(message,code='PHYSIO_CLINICAL_UNAVAILABLE',status=409)=>{throw Object.assign(new Error(message),{code,status})};
const canOpenAppointment = status => status === 'in_attendance' || status === 'finished';
const lockedAppointment = 'A recepção precisa colocar o paciente Em Espera. Inicie o atendimento pela agenda.';
const canWriteAt=(status,context)=>status==='in_attendance'||status==='finished'&&context.hasFinalized;
const canRetry=(status,binding)=>status==='finished'&&binding?.state==='PENDING'&&Boolean(binding.stenci_record_id);
const available=(status,context)=>
 context.selected!==null&&!context.pendingOther&&!['FINISHED','CREATING','UNCERTAIN'].includes(context.binding?.state)&&
 !context.focus?.requiresPoint&&!context.focus?.coveredByGeneral&&
 (canWriteAt(status,context)||canRetry(status,context.binding));

function assertSelection(context) {
 if(context.selected===null)fail('Selecione o tratamento para registrar a evolução.','PHYSIO_TREATMENT_REQUIRED',422);
 if(context.focus.coveredByGeneral)fail('A evolução geral já contempla todos os pontos deste tratamento neste atendimento.','PHYSIO_BODY_SCOPE_COVERED');
 if(context.focus.requiresPoint)fail('Selecione um ponto do mapa. Este tratamento já tem uma evolução por ponto neste atendimento.','PHYSIO_BODY_POINT_REQUIRED',422);
 if(context.pendingOther)fail('Conclua ou confira a evolução pendente deste atendimento antes de registrar outra.','PHYSIO_EVOLUTION_PENDING_OTHER');
}

function createClinicalService({db,sessionStore,configFactory=require('../../integrations/stenci/config').getStenciConfig,serviceFactory,now=serverNow,accessConfigProvider=context=>forAppointment(db,context)}){
 async function identity(userId,professionalId,adminPreview=false){
  if(adminPreview)return require('./physioAdminPreview').previewIdentity(db,userId,professionalId);
  const user=await db('users as u').join('physiotherapist_user_links as l','l.user_id','u.id').join('professionals as p','p.id','l.professional_id')
   .where({'u.id':userId,'u.status':'active','u.role':'user','l.professional_id':professionalId,'p.active':1,'p.type':'PHYSIOTHERAPIST'}).whereRaw('UPPER(p.council) = ?',['CREFITO'])
   .first('u.id','p.full_name as professional_name','p.council_number','p.state');
  if(!user)fail('O vínculo do fisioterapeuta não está disponível.','PHYSIO_ACCESS_UNAVAILABLE',403);
  const schedules=await db('physiotherapy_rotation_agendas').where({professional_id:professionalId}).select('schedule_id','schedule_name','place_id');
  return {user,schedules};
 }
 async function run({sid,userId,professionalId,date,appointmentId,action='read',body={}}){
  if(!['read','evaluation','preview','start','miss','finish'].includes(action))fail('Operação clínica indisponível.','PHYSIO_CLINICAL_CONTRACT_PENDING',409);
  return serializePhysioStenci(async()=>{
   const session=sessionStore.get(sid),credentials=sessionStore.getCredentials(sid);
   if(!session||session.mode!=='physio-shared'||Number(session.userId)!==Number(userId)||Number(session.professionalId)!==Number(professionalId)||!credentials)fail('Renove a conexão da agenda.','PHYSIO_SESSION_REQUIRED',428);
    const config=configFactory(),service=serviceFactory?serviceFactory(config):new StenciService(new StenciClient({config,deadlineAt:Date.now()+60000}));
   try{return await withTransientStenci(service,async()=>{
    const auth=await service.authenticateUser(credentials.username,credentials.password,crypto.randomUUID().replace(/-/g,''));
    if(String(auth.stenci_user_id)!==String(session.stenciUserId))fail('A conexão Stenci mudou. Renove o acesso.','PHYSIO_SESSION_REQUIRED',428);
    const {schedules}=await identity(userId,professionalId,session.adminPreview===true),snapshots=[];
    for(const schedule of schedules){const data=await service.physioRead({date,scheduleId:schedule.schedule_id});snapshots.push({scheduleId:schedule.schedule_id,scheduleName:schedule.schedule_name,slots:data.slots,items:data.items.map(item=>({...item,schedule_id:schedule.schedule_id,schedule_name:schedule.schedule_name}))});}
    const sessions=groupSessions(snapshots,date),window=sessions.find(s=>s.items.some(item=>item.id===appointmentId)),appointment=window?.items.find(item=>item.id===appointmentId);
    if(!appointment)fail('Agendamento não encontrado nas suas agendas.','PHYSIO_APPOINTMENT_UNAVAILABLE',404);
    const assertCurrent=async()=>{
     if(sessionStore.get(sid)!==session && session.adminPreview)fail('Renove a conexão de visualização.','PHYSIO_SESSION_REQUIRED',428);
     if(sessionStore.get(sid)!==session)fail('A sessão terminou. Entre novamente.','AUTH_SESSION_EXPIRED',401);
     const fresh=await identity(userId,professionalId,session.adminPreview===true);
     const schedule=fresh.schedules.find(s=>s.schedule_id===appointment.schedule_id);
     if(!schedule)fail('A agenda não está mais vinculada ao fisioterapeuta.','PHYSIO_ACCESS_UNAVAILABLE',403);
     const accessConfig=await accessConfigProvider({branchId:config.branchId,professionalId,placeId:schedule.place_id,now:now()});
     if(!session.adminPreview&&!canAccessEvolution({sessions,target:window,date,now:now(),policy:accessConfig.evolution_access_policy}))fail('Este atendimento está fora da janela de evolução configurada.','PHYSIO_OUTSIDE_SESSION');
     return fresh.user;
    };
    await assertCurrent();
    if(!session.adminPreview && !['start','miss','finish'].includes(action) && !canOpenAppointment(appointment.status))
     fail(lockedAppointment,'PHYSIO_APPOINTMENT_STATUS_LOCKED');
    const branchId=String(config.branchId);
    const contextFor=(db,lock=false)=>evolutionContext(db,{branchId,appointment,date,processId:body.processId,bodyPointKey:body.bodyPointKey,lock});
    const readBoundAppointment=async()=>{
     const row=await service.physioAppointment(appointmentId);
     const start=localStart(row.startDate),expected=localStart(appointment.startDate);
     if(String(row.id)!==appointmentId||String(row.patient?.id)!==String(appointment.patient_id)||
        String(row.schedule?.id)!==String(appointment.schedule_id)||start?.date!==date||start.minute!==expected?.minute)
      fail('O agendamento mudou no Stenci. Atualize a agenda.','PHYSIO_APPOINTMENT_CHANGED');
     return row;
    };
    let result,previewPointLabel;
    if(action==='start'){
     if(session.adminPreview)fail('A visualização administrativa permite somente consulta.','PHYSIO_PREVIEW_READ_ONLY',403);
     if(body.confirmed!==true||Object.keys(body).length!==1)fail('Confirme o início do atendimento.','PHYSIO_START_CONFIRMATION_REQUIRED',422);
     await assertCurrent();
     const current=await readBoundAppointment();
     if(current.status==='waiting'){
      await assertCurrent();
      try{await service.physioStartAppointment(appointmentId);}
      catch{/* The write may have succeeded even if Stenci did not return the response. */}
      const started=await readBoundAppointment().catch(()=>null);
      if(started?.status!=='in_attendance')
       fail('O início ficou sem confirmação. Atualize a agenda e confira a situação no Stenci.','PHYSIO_START_NOT_CONFIRMED',502);
     }else if(current.status!=='in_attendance')fail(lockedAppointment,'PHYSIO_APPOINTMENT_STATUS_LOCKED');
     result={appointmentStatus:'in_attendance'};
    }else if(action==='miss'){
     if(session.adminPreview)fail('A visualização administrativa permite somente consulta.','PHYSIO_PREVIEW_READ_ONLY',403);
     if(body.confirmed!==true||Object.keys(body).length!==1)fail('Confirme a falta do paciente.','PHYSIO_MISS_CONFIRMATION_REQUIRED',422);
     const current=await readBoundAppointment();
     if(!['scheduled','missed'].includes(current.status)||current.arrivedAt)
      fail('O status mudou ou o Stenci já registra a chegada. Confira a agenda.','PHYSIO_APPOINTMENT_STATUS_LOCKED');
     const end=timestamp(current.endDate);
     if(!Number.isFinite(end)||end<timestamp(current.startDate)||end>now())
      fail('A falta fica disponível após o término do horário agendado.','PHYSIO_MISS_BEFORE_END');
     if(current.status==='scheduled'){
      await assertCurrent();
      try{await service.physioMarkAppointmentMissed(appointmentId);}
      catch{/* Read back the same appointment if the response was lost. */}
      const verified=await readBoundAppointment().catch(()=>null);
      if(verified?.status!=='missed')fail('Não foi possível confirmar a falta. Atualize a agenda e confira o status no Stenci.','PHYSIO_MISS_NOT_CONFIRMED',502);
      const branchId=String(config.branchId);
      await Promise.all([
       audit(db,'PHYSIO_APPOINTMENT_MISSED','stenci_appointment',appointmentId,{actorId:userId,metadata:{branchId,professionalId,date}}),
       enqueueRange(db,branchId,date,date,new Date(now()),true),
      ]).catch(error=>{
       console.error('[Agenda do fisioterapeuta]',error.code||error.name);
      });
     }
     result={appointmentStatus:'missed'};
    }else if(action==='evaluation')result=body.processId?await readEvaluation(db,appointment.patient_id,body.processId):{options:await treatmentOptions(db,appointment.patient_id)};
    else if(action==='preview'){
     const context=await contextFor(db);
     assertSelection(context);
     if(!session.adminPreview&&!available(appointment.status,context))
      fail('Este tratamento não está disponível para preenchimento. Confira a evolução no Stenci.','PHYSIO_APPOINTMENT_STATUS_LOCKED');
     if(body.expectedProgress!==JSON.stringify(context.progress))fail('A numeração da sessão mudou. Confira a agenda antes de gerar o texto.','PHYSIO_SESSION_PROGRESS_CHANGED');
     const text=generateText(body.answers,{date,progress:context.progress});
     previewPointLabel=context.focus.label;
     result={text,progress:context.progress};
    }else if(action==='finish'){
     if(session.adminPreview)fail('A visualização administrativa não pode gravar evoluções.','PHYSIO_PREVIEW_READ_ONLY',403);
     const currentUser=await assertCurrent();
     const fullAppointment=await readBoundAppointment();
     if(!canOpenAppointment(fullAppointment.status))fail('Inicie o atendimento pela agenda antes de finalizar.','PHYSIO_APPOINTMENT_STATUS_LOCKED');
     const base={
      appointmentId,patientId:String(appointment.patient_id),professionalId:String(session.stenciUserId),insuranceId:String(fullAppointment.insurance?.id||''),
      start:true,private:false,screeningId:'',insurancePlanId:'',tag:'',anthropometry:{cephalicPerimeter:'',abdominalCircumference:'',height:'',weight:''},
      vitalSigns:{bloodPressure:'',respiratoryFrequency:'',heartRate:'',temperature:'',saturation:''},reminder:{date:'',notes:''},cids:[],telemedicine:{active:false,meetingUrl:null}
     };
     const {binding,context,finalText}=await db.transaction(async trx=>{
      const context=await contextFor(trx,true);
      const row=context.binding;
      const finalText=signedText(body.text,currentUser,date,context.focus?.label);
      const hash=crypto.createHash('sha256').update(finalText).digest('hex');
      if(row&&Number(row.professional_id)!==Number(professionalId))
       fail('Esta evolução foi iniciada por outro fisioterapeuta. Confira o registro.','PHYSIO_EVOLUTION_CONFLICT');
      if(row?.state==='FINISHED'){
       if(row.content_hash!==hash)fail('Este tratamento já possui uma evolução finalizada neste atendimento. Consulte o registro.','PHYSIO_EVOLUTION_IMMUTABLE');
       return {binding:row,context,finalText};
      }
      if(body.expectedProgress!==JSON.stringify(context.progress))
       fail('A numeração da sessão mudou. Confira a agenda antes de finalizar.','PHYSIO_SESSION_PROGRESS_CHANGED');
      if(row){
       assertSelection(context);
       if(row.state==='UNCERTAIN'||row.state==='CREATING'&&!row.stenci_record_id)fail('A criação anterior precisa ser conferida antes de uma nova tentativa. Nenhum outro prontuário será criado.','PHYSIO_EVOLUTION_UNCERTAIN');
       if(row.content_hash!==hash)fail('Existe uma evolução iniciada para esta sessão. Preserve o texto original e confira o Stenci.','PHYSIO_EVOLUTION_CONFLICT');
       return {binding:row,context,finalText};
      }
      assertSelection(context);
      if(!canWriteAt(fullAppointment.status,context))fail('Este atendimento já foi finalizado no Stenci.','PHYSIO_APPOINTMENT_STATUS_LOCKED');
      const ids=await trx('physio_evolutions').insert({branch_id:branchId,appointment_external_id:appointmentId,guide_process_id:context.selected||null,
       body_point_key:context.focus.key,body_point_label:context.focus.label,
       patient_external_id:String(appointment.patient_id),schedule_external_id:String(appointment.schedule_id),professional_id:professionalId,created_by:userId,state:'CREATING',content_hash:hash,service_date:date,updated_at:trx.fn.now()});
      return {binding:await trx('physio_evolutions').where({id:ids[0]}).first(),context,finalText};
     });
     if(binding.state==='FINISHED'){
      if(fullAppointment.status!=='finished')fail('O status do atendimento mudou no Stenci. Confira a agenda.','PHYSIO_APPOINTMENT_CHANGED');
      result={finished:true,recordId:binding.stenci_record_id,appointmentStatus:'finished',progress:context.progress,processId:context.selected};
     }
     else{
      let recordId=binding.stenci_record_id,templateId=binding.stenci_template_id,remote;
      if(!recordId){
       try{
        const template=await service.physioDefaultTemplate();templateId=String(template.id);
        await assertCurrent();
        if(!canWriteAt((await readBoundAppointment()).status,context))
         fail('O status do atendimento mudou no Stenci. Confira a agenda.','PHYSIO_APPOINTMENT_CHANGED');
        await assertCurrent();
       }catch(error){
        await db('physio_evolutions').where({id:binding.id,state:'CREATING'}).whereNull('stenci_record_id').delete();
        throw error;
       }
       const startedAt=new Date(now()).toISOString();
       try{remote=await service.physioCreateRecord({...base,id:null,status:'pending',events:[],startDate:startedAt,endDate:'',anamnesis:{templateId,templateRenderer:null,inputs:{}}});}
       catch(error){await db('physio_evolutions').where({id:binding.id,state:'CREATING'}).update({state:'UNCERTAIN',updated_at:db.fn.now()});throw error;}
       recordId=String(remote.id);
       await db('physio_evolutions').where({id:binding.id,state:'CREATING'}).update({state:'PENDING',stenci_record_id:recordId,stenci_template_id:templateId,updated_at:db.fn.now()});
      }else remote=await service.physioReadRecord(recordId);
      if(String(remote.id)!==recordId||String(remote.patientId||remote.patient?.id)!==String(appointment.patient_id))
       fail('O Stenci retornou um prontuário diferente do registro vinculado. Solicite conferência.','PHYSIO_EVOLUTION_CONFLICT');
      if(remote.status==='finished'){
       const remoteHtml=Array.isArray(remote.anamnesis?.inputs)?remote.anamnesis.inputs.find(input=>input?.name==='content')?.value:remote.anamnesis?.inputs?.content;
       if(remoteHtml!==toHtml(finalText))fail('O prontuário já foi finalizado com outro conteúdo. Solicite conferência.','PHYSIO_EVOLUTION_CONFLICT');
      }else{
       if(remote.status!=='pending'||!canWriteAt((await readBoundAppointment()).status,context))fail('O prontuário Stenci não está disponível para finalização.','PHYSIO_EVOLUTION_CONFLICT');
       const startedAt=remote.startDate||new Date(now()).toISOString(),events=Array.isArray(remote.events)?remote.events:[];
       await assertCurrent();
       remote=await service.physioUpdateRecord(recordId,{...base,id:recordId,status:'pending',events,startDate:startedAt,endDate:'',anamnesis:{templateId,templateRenderer:null,inputs:{content:toHtml(finalText)}},telemedicine:{active:false,provider:null,roomId:null,meetingUrl:null,startedAt:null,consent:null}});
       await assertCurrent();
       if(!canWriteAt((await readBoundAppointment()).status,context))
        fail('O status do atendimento mudou no Stenci. Confira a agenda.','PHYSIO_APPOINTMENT_CHANGED');
       await assertCurrent();
       remote=await service.physioUpdateRecord(recordId,{...base,id:recordId,status:'finished',events:Array.isArray(remote.events)?remote.events:events,startDate:remote.startDate||startedAt,endDate:new Date(now()).toISOString(),anamnesis:{templateId,templateRenderer:null,inputs:{content:toHtml(finalText)}},telemedicine:{active:false,provider:null,roomId:null,meetingUrl:null,startedAt:null,consent:null}});
       if(remote.status!=='finished')fail('O Stenci não confirmou a finalização.','PHYSIO_EVOLUTION_NOT_FINISHED');
      }
      if((await readBoundAppointment()).status!=='finished')
       fail('A evolução foi gravada. O Stenci ainda não confirmou o atendimento como Finalizado. Confira e tente novamente.','PHYSIO_APPOINTMENT_NOT_FINALIZED');
      const snapshot={text:finalText,progress:context.progress,professional:{name:currentUser.professional_name,crefito:currentUser.council_number,state:currentUser.state}};
      const envelope=seal(snapshot,{branch_id:branchId,patient_external_id:String(appointment.patient_id),stenci_record_id:recordId});
      await db('physio_evolutions').where({id:binding.id}).whereIn('state',['PENDING','CREATING']).update({state:'FINISHED',stenci_record_id:recordId,stenci_template_id:templateId,snapshot_envelope:envelope,finalized_at:db.fn.now(),updated_at:db.fn.now()});
      await enqueueRange(db,branchId,date,date,new Date(now()),true).catch(error=>{
       console.error('[Produção do fisioterapeuta]',error.code||error.name);
      });
      await assertCurrent();
      result={finished:true,recordId,appointmentStatus:'finished',progress:context.progress,processId:context.selected};
     }
    }else{
     const context=await contextFor(db);
     const {binding}=context;
     const snapshot=binding?.state==='FINISHED'&&binding.snapshot_envelope?unseal(binding.snapshot_envelope,binding):null;
     const editable=available(appointment.status,context) && (!binding||Number(binding.professional_id)===Number(professionalId));
     result={progress:snapshot ? snapshot.progress??null : context.progress,appointmentStatus:appointment.status,
      writeEnabled:!session.adminPreview&&editable,
      previewEnabled:session.adminPreview?context.selected!==null&&binding?.state!=='FINISHED'&&!context.pendingOther&&!context.focus.requiresPoint&&!context.focus.coveredByGeneral:editable,
      processId:context.selected,treatments:context.options,
      bodyFocus:context.focus?{key:context.focus.key,label:context.focus.label,points:context.focus.points,
       requiresPoint:context.focus.requiresPoint,canChooseGeneral:context.focus.canChooseGeneral,completed:context.focus.completed}:null,
      evolution:binding?{state:binding.state,recordId:binding.stenci_record_id,snapshot}:null};
    }
    const currentUser=await assertCurrent();
    if(action==='preview')result.signedText=signedText(result.text,currentUser,date,previewPointLabel);
    return {...result,professional:{name:currentUser.professional_name,crefito:currentUser.council_number,state:currentUser.state},server_time:new Date(now()).toISOString()};
   });}finally{credentials.username='';credentials.password='';}
  });
 }
 return {run};
}
module.exports={createClinicalService,canOpenAppointment,lockedAppointment};
