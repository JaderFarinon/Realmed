const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),fs=require('node:fs'),path=require('node:path')
const {createIntegrationDocsRouter,filenames,docsRoot}=require('../routes/integrationDocs')
test('documentation center and all files require active API session; revoke, rotate and expire without granting endpoints',async t=>{
 let clock=1000000,logins=0
 const user={id:7,username:'api-test',password_hash:'hash-a',status:'active',account_type:'API',auth_provider:'LOCAL',role:'user'}
 const db=table=>{assert.equal(table,'users');let filters={};return {where(x){Object.assign(filters,x);return this},async first(){return Object.entries(filters).every(([k,v])=>user[k]===v)?{...user}:null}}}
 const app=express();app.use('/docs',createIntegrationDocsRouter({db,secure:true,now:()=>clock,hasher:{compare:async(p,h)=>p==='fixture'&&h===user.password_hash},onLogin:async()=>logins++}))
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)))
 const base='http://127.0.0.1:'+server.address().port,origin=base.replace('http:','https:'),request=(p,o)=>fetch(base+p,{redirect:'manual',...o})
 const login=(username='api-test',password='fixture',destino='/docs/',headers={})=>request('/docs/login',{method:'POST',headers:{Origin:origin,...headers},body:new URLSearchParams({username,password,destino})})
 for(const name of ['',...filenames]){const r=await request('/docs/'+name);assert.equal(r.status,303,name);assert.match(r.headers.get('location'),/^\/docs\/login\?destino=/);assert.equal(r.headers.get('x-robots-tag'),'noindex');assert.equal(r.headers.get('cache-control'),'private, no-store')}
 assert.equal((await request('/docs/integracao-whatsapp.html',{method:'HEAD'})).status,303)
 assert.equal((await login('api-test','wrong')).status,401)
 assert.equal((await login('api-test','fixture','/docs/',{Origin:'https://attacker.example'})).status,403)
 for(const [key,value]of [['account_type','STAFF'],['status','blocked'],['auth_provider','STENCI'],['role','admin']]){const old=user[key];user[key]=value;assert.equal((await login()).status,401);user[key]=old}
 const valid=await login('api-test','fixture','//attacker.example');assert.equal(valid.status,303);assert.equal(valid.headers.get('location'),'/docs/')
 const set=valid.headers.get('set-cookie');assert.match(set,/^__Secure-realmed_docs=[a-f0-9]{64};/);for(const x of ['Path=/docs','HttpOnly','Secure','SameSite=Lax','Max-Age=3600'])assert.ok(set.split('; ').includes(x));const cookie=set.split(';')[0]
 for(const name of filenames){const r=await request('/docs/'+name,{headers:{Cookie:cookie}});assert.equal(r.status,200,name);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);if(/\.(json|yaml|drawio)$/.test(name))assert.match(r.headers.get('content-disposition'),/^attachment/);const bytes=Buffer.from(await r.arrayBuffer());assert.deepEqual(bytes,fs.readFileSync(path.join(docsRoot,name)))}
 assert.equal((await request('/docs/unknown.html',{headers:{Cookie:cookie}})).status,404)
 assert.equal((await request('/docs/%2e%2e%2fapp.js',{headers:{Cookie:cookie}})).status,404)
 assert.equal((await request('/docs/logout',{method:'POST',headers:{Cookie:cookie,Origin:'https://attacker.example'}})).status,403)
 assert.equal((await request('/docs/',{headers:{Cookie:cookie}})).status,200)
 user.password_hash='hash-b';assert.equal((await request('/docs/',{headers:{Cookie:cookie}})).status,303)
 const second=await login(),cookie2=second.headers.get('set-cookie').split(';')[0];clock+=3600000;assert.equal((await request('/docs/',{headers:{Cookie:cookie2}})).status,303)
 const third=await login(),cookie3=third.headers.get('set-cookie').split(';')[0];user.status='blocked';assert.equal((await request('/docs/',{headers:{Cookie:cookie3}})).status,303);user.status='active'
 const fourth=await login(),cookie4=fourth.headers.get('set-cookie').split(';')[0];assert.equal((await request('/docs/logout',{method:'POST',headers:{Cookie:cookie4,Origin:origin}})).status,303);assert.equal((await request('/docs/',{headers:{Cookie:cookie4}})).status,303)
 assert.equal(logins,4)
})
test('materials stay private, links are complete and API guide remains separate from diagram',()=>{
 assert.equal(fs.existsSync(path.resolve(docsRoot,'../../frontend/public/docs')),false)
 const index=fs.readFileSync(path.join(docsRoot,'index.html'),'utf8'),guide=fs.readFileSync(path.join(docsRoot,'integracao-whatsapp.html'),'utf8')
 assert.match(index,/<h1>Documentações técnicas<\/h1>/);for(const name of filenames.filter(n=>n!=='index.html'))assert.ok(index.includes(`href="${name}"`),name)
 assert.match(guide,/href="\/docs\/">Todas as documentações/);assert.ok(!/draw\.io|\.drawio/i.test(guide));assert.ok(!/onclick=/.test(guide));assert.match(guide,/\.print.*addEventListener/)
})
test('docs form respects the same failed-login budget supplied to the API route',async t=>{
 const shared=require('express-rate-limit')({windowMs:60000,limit:2,skipSuccessfulRequests:true}),app=express()
 app.post('/api/auth/login',shared,(_req,res)=>res.sendStatus(401))
 const db=()=>({where(){return this},async first(){return null}})
 app.use('/docs',createIntegrationDocsRouter({db,secure:false,loginLimiter:shared,hasher:{compare:async()=>false}}))
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)))
 const base='http://127.0.0.1:'+server.address().port
 assert.equal((await fetch(base+'/api/auth/login',{method:'POST'})).status,401)
 const attempt=()=>fetch(base+'/docs/login',{method:'POST',redirect:'manual',headers:{Origin:base},body:new URLSearchParams({username:'test',password:'bad'})})
 assert.equal((await attempt()).status,401);assert.equal((await attempt()).status,429)
})
