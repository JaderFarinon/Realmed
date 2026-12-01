// Existing HAR contracts only: complete patient history + individual appointment detail.
// Persist/return an operational projection, never notes, identity documents or clinical text.
const id=x=>typeof x==='string'&&/^[a-f0-9]{24,32}$/i.test(x)
const fail=code=>Object.assign(new Error('Não foi possível conferir o tratamento para o aviso de feriado.'),{code,status:502})
const day=value=>{
  if(typeof value!=='string')return null
  const parsed=new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(value)?value:value+(value.length===16?':00-03:00':'-03:00'))
  return Number.isFinite(+parsed)?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(parsed):null
}
const relevant=new Set(['scheduled','confirmed','waiting','in_attendance','in_service','started','finished'])
const placeOf=row=>typeof row?.placeId==='string'?row.placeId:row?.placeId?.id||row?.place?.id||null
const scheduleOf=row=>row?.scheduleId||row?.schedule?.id||null
const phone=value=>{const n=String(value||'').replace(/\D/g,'');return n.length>=10&&n.length<=15?n:null}
const consultation=(row,evaluationSchedules)=>evaluationSchedules.has(scheduleOf(row))||(row.expenses||[]).some(x=>x.expense?.type==='consultation'||String(x.expense?.code||'').replace(/\D/g,'')==='50000144')

async function holidayPatientRead(client,input){
  client.assertAuthenticated()
  const {patientId,startDate,endDate,placeIds,evaluationScheduleIds=[]}=input
  if(!id(patientId)||!Array.isArray(placeIds)||!placeIds.length||placeIds.some(p=>!id(p))||!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||endDate<startDate)throw fail('HOLIDAY_READ_INPUT_INVALID')
  const response=await client.request('/v1/appointments',{base:'api',query:{patientId,startDateTime:'2020-01-01',limit:0,offset:0}})
  if(!Array.isArray(response?.items)||response.hasMore||response.items.length>5000||(response.total!=null&&Number(response.total)!==response.items.length))throw fail('HOLIDAY_HISTORY_INCOMPLETE')
  const history=response.items,places=new Set(placeIds),evaluations=new Set(evaluationScheduleIds),details=new Map()
  if(history.some(r=>!id(r.id)||r.patient?.id!==patientId||!day(r.startDate)||typeof r.status!=='string'))throw fail('HOLIDAY_HISTORY_INVALID')
  let reads=0,needsReview=false
  const detail=async row=>{
    if(details.has(row.id))return details.get(row.id)
    if(++reads>180)throw fail('HOLIDAY_HISTORY_REVIEW_REQUIRED')
    const current=await client.request('/v1/appointments/'+row.id,{base:'apiX'})
    if(current?.id!==row.id||current.patient?.id!==patientId||!day(current.startDate)||typeof current.status!=='string')throw fail('HOLIDAY_APPOINTMENT_INVALID')
    details.set(row.id,current);return current
  }
  // A treatment can span the closure even without any session on its exact dates.
  const candidates=history.filter(r=>day(r.startDate)>=startDate&&(!placeOf(r)||places.has(placeOf(r)))&&!consultation(r,evaluations))
  const series=new Map()
  for(const candidate of candidates){
    const current=await detail(candidate)
    if(!relevant.has(current.status)||day(current.startDate)<startDate||consultation(current,evaluations))continue
    if(!placeOf(current)){needsReview=true;continue}
    if(!places.has(placeOf(current)))continue
    if(!id(current.bundleId)||!Number.isSafeInteger(current.bundle?.current)||!Number.isSafeInteger(current.bundle?.total)||current.bundle.current<1||current.bundle.total<current.bundle.current){needsReview=true;continue}
    const root=history.find(r=>r.id===current.bundleId)
    if(!root){needsReview=true;continue}
    if(day(root.startDate)>endDate)continue
    const key=current.bundleId+':'+placeOf(current),s=series.get(key)||{seriesId:current.bundleId,placeId:placeOf(current),rootDate:day(root.startDate),startDate:null,endDate:day(current.startDate)}
    if(day(current.startDate)>s.endDate)s.endDate=day(current.startDate)
    series.set(key,s)
  }
  for(const s of series.values()){
    const beforeEnd=history.filter(r=>day(r.startDate)>=s.rootDate&&day(r.startDate)<=endDate&&(!placeOf(r)||placeOf(r)===s.placeId)&&!consultation(r,evaluations))
    for(const row of beforeEnd){const current=await detail(row);if(current.bundleId!==s.seriesId||placeOf(current)!==s.placeId||!relevant.has(current.status)||consultation(current,evaluations))continue;const d=day(current.startDate);if(d<=endDate&&(!s.startDate||d<s.startDate))s.startDate=d}
  }
  const treatments=[...series.values()].filter(s=>s.startDate&&s.startDate<=endDate&&s.endDate>=startDate).map(({rootDate,...s})=>s)
  const latest=[...history].sort((a,b)=>String(b.startDate).localeCompare(String(a.startDate)))[0]?.patient||{}
  return {patientId,patientName:treatments.length?String(latest.name||'').trim().slice(0,180):null,phone:treatments.length?(phone(latest.cellphone)||phone(latest.phone)):null,treatments,needsReview,checkedAt:new Date().toISOString()}
}
module.exports={holidayPatientRead,day}
