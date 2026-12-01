const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const events=require('../services/whatsappContactEvents'),w=require('../services/whatsappNotificationTransport')
test('contact events require explicit type, scoped identity and real timestamp; delivery cannot invent a patient decision',()=>{
 const now=new Date('2026-11-27T15:00:00Z'),value={externalEventId:'event',event:'SENT',occurredAt:'2026-11-27T11:00:00-03:00'}
 assert.equal(events.validate(value,now).occurredAt,'2026-11-27T14:00:00.000Z')
 for(const changed of [{event:'WHATEVER'},{occurredAt:'2026-11-27T12:00'},{occurredAt:'2027-01-01T00:00Z'},{choice:'STOP_TREATMENT'},{patientId:'another'},{event:'RESPONSE',choice:'NO_RESPONSE'}])assert.throws(()=>events.validate({...value,...changed},now))
 assert.equal(events.validate({...value,event:'RESPONSE',choice:'CONTINUE_TREATMENT'},now).choice,'CONTINUE_TREATMENT')
 assert.throws(()=>events.validate({...value,event:'RESPONSE',choice:'STOP_TREATMENT'},now,false))
})
test('webhook keys are encrypted per branch and require the same server key',()=>{
 const env={JWT_SECRET:'test-key'},secret='partner-secret-abcdefghijklmnopqrstuvwxyz',value=w.encrypt(secret,'branch',env)
 assert.ok(!value.includes(secret));assert.equal(w.decrypt(value,'branch',env),secret);assert.throws(()=>w.decrypt(value,'other',env));assert.throws(()=>w.decrypt(value,'branch',{JWT_SECRET:'changed'}))
})
test('notification transport signs raw bytes, pins public DNS, preserves event id and refuses insecure redirects',async()=>{
 const env={JWT_SECRET:'test-key'},payload={eventId:'event-1',type:'TREATMENT_INTERRUPTED'},secret='partner-secret-abcdefghijklmnopqrstuvwxyz',row={branch_id:'branch',webhook_url:'https://partner.example/hook',secret_envelope:w.encrypt(secret,'branch',env)};let sent
 const request=(url,opts,callback)=>{const req=new EventEmitter();req.end=body=>{sent={url,opts,body};const res=new EventEmitter();res.statusCode=202;res.resume=()=>{};callback(res)};return req}
 assert.deepEqual(await w.send(row,payload,{env,request,lookup:async()=>[{address:'8.8.8.8',family:4}],now:()=>200000}),{accepted:true})
 assert.equal(sent.body,JSON.stringify(payload));assert.equal(sent.opts.headers['Idempotency-Key'],'event-1');assert.equal(sent.opts.headers['X-Realmed-Signature'],w.signature(sent.body,'200',secret));assert.ok(!JSON.stringify(sent.opts).includes(secret))
 for(const url of ['http://partner.example/hook','https://user:secret@partner.example/hook'])assert.throws(()=>w.urlFor(url))
 await assert.rejects(()=>w.send({...row,webhook_url:'https://127.0.0.1/hook'},payload,{env,request:()=>{throw Error('must not request')},lookup:async()=>[{address:'127.0.0.1',family:4}]}),e=>e.code==='PAUSE_WEBHOOK_ADDRESS_INVALID')
 const redirectRequest=(_url,_opts,callback)=>{const req=new EventEmitter();req.end=()=>callback({statusCode:302,resume(){}});return req}
 await assert.rejects(()=>w.send(row,payload,{env,request:redirectRequest,lookup:async()=>[{address:'8.8.8.8',family:4}]}),e=>e.code==='PAUSE_WEBHOOK_REJECTED')
})
