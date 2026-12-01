const crypto=require('node:crypto')
const {fail,parseJson,recordAbsenceResponse,audit}=require('./whatsappAutomation')
const {recordContact}=require('./whatsappHandoff')
const EVENTS=new Set(['SENT','DELIVERED','READ','FAILED','RESPONSE'])
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
function validate(input,now=new Date(),response=true){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['externalEventId','event','occurredAt','messageId','errorCode','choice','text'].includes(k)))throw fail('Informe somente os campos do evento de contato.',422,'CONTACT_EVENT_INVALID')
  const clean=(x,max)=>typeof x==='string'&&x.trim()&&x.trim().length<=max?x.trim():null
  const id=clean(input.externalEventId,160),event=input.event,at=typeof input.occurredAt==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(input.occurredAt)?new Date(input.occurredAt):null
  if(!id||!EVENTS.has(event)||(!response&&event==='RESPONSE')||!at||!Number.isFinite(+at)||+at>+now)throw fail('Informe evento, externalEventId e occurredAt com fuso e sem data futura.',422,'CONTACT_EVENT_INVALID')
  if((input.messageId!=null&&!clean(input.messageId,160))||(input.errorCode!=null&&!clean(input.errorCode,120)))throw fail('Referência de mensagem ou erro inválida.',422,'CONTACT_EVENT_INVALID')
  if(event!=='RESPONSE'&&(input.choice!=null||input.text!=null))throw fail('choice/text pertencem somente ao evento RESPONSE.',422,'CONTACT_EVENT_INVALID')
  if(event==='RESPONSE'&&(!['CONTINUE_TREATMENT','STOP_TREATMENT','HUMAN_ASSISTANCE','OTHER'].includes(input.choice)||input.text!=null&&(typeof input.text!=='string'||input.text.length>2000)))throw fail('Informe uma decisão de resposta válida.',422,'CONTACT_RESPONSE_INVALID')
  return {externalEventId:id,event,occurredAt:at.toISOString(),messageId:clean(input.messageId,160),errorCode:clean(input.errorCode,120),choice:event==='RESPONSE'?input.choice:null,text:event==='RESPONSE'?(input.text||null):null}
}
async function record(db,branch,caseToken,input,now=new Date()){
  const value=validate(input,now),hash=digest(value)
  return db.transaction(async trx=>{
    const row=await trx('whatsapp_absence_cases as c').join('whatsapp_absence_batches as b','b.id','c.batch_id').where({'b.branch_id':branch,'c.case_token':caseToken}).select('c.*').forUpdate().first()
    if(!row)throw fail('Contato não encontrado.',404,'ABSENCE_CASE_NOT_FOUND')
    const previous=await trx('whatsapp_absence_contact_events').where({branch_id:branch,external_event_id:value.externalEventId}).first()
    if(previous){if(previous.case_id!==row.id||previous.digest!==hash)throw fail('Evento já utilizado com outro conteúdo.',409,'EXTERNAL_EVENT_CONFLICT');return {caseToken,event:value.event,repeated:true}}
    if(value.event==='SENT')await recordContact(trx,branch,caseToken,{externalEventId:value.externalEventId,sentAt:value.occurredAt},now)
    if(value.event==='RESPONSE'){
      const last=await trx('whatsapp_absence_contact_events').where({case_id:row.id,event:'RESPONSE'}).orderBy('occurred_at','desc').first()
      if((last?.occurred_at||row.responded_at)&&+new Date(last?.occurred_at||row.responded_at)>+new Date(value.occurredAt))throw fail('Uma resposta mais recente já foi registrada.',409,'CONTACT_RESPONSE_OUTDATED')
      await recordAbsenceResponse(trx,caseToken,{choice:value.choice,text:value.text,externalEventId:value.externalEventId},branch)
    }
    await trx('whatsapp_absence_contact_events').insert({branch_id:branch,case_id:row.id,external_event_id:value.externalEventId,event:value.event,occurred_at:new Date(value.occurredAt),message_id:value.messageId,error_code:value.errorCode,digest:hash})
    await audit(trx,'ABSENCE_CONTACT_EVENT','absence_case',row.id,{externalEventId:value.externalEventId,metadata:{event:value.event}})
    return {caseToken,event:value.event,occurredAt:value.occurredAt,repeated:false}
  })
}
const iso=x=>x?new Date(x).toISOString():null
async function enrich(db,cases){
  if(!cases.length)return cases
  const ids=cases.map(x=>x.id)
  const [events,sends,replies,notices]=await Promise.all([
    db('whatsapp_absence_contact_events').whereIn('case_id',ids).orderBy('occurred_at'),
    db('whatsapp_absence_contacts').whereIn('case_id',ids).orderBy('sent_at'),
    db('whatsapp_absence_responses').whereIn('case_id',ids).orderBy('id'),
    db('whatsapp_patient_notifications').whereIn('case_id',ids).whereNot('status','CANCELED').orderBy('created_at','desc').orderBy('event_id'),
  ])
  return cases.map(row=>{
    const entries=events.filter(e=>e.case_id===row.id),timeline=entries.map(e=>{const reply=replies.find(r=>r.case_id===row.id&&r.external_event_id===e.external_event_id);return {event:e.event,occurredAt:iso(e.occurred_at),messageId:e.message_id,errorCode:e.error_code,choice:reply?.choice||null,text:reply?.response_text||null}})
    for(const s of sends.filter(e=>e.case_id===row.id))if(!entries.some(e=>e.external_event_id===s.external_event_id))timeline.push({event:'SENT',occurredAt:iso(s.sent_at)})
    for(const r of replies.filter(e=>e.case_id===row.id))if(!entries.some(e=>e.external_event_id===r.external_event_id))timeline.push({event:'RESPONSE',occurredAt:iso(r.created_at),choice:r.choice,text:r.response_text})
    const latest=notices.find(n=>n.case_id===row.id)
    return {...row,caseId:row.id,caseToken:row.case_token,patientName:row.patient_name,phone:row.phone,
      deliveredAt:iso(entries.filter(e=>e.event==='DELIVERED').at(-1)?.occurred_at),readAt:iso(entries.filter(e=>e.event==='READ').at(-1)?.occurred_at),
      timeline:timeline.sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)).slice(-50),responseText:row.response_text||null,
      notification:latest?{eventId:latest.event_id,status:latest.status,createdAt:iso(latest.created_at),acceptedAt:iso(latest.accepted_at),sentAt:iso(latest.sent_at),deliveredAt:iso(latest.delivered_at),readAt:iso(latest.read_at),failedAt:iso(latest.failed_at),errorCode:latest.error_code,message:parseJson(latest.payload)?.message||null}:null}
  })
}
module.exports={record,validate,digest,enrich,iso}
