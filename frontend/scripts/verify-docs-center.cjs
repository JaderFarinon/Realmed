const assert=require('node:assert/strict'),path=require('node:path'),express=require('../../backend/node_modules/express'),{chromium}=require(process.env.REALMED_PLAYWRIGHT_ROOT||'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {createIntegrationDocsRouter}=require('../../backend/routes/integrationDocs')
;(async()=>{
 const user={id:7,username:'api-docs-fixture',password_hash:'fixture-only-hash',status:'active',account_type:'API',auth_provider:'LOCAL',role:'user'}
 const db=()=>{let filters={};return{where(v){Object.assign(filters,v);return this},async first(){return Object.entries(filters).every(([k,v])=>user[k]===v)?user:null}}}
 const app=express();app.get('/docs',(req,res,next)=>req.path==='/docs'?res.redirect(308,'/docs/'):next());app.use('/docs',createIntegrationDocsRouter({db,secure:false,hasher:{compare:async(p,h)=>p==='fixture'&&h===user.password_hash}}))
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const origin='http://127.0.0.1:'+server.address().port
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try{for(const width of [1366,390]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused to execute/.test(m.text()))errors.push(m.text())})
  await page.goto(origin+'/docs');assert.equal(new URL(page.url()).pathname,'/docs/login')
  await page.getByLabel('Usuário',{exact:true}).fill('api-docs-fixture');await page.getByLabel('Senha',{exact:true}).fill('fixture');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.waitForURL(origin+'/docs/')
  assert.equal(await page.locator('article.card').count(),2);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.screenshot({path:path.resolve(__dirname,`../../.deployment/docs-center-${width}.png`),fullPage:true})
  const download=page.waitForEvent('download');await page.getByRole('link',{name:'Baixar coleção Postman'}).click();assert.equal((await download).suggestedFilename(),'realmed-whatsapp.postman_collection.json')
  await page.getByRole('link',{name:'Abrir documentação',exact:true}).click();await page.getByRole('heading',{name:'Guia das APIs para atendimento WhatsApp',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.getByRole('link',{name:'Todas as documentações',exact:true}).click();await page.getByRole('heading',{name:'Documentações técnicas',exact:true}).waitFor();await page.getByRole('link',{name:'Abrir fluxos',exact:true}).click();await page.getByRole('heading',{name:'Fluxos WhatsApp Realmed',exact:true}).waitFor()
  await page.getByRole('button',{name:'Sair',exact:true}).click();await page.waitForURL(origin+'/docs/login');assert.equal((await context.request.get(origin+'/docs/integracao-whatsapp.html',{maxRedirects:0})).status(),303)
  assert.deepEqual(errors,[]);await context.close()
 }console.log('PASS docs center: login, responsive catalog, API sidebar, separate flow page, download, logout and CSP at desktop/mobile.')}
 finally{await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1})
