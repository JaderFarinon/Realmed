const crypto=require('node:crypto')
const {fail,parseJson,audit}=require('./whatsappAutomation')
const {localToday,dateText,daysBetween,enqueueRange}=require('./billingAgendaCollection')
const TYPES=new Set(['HOLIDAY','RECESS','COLLECTIVE_VACATION'])
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x
const shift=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
const units=e=>parseJson(e.place_ids)||[]
const notificationDate=e=>Number.isSafeInteger(Number(e.notice_days))&&e.notice_days!=null?shift(dateText(e.start_date),-Number(e.notice_days)):null
const output=e=>({id:Number(e.id),revision:Number(e.revision),name:e.name,type:e.type,startDate:dateText(e.start_date),endDate:dateText(e.end_date),advanceDays:Number(e.notice_days),notificationDate:notificationDate(e),placeIds:units(e),message:e.message||null})
const HOUR=3600000
function configured(){
  const config=require('../../integrations/stenci/config').getStenciConfig()
  return Boolean(config.enabled&&process.env.STENCI_BILLING_COLLECTION_ENABLED!=='false'&&require('./billingCollectorCredentials').configured())
}

async function validatePlaces(db,branchId,data){
  const selected=parseJson(data.place_ids)||[]
  if(!TYPES.has(data.type)||!selected.length)return
  const known=await db('whatsapp_locations').where({branch_id:branchId}).whereIn('place_id',selected).select('place_id')
  if(known.length!==selected.length)throw fail('Selecione somente unidades cadastradas nesta Realmed.',422,'HOLIDAY_PLACE_INVALID')
}
async function dueEvents(db,branchId,date,placeId){
  const active=await db('whatsapp_events').where({branch_id:branchId,active:1,status:'ACTIVE'}).whereIn('type',[...TYPES]).whereNull('deleted_at')
  const invalid=active.filter(e=>dateText(e.start_date)>=date&&dateText(e.start_date)<=shift(date,365)&&(!units(e).length||notificationDate(e)==null))
  if(invalid.length)throw fail('Há feriado ativo sem unidades ou antecedência configuradas. Complete o cadastro antes de consultar os avisos.',503,'HOLIDAY_CONFIGURATION_REQUIRED')
  return active.filter(e=>notificationDate(e)===date&&(!placeId||units(e).includes(placeId))).sort((a,b)=>dateText(a.start_date).localeCompare(dateText(b.start_date))||a.id-b.id)
}
async function ensureAudience(db,branchId,event,date,now=new Date()){
  const today=localToday(now),sourceStart=date<today?date:today
  await enqueueRange(db,branchId,sourceStart,dateText(event.end_date),now)
  return db.transaction(async trx=>{
    const key={branch_id:branchId,event_id:event.id,event_revision:event.revision,notification_date:date}
    await trx('whatsapp_holiday_audiences').insert({...key,source_start:sourceStart,source_end:dateText(event.end_date),source_requested_at:now}).onConflict(['branch_id','event_id','event_revision','notification_date']).ignore()
    let row=await trx('whatsapp_holiday_audiences').where(key).forUpdate().first()
    if(['READY','FAILED'].includes(row.status)&&row.expires_at&&new Date(row.expires_at)<=now){
      await trx('whatsapp_holiday_audience_patients').where({audience_id:row.id}).delete()
      await trx('whatsapp_holiday_audiences').where({id:row.id}).update({status:'WAITING_COLLECTION',prepared_at:null,expires_at:null,candidate_total:0,error_code:null,source_start:sourceStart,source_requested_at:now,updated_at:now})
      row=await trx('whatsapp_holiday_audiences').where({id:row.id}).first()
    }
    return row
  })
}

async function notifications(db,branchId,input={},now=new Date()){
  if(Object.keys(input).some(k=>!['date','placeId'].includes(k)))throw fail('Use somente date e placeId; a antecedência é definida no cadastro do feriado.',400,'HOLIDAY_QUERY_INVALID')
  const date=input.date==null?localToday(now):input.date,placeId=input.placeId==null?null:String(input.placeId)
  if(!validDate(date))throw fail('Informe date no formato AAAA-MM-DD.',400,'HOLIDAY_DATE_INVALID')
  const locations=await db('whatsapp_locations').where({branch_id:branchId}).select('place_id','name','address')
  if(placeId&&!locations.some(l=>l.place_id===placeId))throw fail('Unidade não cadastrada nesta Realmed.',404,'HOLIDAY_PLACE_NOT_FOUND')
  if(placeId==='')throw fail('Omita placeId para consultar todas as unidades.',400,'HOLIDAY_PLACE_INVALID')
  const events=await dueEvents(db,branchId,date,placeId),jobs=[]
  for(const event of events)jobs.push(await ensureAudience(db,branchId,event,date,now))
  const waiting=jobs.filter(j=>j.status!=='READY'),base={date,placeId,timeZone:'America/Sao_Paulo',serverTime:now.toISOString(),holidays:events.map(output)}
  if(waiting.length)return {...base,status:waiting.some(j=>j.status==='FAILED')?'REVIEW_REQUIRED':'PREPARING',coverage:{complete:false,preparing:waiting.filter(j=>j.status!=='FAILED').length,failed:waiting.filter(j=>j.status==='FAILED').length},items:[],retryAfterSeconds:waiting.some(j=>j.status==='FAILED')?300:30}
  const rows=jobs.length?await db('whatsapp_holiday_audience_patients').whereIn('audience_id',jobs.map(j=>j.id)).select('*'):[]
  const byId=new Map(),review=[]
  for(const row of rows){
    const result=parseJson(row.result),job=jobs.find(j=>j.id===row.audience_id),event=events.find(e=>e.id===job.event_id)
    if(!result)continue
    if(result.needsReview)review.push({patientId:row.patient_id,holidayId:Number(event.id),reason:'TREATMENT_SERIES_OR_UNIT_NOT_IDENTIFIED'})
    const treatments=(result.treatments||[]).filter(t=>!placeId||t.placeId===placeId)
    if(!treatments.length)continue
    let patient=byId.get(row.patient_id)
    if(!patient){patient={patientId:row.patient_id,patientName:result.patientName||null,phone:result.phone||null,contactable:Boolean(result.phone),notifications:[]};byId.set(row.patient_id,patient)}
    for(const unitId of [...new Set(treatments.map(t=>t.placeId))]){
      const unit=locations.find(l=>l.place_id===unitId)
      if(!unit)throw fail('A unidade do público não está configurada.',503,'HOLIDAY_PLACE_NOT_CONFIGURED')
      const notificationKey=crypto.createHash('sha256').update([branchId,event.id,event.revision,date,row.patient_id,unitId].join(':')).digest('hex')
      patient.notifications.push({notificationKey,holidayId:Number(event.id),holidayRevision:Number(event.revision),name:event.name,type:event.type,startDate:dateText(event.start_date),endDate:dateText(event.end_date),notificationDate:date,advanceDays:Number(event.notice_days),unit:{placeId:unitId,name:unit.name,address:unit.address||null},message:event.message||null,treatments:treatments.filter(t=>t.placeId===unitId)})
    }
  }
  const items=[...byId.values()].sort((a,b)=>String(a.patientName||a.patientId).localeCompare(String(b.patientName||b.patientId),'pt-BR'))
  return {...base,status:review.length?'REVIEW_REQUIRED':'READY',coverage:{complete:review.length===0,patientsChecked:rows.length,reviewRequired:review.length,preparedAt:jobs.map(j=>j.prepared_at).filter(Boolean).sort().at(0)||null},items,total:items.length,reviewRequired:review}
}

const state={running:false,pauseUntil:0}
async function tick(db,{branchId,readBatch,isConfigured=()=>true,now=new Date(),maxPatients=3,seed=true}={}){
  if(state.running||!branchId||!readBatch||!isConfigured()||+now<state.pauseUntil)return
  state.running=true
  let connection,locked=false
  const lock='rm_holiday_'+crypto.createHash('sha256').update(branchId).digest('hex').slice(0,24)
  try{
    connection=await db.client.acquireConnection()
    const [answer]=await db.raw('SELECT GET_LOCK(?,0) AS acquired',[lock]).connection(connection);locked=Number(answer[0].acquired)===1
    if(!locked)return
    if(seed)for(const date of [localToday(now),shift(localToday(now),1)]){
      let events=[];try{events=await dueEvents(db,branchId,date,null)}catch(error){if(error.code!=='HOLIDAY_CONFIGURATION_REQUIRED')throw error}
      for(const event of events)await ensureAudience(db,branchId,event,date,now)
    }
    const jobs=await db('whatsapp_holiday_audiences').where({branch_id:branchId}).whereIn('status',['WAITING_COLLECTION','PREPARING']).orderBy('notification_date').orderBy('id').limit(2)
    let allowance=maxPatients
    for(const job of jobs){
      const event=await db('whatsapp_events').where({id:job.event_id,branch_id:branchId,active:1,status:'ACTIVE',revision:job.event_revision}).whereNull('deleted_at').first()
      if(!event){await db('whatsapp_holiday_audiences').where({id:job.id}).update({status:'SUPERSEDED',updated_at:now});continue}
      if(job.status==='WAITING_COLLECTION'){
        const dates=daysBetween(dateText(job.source_start),dateText(job.source_end)),coverage=await db('billing_collection_days').where({branch_id:branchId}).whereBetween('service_date',[dateText(job.source_start),dateText(job.source_end)])
        const ready=new Set(coverage.filter(d=>d.status==='COMPLETE'&&d.last_success_at&&+new Date(d.last_success_at)>=+new Date(job.source_requested_at)-HOUR).map(d=>dateText(d.service_date)))
        if(!dates.every(d=>ready.has(d))){
          for(const day of coverage.filter(d=>d.status==='COMPLETE'&&!ready.has(dateText(d.service_date))))await db('billing_collection_days').where({branch_id:branchId,service_date:dateText(day.service_date),status:'COMPLETE'}).update({status:'QUEUED',retry_at:null,requested_at:now})
          continue
        }
        const candidates=await db('billing_stenci_appointments').where({branch_id:branchId}).whereNotNull('patient_external_id').distinct('patient_external_id')
        await db.transaction(async trx=>{
          const current=await trx('whatsapp_holiday_audiences').where({id:job.id,status:'WAITING_COLLECTION'}).forUpdate().first();if(!current)return
          for(let i=0;i<candidates.length;i+=100)await trx('whatsapp_holiday_audience_patients').insert(candidates.slice(i,i+100).map(p=>({audience_id:job.id,patient_id:p.patient_external_id}))).onConflict(['audience_id','patient_id']).ignore()
          await trx('whatsapp_holiday_audiences').where({id:job.id}).update({status:'PREPARING',candidate_total:candidates.length,updated_at:now})
        })
      }
      const pending=await db('whatsapp_holiday_audience_patients').where({audience_id:job.id,status:'PENDING'}).where(q=>q.whereNull('retry_at').orWhere('retry_at','<=',now)).orderBy('id').limit(allowance)
      const evalMappings=await db('whatsapp_service_mappings').where({branch_id:branchId,active:1,modality:'EVALUATION'}).pluck('schedule_id')
      if(await db.schema.hasTable('evaluation_booking_config')){const config=await db('evaluation_booking_config').where({id:1}).first('settings');const selected=parseJson(config?.settings)?.scheduleIds||[];evalMappings.push(...selected)}
      for(const patient of pending){
        const [result]=await readBatch([{kind:'holidayPatient',patientId:patient.patient_id,startDate:dateText(event.start_date),endDate:dateText(event.end_date),placeIds:units(event),evaluationScheduleIds:[...new Set(evalMappings)]}])
        const stillCurrent=await db('whatsapp_events').where({id:event.id,branch_id:branchId,revision:event.revision,status:'ACTIVE',active:1}).whereNull('deleted_at').first('id')
        if(!stillCurrent){await db('whatsapp_holiday_audiences').where({id:job.id}).update({status:'SUPERSEDED',updated_at:now});break}
        if(result?.patientId!==patient.patient_id||!Array.isArray(result?.treatments)){
          const attempts=Number(patient.attempts)+1
          await db('whatsapp_holiday_audience_patients').where({id:patient.id,audience_id:job.id}).update({attempts,status:attempts>=3?'ERROR':'PENDING',error_code:result?.errorCode||'HOLIDAY_PATIENT_READ_FAILED',retry_at:new Date(+now+60000)})
        }else await db('whatsapp_holiday_audience_patients').where({id:patient.id,audience_id:job.id}).update({status:'CHECKED',result:JSON.stringify(result),error_code:null,retry_at:null,attempts:Number(patient.attempts)+1})
        allowance--
      }
      const counts=await db('whatsapp_holiday_audience_patients').where({audience_id:job.id}).groupBy('status').select('status').count({n:'*'})
      if(!counts.some(c=>c.status==='PENDING')){
        const failed=counts.some(c=>c.status==='ERROR')
        const updated=await db('whatsapp_holiday_audiences').where({id:job.id,status:'PREPARING'}).update({status:failed?'FAILED':'READY',prepared_at:now,expires_at:new Date(+now+(failed?300000:HOUR)),error_code:failed?'HOLIDAY_HISTORY_INCOMPLETE':null,updated_at:now})
        if(updated)await audit(db,'HOLIDAY_AUDIENCE_PREPARED','whatsapp_event',event.id,{metadata:{revision:Number(event.revision),notificationDate:dateText(job.notification_date),complete:!failed,candidates:counts.reduce((n,c)=>n+Number(c.n),0)}})
      }
      if(allowance<=0)break
    }
  }catch(error){state.pauseUntil=Date.now()+(/AUTH|CREDENTIAL|LICENSE/.test(error.code||'')?900000:60000);throw error}
  finally{try{if(connection){try{if(locked)await db.raw('SELECT RELEASE_LOCK(?)',[lock]).connection(connection)}finally{await db.client.releaseConnection(connection)}}}finally{state.running=false}}
}

function startWorker(db){
  const {getStenciConfig}=require('../../integrations/stenci/config'),collector=require('./billingCollectorWorker'),store=require('./billingCollectorCredentials')
  const run=()=>{const config=getStenciConfig();if(config.enabled&&process.env.STENCI_BILLING_COLLECTION_ENABLED!=='false')void tick(db,{branchId:config.branchId,readBatch:collector.serviceBatch(),isConfigured:store.configured}).catch(e=>console.error('[Avisos feriados]',/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'HOLIDAY_PREPARATION_FAILED'))}
  const timer=setInterval(run,10000),first=setTimeout(run,4000);timer.unref();first.unref()
  return()=>{clearInterval(timer);clearTimeout(first)}
}
module.exports={TYPES,notificationDate,output,validatePlaces,dueEvents,ensureAudience,notifications,tick,startWorker,state,configured}
