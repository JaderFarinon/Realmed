// Read-only public checks: static artifacts, health and anonymous access rejection.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),path=require('node:path')
const base='https://realmed.qyvia.com.br',api='https://realmedapi.qyvia.com.br'
const files=['integracao-whatsapp.html','fluxo-whatsapp-realmed.drawio','whatsapp-realmed-openapi.yaml','realmed-whatsapp.postman_collection.json']
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
;(async()=>{
 const report=[]
 for(const file of files){
  const response=await fetch(base+'/docs/'+file,{redirect:'manual',signal:AbortSignal.timeout(20000)});assert.equal(response.status,303,file)
  assert.match(response.headers.get('location'),/^\/docs\/login\?destino=/)
  assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('x-robots-tag'),'noindex')
  report.push({file,status:response.status,requiresDocsLogin:true})
 }
 const site=await fetch(base,{signal:AbortSignal.timeout(20000)});assert.equal(site.status,200)
 const health=await fetch(api+'/api/health',{signal:AbortSignal.timeout(20000)});assert.equal(health.status,200);assert.equal((await health.json()).status,'ok')
 for(const url of ['/api/integrations/whatsapp/v1/health','/api/integrations/whatsapp/v1/appointments/scheduled','/api/usuarios/api-endpoints','/api/physio/config/evolution-access']){
  const response=await fetch(api+url,{signal:AbortSignal.timeout(20000)});assert.equal(response.status,401,url)
 }
 const invalid=await fetch(api+'/api/integrations/whatsapp/v1/health',{headers:{Authorization:'Bearer invalid-shared-service-token'},signal:AbortSignal.timeout(20000)})
 assert.equal(invalid.status,401);assert.equal((await invalid.json()).code,'API_TOKEN_INVALID')
 assert.match(invalid.headers.get('Cache-Control'),/no-store/)
 console.log(JSON.stringify({site:200,apiHealth:200,anonymousAccess:'rejected',staticTokenBypass:'rejected',artifacts:report},null,2))
})().catch(e=>{console.error(e.message);process.exitCode=1})
