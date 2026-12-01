const {fail}=require('./whatsappAutomation')
const active=new Set(['scheduled','confirmed','finished'])
const zone='America/Sao_Paulo',weekdays=['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY']
const date=x=>String(x||'').slice(0,10),time=x=>String(x||'').slice(11,16)
const shift=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
const millis=x=>Date.parse(String(x).length===16?x+':00-03:00':x)
function context(series,source){
 const counts=new Map()
 for(const row of series.items.filter(row=>active.has(row.status))){const d=date(row.startDate),t=time(row.startDate),day=weekdays[new Date(d+'T12:00:00Z').getUTCDay()];if(!/^\d\d:\d\d$/.test(t))continue;const key=day+':'+t,item=counts.get(key)||{weekday:day,time:t,occurrences:0};item.occurrences++;counts.set(key,item)}
 const pattern=[...counts.values()].sort((a,b)=>weekdays.indexOf(a.weekday)-weekdays.indexOf(b.weekday)||b.occurrences-a.occurrences||a.time.localeCompare(b.time))
 const blockers=[]
 if(series.items.some(r=>r.scheduleId!==source.scheduleId||r.professional?.id!==source.professional?.id))blockers.push('MIXED_SCHEDULE_OR_PROFESSIONAL')
 if(series.items.some(r=>!Array.isArray(r.expenses)||r.expenses.length))blockers.push('FINANCIAL_CONTRACT_REQUIRED')
 if(!pattern.some(p=>p.occurrences>=2))blockers.push('PATTERN_NEEDS_PATIENT_CHOICE')
 return {patientId:series.patientId,bundleId:series.bundleId,total:series.total,scheduleId:source.scheduleId,professionalId:source.professional?.id,sourceAppointmentId:source.id,sourceStatus:source.status,tail:{appointmentId:series.tail.id,startDate:series.tail.startDate,endDate:series.tail.endDate},pattern,patternConfirmed:pattern.some(p=>p.occurrences>=2),reviewRequired:blockers.length>0,blockers,appointments:series.items.map(r=>({appointmentId:r.id,scheduleId:r.scheduleId,startDate:r.startDate,endDate:r.endDate,status:r.status,professionalId:r.professional?.id,current:r.bundle.current,total:r.bundle.total}))}
}
function candidates(ctx,input={},now=new Date()){
 const horizon=input.horizonDays??60
 if(!Number.isSafeInteger(horizon)||horizon<1||horizon>90)throw fail('Use horizonDays de 1 a 90.',422,'REPLACEMENT_HORIZON_INVALID')
 const selected=input.weekdays==null?null:input.weekdays
 if(selected&&(!Array.isArray(selected)||!selected.length||selected.some(w=>!weekdays.includes(w))))throw fail('Dias da semana inválidos.',422,'REPLACEMENT_WEEKDAYS_INVALID')
 if(input.preferredTime!=null&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.preferredTime))throw fail('Horário preferido inválido.',422,'REPLACEMENT_TIME_INVALID')
 const usual=ctx.pattern.filter(p=>p.occurrences>=2),chosen=selected?selected.map(weekday=>({weekday,time:input.preferredTime||ctx.pattern.find(p=>p.weekday===weekday)?.time})):usual
 if(!chosen.length||chosen.some(p=>!p.time))throw fail('Confirme os dias e o horário com o paciente.',409,'REPLACEMENT_PATTERN_REVIEW')
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:zone}).format(now),start=date(ctx.tail.endDate)>today?date(ctx.tail.endDate):today,result=[]
 for(let n=0;n<=horizon;n++){const d=shift(start,n),day=weekdays[new Date(d+'T12:00:00Z').getUTCDay()];for(const p of chosen.filter(p=>p.weekday===day)){const startDate=d+'T'+(input.preferredTime||p.time);if(millis(startDate)>+now&&millis(startDate)>=millis(ctx.tail.endDate))result.push({date:d,startDate})}}
 return [...new Map(result.map(x=>[x.startDate,x])).values()].sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(0,20)
}
module.exports={context,candidates}
