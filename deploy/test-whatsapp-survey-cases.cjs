const assert=require('node:assert/strict')
module.exports=async({db,branch,apiBase,headers,json})=>{
 const service=require('../backend/services/whatsappAutomation'),post=body=>fetch(apiBase+'/completion-batches',{method:'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})})
 const d1=await json(await post(),201);assert.equal(d1.report_date,'2026-11-17');assert.equal((await json(await post({}),201)).id,d1.id);assert.equal((await json(await post({date:'2026-11-17'}),201)).id,d1.id)
 assert.equal((await json(await post({date:'2026-11-16'}),201)).report_date,'2026-11-16')
 for(const date of ['','not-a-date','2026-02-30','2026-11-19'])assert.equal((await json(await post({date}),422)).code,'COMPLETION_DATE_INVALID')
 assert.equal((await json(await post({other:1}),422)).code,'COMPLETION_INPUT_INVALID')
 const timeBranch='survey-clock-branch'
 await db('billing_collection_days').insert(['2025-12-31','2026-01-01'].map(service_date=>({branch_id:timeBranch,service_date,status:'COMPLETE',last_success_at:new Date('2026-01-02T12:00Z')})))
 assert.equal((await service.createCompletionBatch(db,timeBranch,{},new Date('2026-01-02T01:30:00Z'))).report_date,'2025-12-31')
 assert.equal((await service.createCompletionBatch(db,timeBranch,{},new Date('2026-01-02T03:00:00Z'))).report_date,'2026-01-01')
 await assert.rejects(()=>service.createCompletionBatch(db,'survey-missing-coverage',{},new Date('2026-01-02T12:00Z')),e=>e.code==='COMPLETION_COVERAGE_INCOMPLETE')
 const insert=async key=>{await db('whatsapp_completion_cases').insert({batch_id:d1.id,case_token:key,appointment_external_id:key,patient_external_id:key,patient_name:'Pessoa de teste',phone:'41999990000',completion_snapshot:JSON.stringify({current:10,total:10,date:'2026-11-17'})});return key}
 const key=await insert('survey-new-scale'),base={structureRating:5,serviceRating:4,professionalsRating:5,overallRating:4,externalEventId:'survey-new-event'},response=(key,body)=>fetch(apiBase+'/completion-cases/'+key+'/response',{method:'POST',headers,body:JSON.stringify(body)})
 for(const wouldRecommend of [true,false,0,11,1.5,'9',null])assert.equal((await json(await response(key,{...base,wouldRecommend}),422)).code,'SURVEY_RECOMMENDATION_INVALID')
 assert.equal((await db('whatsapp_completion_cases').where({case_token:key}).first()).response_status,'PENDING')
 const input={...base,wouldRecommend:10};assert.equal((await json(await response(key,input))).repeated,false);assert.equal((await json(await response(key,input))).repeated,true)
 assert.equal((await json(await response(key,{...input,wouldRecommend:9}),409)).code,'EXTERNAL_EVENT_CONFLICT')
 assert.equal(JSON.parse((await db('whatsapp_completion_cases').where({case_token:key}).first()).survey_response).wouldRecommend,10)
 const low=await insert('survey-low-scale');await json(await response(low,{...base,externalEventId:'survey-low-event',wouldRecommend:1}));assert.equal(JSON.parse((await db('whatsapp_completion_cases').where({case_token:low}).first()).survey_response).wouldRecommend,1)
 await assert.rejects(()=>service.recordSurveyResponse(db,key,input,'another-branch'),e=>e.code==='COMPLETION_CASE_NOT_FOUND')
 const legacy=await insert('survey-legacy-bool'),old={structureRating:5,serviceRating:4,professionalsRating:5,overallRating:4,wouldRecommend:false,comment:null}
 await db('whatsapp_completion_cases').where({case_token:legacy}).update({survey_response:JSON.stringify(old),response_status:'COMPLETED',response_external_event_id:'survey-old-event'})
 assert.equal((await json(await response(legacy,{...old,externalEventId:'survey-old-event'}))).repeated,true)
 assert.equal((await json(await response(legacy,{...old,wouldRecommend:1,externalEventId:'survey-old-event'}),409)).code,'EXTERNAL_EVENT_CONFLICT')
 assert.equal((await json(await response(legacy,{...old,wouldRecommend:9,externalEventId:'survey-replace-old-event'}),409)).code,'SURVEY_ALREADY_COMPLETED')
 assert.equal(JSON.parse((await db('whatsapp_completion_cases').where({case_token:legacy}).first()).survey_response).wouldRecommend,false)
 console.log('PASS survey: optional D-1 date, Sao Paulo month/year boundary, invalid dates/coverage, numeric 1–10, rejected booleans, exact retries, immutable legacy and branch isolation.')
}
