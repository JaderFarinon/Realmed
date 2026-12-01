const {test}=require('node:test'),assert=require('node:assert/strict'),express=require('express'),{createPatientRouter}=require('../routes/whatsapp-patients')
test('spontaneous patient access requires CPF and birth, binds context to API account and expires without exposing history',async()=>{
 let clock=0,reads=0
 const app=express();app.use(express.json(),(req,_res,next)=>{req.apiUser={id:Number(req.get('Test-User')||1)};next()});app.use('/patients',createPatientRouter({branch:()=> 'branch',now:()=>clock,connector:{lookupPatient:async()=>({id:'verified-patient',name:'Paciente teste',birthDate:'1990-01-01'}),history:async()=>{reads++;return {items:[{appointmentId:'appointment',patientId:'verified-patient'}],fetchedAt:'now'}}}}))
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port+'/patients',call=async(p,body,context,user=1)=>{const r=await fetch(base+p,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','Test-User':String(user),...(context?{'X-Patient-Context':context}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}}
 try{
  const identified=await call('/identify',{cpf:'52998224725'});assert.equal(identified.status,200);assert.ok(!JSON.stringify(identified.body).includes('verified-patient'));const token=identified.body.context
  assert.equal((await call('/appointments',null,token)).status,403);assert.equal(reads,0)
  assert.equal((await call('/birth-date',{birthDate:'1990-01-01'},token,2)).status,404)
  assert.equal((await call('/birth-date',{birthDate:'1990-01-02'},token)).status,422)
  assert.equal((await call('/birth-date',{birthDate:'1990-01-01'},token)).body.verified,true)
  assert.equal((await call('/appointments',null,token)).body.patientId,'verified-patient');assert.equal(reads,1)
  clock=900001;assert.equal((await call('/appointments',null,token)).status,410)
  const second=await call('/identify',{cpf:'52998224725'});for(let i=0;i<5;i++)assert.equal((await call('/birth-date',{birthDate:'2000-01-01'},second.body.context)).status,422)
  assert.equal((await call('/identify',{cpf:'52998224725'})).status,429)
 }finally{await new Promise(resolve=>server.close(resolve))}
})
