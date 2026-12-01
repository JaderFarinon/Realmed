const {randomUUID}=require('node:crypto')
const {fail,parseJson,audit}=require('./whatsappAutomation')
const {validate,digest,iso}=require('./whatsappContactEvents')
const transport=require('./whatsappNotificationTransport')
const writes=require('./whatsappAppointmentWrites')
const message=name=>`Olá, ${name}! Como não tivemos a confirmação da continuidade, seu tratamento ficará interrompido por enquanto e os próximos horários desta sequência foram liberados. Quando puder retomar, fale com a nossa recepção para organizarmos os próximos passos. Esperamos ver você em breve! Equipe Realmed.`
const stoppedMessage=name=>`Olá, ${name}! Conforme sua decisão de não continuar neste momento, seu tratamento foi interrompido e os próximos horários desta sequência foram liberados. Quando quiser retomar, nossa recepção estará à disposição para organizar os próximos passos. Esperamos ver você em breve! Equipe Realmed.`
const output=row=>row?{eventId:row.event_id,status:row.status,message:parseJson(row.payload)?.message,createdAt:iso(row.created_at),acceptedAt:iso(row.accepted_at),sentAt:iso(row.sent_at),deliveredAt:iso(row.delivered_at),readAt:iso(row.read_at),failedAt:iso(row.failed_at),errorCode:row.error_code}:null
async function settings(db,branch){const row=await db('whatsapp_pause_settings').where({branch_id:branch}).first();return {enabled:Boolean(row?.enabled),url:row?.webhook_url||'',secretConfigured:Boolean(row?.secret_envelope),revision:Number(row?.revision||0)}}
async function saveSettings(db,branch,input,actor,env=process.env){
  if(typeof input.enabled!=='boolean'||!Number.isSafeInteger(input.revision)||input.revision<0)throw fail('Informe ativação e revisão válidas.',422,'NOTIFICATION_SETTINGS_INVALID')
  const url=input.url?transport.urlFor(input.url).href:null,secret=input.secret
  if(secret!=null&&(typeof secret!=='string'||secret.length<24||secret.length>1000))throw fail('Use uma chave de assinatura com 24 a 1.000 caracteres.',422,'NOTIFICATION_SECRET_INVALID')
  if(url&&input.enabled)await transport.resolvePublic(new URL(url))
  return db.transaction(async trx=>{
    await trx('whatsapp_pause_settings').insert({branch_id:branch}).onConflict('branch_id').ignore()
    const row=await trx('whatsapp_pause_settings').where({branch_id:branch}).forUpdate().first()
    if(Number(row.revision)!==input.revision)throw fail('A configuração mudou. Recarregue antes de salvar.',409,'NOTIFICATION_SETTINGS_CONFLICT')
    if(input.enabled&&(!url||!secret&&!row.secret_envelope))throw fail('Informe URL e chave antes de ativar o webhook.',422,'NOTIFICATION_SETTINGS_INCOMPLETE')
    await trx('whatsapp_pause_settings').where({branch_id:branch}).update({enabled:input.enabled,webhook_url:url,secret_envelope:secret?transport.encrypt(secret,branch,env):row.secret_envelope,revision:row.revision+1,updated_at:trx.fn.now()})
    await audit(trx,'PATIENT_NOTIFICATION_CONFIGURED','whatsapp_settings',branch,{actorId:actor,metadata:{enabled:input.enabled,secretChanged:Boolean(secret)}})
    return settings(trx,branch)
  })
}
async function prepare(db,branch,proposalId,plan){
  if(plan.action!=='CANCEL'||!plan.contact?.canCancel)return null
  const eventId=randomUUID(),payload={eventId,type:'TREATMENT_INTERRUPTED',version:1,patientId:plan.anchor.patientId,bundleId:plan.anchor.bundleId,caseToken:plan.contact.caseToken||null,reason:plan.contact.choice==='STOP_TREATMENT'?'PATIENT_STOPPED':'NO_RESPONSE_AFTER_CONTACT',message:(plan.contact.choice==='STOP_TREATMENT'?stoppedMessage:message)(plan.anchor.patientName||'tudo bem'),appointmentIds:plan.sources.map(x=>x.id)}
  await db('whatsapp_patient_notifications').insert({event_id:eventId,branch_id:branch,proposal_id:proposalId,case_id:plan.contact.caseId||null,patient_id:plan.anchor.patientId,bundle_id:plan.anchor.bundleId,status:'WAITING_CORRECTION',payload:JSON.stringify(payload)}).onConflict('proposal_id').ignore()
  return output(await db('whatsapp_patient_notifications').where({branch_id:branch,proposal_id:proposalId}).first())
}
async function forProposal(db,branch,id){return output(await db('whatsapp_patient_notifications').where({branch_id:branch,proposal_id:id}).first())}
async function complete(db,branch,id,result){
  const config=await settings(db,branch)
  const status=result.status==='SUCCEEDED'?(config.enabled?'PENDING':'WAITING_CONFIGURATION'):result.status==='PARTIAL'||result.errorCode==='STENCI_WRITE_AMBIGUOUS'?'NEEDS_REVIEW':'CANCELED'
  await db('whatsapp_patient_notifications').where({branch_id:branch,proposal_id:id,status:'WAITING_CORRECTION'}).update({status,error_code:status==='WAITING_CONFIGURATION'?'WEBHOOK_NOT_CONFIGURED':status==='NEEDS_REVIEW'?'CORRECTION_NOT_COMPLETE':null,updated_at:db.fn.now()})
}
const rank={WAITING_CORRECTION:0,WAITING_CONFIGURATION:0,PENDING:0,RETRY:0,ACCEPTED:1,SENT:2,DELIVERED:3,READ:4,FAILED:0,NEEDS_REVIEW:0}
async function callback(db,branch,eventId,input,now=new Date()){
  const value=validate(input,now,false),hash=digest(value)
  return db.transaction(async trx=>{
    const row=await trx('whatsapp_patient_notifications').where({event_id:eventId,branch_id:branch}).forUpdate().first()
    if(!row)throw fail('Aviso não encontrado.',404,'PATIENT_NOTIFICATION_NOT_FOUND')
    const previous=await trx('whatsapp_notification_events').where({branch_id:branch,external_event_id:value.externalEventId}).first()
    if(previous){if(previous.notification_id!==eventId||previous.digest!==hash)throw fail('Evento já utilizado com outro conteúdo.',409,'EXTERNAL_EVENT_CONFLICT');return {...output(row),repeated:true}}
    if(!row.attempts||!parseJson(row.payload)?.phone)throw fail('O aviso ainda não foi encaminhado ao parceiro.',409,'NOTIFICATION_NOT_DISPATCHED')
    const field={SENT:'sent_at',DELIVERED:'delivered_at',READ:'read_at',FAILED:'failed_at'}[value.event]
    const update={[field]:new Date(value.occurredAt),updated_at:trx.fn.now()}
    if((value.event==='FAILED'&&!['DELIVERED','READ'].includes(row.status))||rank[value.event]>=(rank[row.status]||0)){update.status=value.event;update.error_code=value.errorCode}
    await trx('whatsapp_notification_events').insert({branch_id:branch,notification_id:eventId,external_event_id:value.externalEventId,event:value.event,occurred_at:new Date(value.occurredAt),error_code:value.errorCode,digest:hash})
    await trx('whatsapp_patient_notifications').where({event_id:eventId}).update(update)
    await audit(trx,'PATIENT_NOTIFICATION_EVENT','patient_notification',eventId,{externalEventId:value.externalEventId,metadata:{event:value.event}})
    return {...output(await trx('whatsapp_patient_notifications').where({event_id:eventId}).first()),repeated:false}
  })
}
async function dispatch(db,eventId,{connector,sender=transport.send,env=process.env,now=()=>new Date()}={}){
  let row=await db('whatsapp_patient_notifications').where({event_id:eventId}).first()
  if(!row||!['WAITING_CORRECTION','WAITING_CONFIGURATION','PENDING','RETRY'].includes(row.status))return
  const operation=await writes.getOperation(db,row.branch_id,'reception:'+row.proposal_id).catch(e=>{if(e.code==='STENCI_OPERATION_NOT_FOUND')return null;throw e})
  if(!operation||operation.status==='PENDING'){await db('whatsapp_patient_notifications').where({event_id:eventId}).update({retry_at:new Date(+now()+60000),updated_at:db.fn.now()});return}
  if(operation.status!=='SUCCEEDED'||operation.result?.status!=='SUCCEEDED'){
    await db('whatsapp_patient_notifications').where({event_id:eventId}).update({status:'NEEDS_REVIEW',error_code:'CORRECTION_NOT_COMPLETE'});return
  }
  const config=await db('whatsapp_pause_settings').where({branch_id:row.branch_id}).first()
  if(!config?.enabled||!config.webhook_url||!config.secret_envelope){await db('whatsapp_patient_notifications').where({event_id:eventId}).update({status:'WAITING_CONFIGURATION',error_code:'WEBHOOK_NOT_CONFIGURED',retry_at:new Date(+now()+300000),updated_at:db.fn.now()});return}
  const claim=randomUUID(),at=now()
  const claimed=await db('whatsapp_patient_notifications').where({event_id:eventId}).whereIn('status',['WAITING_CORRECTION','WAITING_CONFIGURATION','PENDING','RETRY']).where(q=>q.whereNull('claim_until').orWhere('claim_until','<=',at)).where(q=>q.whereNull('retry_at').orWhere('retry_at','<=',at)).where('attempts','<',8).update({claim_token:claim,claim_until:new Date(+at+120000),attempts:db.raw('attempts+1')})
  if(!claimed)return
  try{
    if(row.case_id){const contact=await db('whatsapp_absence_cases').where({id:row.case_id}).first(),reason=parseJson(row.payload)?.reason;if(!contact||!(reason==='PATIENT_STOPPED'?contact.choice==='STOP_TREATMENT':['PENDING','NO_RESPONSE'].includes(contact.choice)))throw fail('O paciente respondeu após a decisão da equipe.',409,'PATIENT_RESPONDED_AFTER_INTERRUPTION')}
    const history=await connector.history(row.patient_id)
    const payload=parseJson(row.payload),active=history.items.filter(x=>['scheduled','confirmed','waiting','in_attendance'].includes(x.status)&&Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(x.startDate)?x.startDate:x.startDate+(x.startDate.length===16?':00-03:00':'-03:00'))>+at)
    if(!Array.isArray(history.items)||history.items.some(x=>x.patientId!==row.patient_id||!Number.isFinite(Date.parse(x.startDate)))||payload.appointmentIds.some(id=>!history.items.some(x=>x.appointmentId===id&&['patient_canceled','professional_canceled'].includes(x.status))))throw fail('Confira o histórico e os cancelamentos antes de enviar.',409,'NOTIFICATION_CANCELLATION_REVIEW')
    if(active.length)throw fail('Há novos horários ativos. Confira antes de avisar sobre interrupção.',409,'PATIENT_HAS_ACTIVE_APPOINTMENTS')
    const patient=await connector.patient(row.patient_id)
    if(patient.id!==row.patient_id||!patient.phone)throw fail('Confira o telefone atual do paciente.',409,'PATIENT_PHONE_REQUIRED')
    if(payload.phone&&payload.phone!==patient.phone)throw fail('O telefone mudou desde a primeira tentativa.',409,'PATIENT_PHONE_CHANGED')
    payload.phone=patient.phone
    await db('whatsapp_patient_notifications').where({event_id:eventId,claim_token:claim}).update({payload:JSON.stringify(payload)})
    await sender(config,payload,{env})
    await db.transaction(async trx=>{const current=await trx('whatsapp_patient_notifications').where({event_id:eventId,claim_token:claim}).forUpdate().first();if(!current)return;await trx('whatsapp_patient_notifications').where({event_id:eventId}).update({status:['SENT','DELIVERED','READ','FAILED'].includes(current.status)?current.status:'ACCEPTED',accepted_at:now(),claim_until:null,retry_at:null,error_code:current.status==='FAILED'?current.error_code:null,updated_at:trx.fn.now()});await audit(trx,'PATIENT_NOTIFICATION_ACCEPTED','patient_notification',eventId,{externalEventId:eventId})})
  }catch(error){
    const attempts=Number((await db('whatsapp_patient_notifications').where({event_id:eventId}).first('attempts')).attempts)
    await db('whatsapp_patient_notifications').where({event_id:eventId,claim_token:claim}).whereIn('status',['WAITING_CORRECTION','WAITING_CONFIGURATION','PENDING','RETRY']).update({status:error.status===409||attempts>=8?'NEEDS_REVIEW':'RETRY',claim_until:null,error_code:String(error.code||'NOTIFICATION_SEND_FAILED').slice(0,120),retry_at:new Date(+now()+Math.min(3600000,60000*2**Math.min(attempts,6))),updated_at:db.fn.now()})
  }
}
function startWorker(db,{connector=require('./whatsappStenci').createWhatsAppStenci()}={}){
  let busy=false
  const timer=setInterval(async()=>{if(busy)return;busy=true;try{const rows=await db('whatsapp_patient_notifications').whereIn('status',['WAITING_CORRECTION','WAITING_CONFIGURATION','PENDING','RETRY']).where(q=>q.whereNull('retry_at').orWhere('retry_at','<=',new Date())).orderBy('updated_at').limit(10);for(const row of rows)await dispatch(db,row.event_id,{connector})}catch(error){console.error('[Avisos ao paciente]',error.code||error.name)}finally{busy=false}},60000)
  timer.unref();return ()=>clearInterval(timer)
}
async function retry(db,branch,eventId,actor,confirmed){
  if(confirmed!==true)throw fail('Confirme a nova tentativa do mesmo aviso.',422,'NOTIFICATION_RETRY_CONFIRMATION')
  return db.transaction(async trx=>{const row=await trx('whatsapp_patient_notifications').where({branch_id:branch,event_id:eventId}).forUpdate().first();if(!row)throw fail('Aviso não encontrado.',404,'PATIENT_NOTIFICATION_NOT_FOUND');if(!['RETRY','FAILED','NEEDS_REVIEW'].includes(row.status)||row.claim_until&&+new Date(row.claim_until)>Date.now())throw fail('Este aviso não aceita nova tentativa agora.',409,'NOTIFICATION_RETRY_NOT_ALLOWED');await trx('whatsapp_patient_notifications').where({event_id:eventId}).update({status:'RETRY',attempts:0,retry_at:null,claim_until:null,error_code:null,updated_at:trx.fn.now()});await audit(trx,'PATIENT_NOTIFICATION_RETRY','patient_notification',eventId,{actorId:actor});return {eventId,status:'RETRY'}})
}
module.exports={message,stoppedMessage,settings,saveSettings,prepare,forProposal,callback,dispatch,startWorker,output,retry,complete}
