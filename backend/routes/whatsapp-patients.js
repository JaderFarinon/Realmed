const express=require('express'),crypto=require('node:crypto'),rateLimit=require('express-rate-limit')
const r=require('../services/evaluationBooking')
function createPatientRouter({connector,branch,now=Date.now}){
 const router=express.Router(),contexts=r.createContexts({now,ttlMs:15*60000}),attempts=new Map()
 const handle=fn=>async(req,res)=>{try{await fn(req,res)}catch(e){if(e.status===429)res.set('Retry-After','900');res.status(e.status||502).json({error:e.status?e.message:'Não foi possível conferir o paciente.',code:e.code||'PATIENT_ACCESS_FAILED'})}}
 const identity=req=>({owner:req.apiUser.id,branch:branch()})
 const checked=(req,fn)=>contexts.run(req.get('X-Patient-Context'),item=>{const scope=identity(req);if(item.owner!==scope.owner||item.branch!==scope.branch)throw r.fail('Contexto inexistente.',404,'PATIENT_CONTEXT_INVALID');return fn(item)})
 router.use(rateLimit({windowMs:60000,limit:30,keyGenerator:req=>String(req.apiUser.id),standardHeaders:'draft-8',legacyHeaders:false}))
 router.post('/identify',handle(async(req,res)=>{
  if(!r.validCpf(req.body?.cpf))throw r.fail('Informe um CPF válido.',422,'PATIENT_CPF_INVALID')
  const cpf=r.digits(req.body.cpf),scope=identity(req),key=crypto.createHash('sha256').update(scope.branch+':'+cpf).digest('hex')
  for(const[k,v]of attempts)if(v.until<=now())attempts.delete(k)
  if(attempts.get(key)?.count>=5)throw r.fail('Aguarde 15 minutos ou fale com a recepção.',429,'PATIENT_BIRTH_LIMIT')
  const patient=await connector.lookupPatient(cpf)
  res.json({context:contexts.create({...scope,patient,key,verified:false}),needsBirthDate:true,expiresInSeconds:900})
 }))
 router.post('/birth-date',handle(async(req,res)=>res.json(await checked(req,item=>{
  const previous=attempts.get(item.key)||{count:0,until:now()+900000}
  if(previous.count>=5)throw r.fail('Aguarde 15 minutos ou fale com a recepção.',429,'PATIENT_BIRTH_LIMIT')
  if(!r.dateOnly(req.body?.birthDate)||!item.patient||req.body.birthDate!==item.patient.birthDate){if(attempts.size>=10000&&!attempts.has(item.key))throw r.fail('Tente novamente mais tarde.',503,'PATIENT_ACCESS_BUSY');previous.count++;attempts.set(item.key,previous);throw r.fail('Os dados não conferem. Confira CPF e nascimento.',422,'PATIENT_IDENTITY_MISMATCH')}
  item.verified=true;return {verified:true,patient:{id:item.patient.id,name:item.patient.name}}
 }))))
 router.get('/appointments',handle(async(req,res)=>res.json(await checked(req,async item=>{
  if(!item.verified)throw r.fail('Confirme CPF e nascimento.',403,'PATIENT_BIRTH_REQUIRED')
  const result=await connector.history(item.patient.id)
  return {patientId:item.patient.id,items:result.items,fetchedAt:result.fetchedAt,complete:true}
 }))))
 return router
}
module.exports={createPatientRouter}
