// Own application in an isolated browser with synthetic responses; no real accounts or Stenci.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {chromium}=require(process.env.REALMED_PLAYWRIGHT_ROOT||'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {prepare}=require('./verify-screen-pattern.cjs')
const {catalog}=require('../../backend/services/apiEndpointCatalog')
const origin=process.env.REALMED_UI_TEST_URL||'http://127.0.0.1:5198'
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.REALMED_BROWSER_EXECUTABLE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try{
  const page=await browser.newPage({viewport:{width:1366,height:768}}),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await prepare(page,{id:1,role:'admin',name:'Administrador de teste',permissionsEnabled:true,permissions:[]})
  const out=path.resolve(__dirname,'../../.deployment/api-users-preview');fs.mkdirSync(out,{recursive:true})
  let created,revision=1,grants=['GET /health'],saves=0
  const user={id:42,personId:42,nome:'API de teste',login:'api-teste',authProvider:'LOCAL',accountType:'API',role:'user',status:'active',professionalId:null,faceEnrolled:false,stenciLinked:false}
  await page.route('**/api/usuarios**',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname.replace('/api/usuarios','')
   if(p==='/api-endpoints')return route.fulfill({json:{items:catalog}})
   if(p==='/physiotherapist-options'||p==='/supplier-options')return route.fulfill({json:[]})
   if(p==='/42/api-permissions'){
    if(request.method()==='PUT'){
     const b=request.postDataJSON();assert.equal(b.revision,revision);grants=b.endpoints;revision++;saves++
    }
    return route.fulfill({json:{userId:42,revision,endpoints:grants,catalog}})
   }
   if(p===''){
    if(request.method()==='POST'){
     created=request.postDataJSON();assert.equal(created.accountType,'API');assert.equal(created.authProvider,'LOCAL');assert.equal(created.role,'user');assert.deepEqual(created.apiEndpoints,['GET /health'])
     return route.fulfill({status:201,json:user})
    }
    return route.fulfill({json:[user]})
   }
   throw new Error('Unexpected user request '+request.method()+' '+p)
  })
  await page.goto(origin+'/usuarios')
  await page.getByRole('button',{name:'Novo usuário',exact:true}).click()
  await page.getByLabel('Tipo de usuário',{exact:true}).selectOption('API')
  assert.equal(await page.getByLabel('Autenticação',{exact:true}).inputValue(),'LOCAL')
  assert.equal(await page.getByLabel('Autenticação',{exact:true}).isDisabled(),true)
  assert.equal(await page.getByLabel('Profissional vinculado',{exact:true}).count(),0)
  await page.getByLabel('Nome',{exact:true}).fill('API de teste')
  await page.getByLabel('Login',{exact:true}).fill('api-teste')
  await page.getByLabel('Senha',{exact:true}).fill('Disposable API password 2026!')
  await page.getByLabel('Confirmar senha',{exact:true}).fill('Disposable API password 2026!')
  await page.getByRole('checkbox',{name:/^GET .*\/health/}).check()
  await page.screenshot({path:path.join(out,'create-desktop.png')})
  await page.getByRole('button',{name:'Salvar',exact:true}).click()
  await page.getByRole('heading',{name:'Novo usuário',exact:true}).waitFor({state:'hidden'})
  assert.ok(created)
  await page.getByText('API de teste',{exact:true}).click()
  await page.getByRole('button',{name:'Gerenciar permissões',exact:true}).click()
  await page.getByRole('heading',{name:'Permissões API · API de teste',exact:true}).waitFor()
  assert.equal(await page.getByRole('checkbox',{name:/^GET .*\/health/}).isChecked(),true)
  await page.getByRole('checkbox',{name:/^GET .*\/capabilities/}).check()
  await page.getByRole('button',{name:'Salvar permissões',exact:true}).click()
  await page.getByRole('heading',{name:'Permissões API · API de teste',exact:true}).waitFor({state:'hidden'})
  assert.equal(saves,1);assert.deepEqual([...grants].sort(),['GET /capabilities','GET /health'])
  await page.getByRole('button',{name:'Gerenciar permissões',exact:true}).click()
  await page.getByRole('checkbox',{name:/^GET .*\/health/}).uncheck()
  await page.getByRole('button',{name:'Cancelar',exact:true}).click()
  assert.equal(saves,1);assert.ok(grants.includes('GET /health'))
  await page.getByRole('button',{name:'Gerenciar permissões',exact:true}).click()
  await page.getByRole('heading',{name:'Permissões API · API de teste',exact:true}).waitFor()
  await page.setViewportSize({width:390,height:844})
  for (const button of await page.getByRole('button',{name:/^Fechar notificação:/}).all()) await button.click()
  await page.screenshot({path:path.join(out,'permissions-mobile.png')})
  const overflow = await page.getByRole('dialog').evaluate(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:innerWidth,scroll:e.scrollWidth,client:e.clientWidth}))
  assert.ok(overflow.left>=0&&overflow.right<=overflow.width+1&&overflow.scroll<=overflow.client+1,JSON.stringify(overflow))
  await page.getByRole('button',{name:'Cancelar',exact:true}).click()
  await page.route('**/api/permissoes/users',route=>route.fulfill({json:{users:[{...user,username:user.login,name:user.nome,account_type:'API'}],sectors:[]}}))
  await page.route('**/api/permissoes/catalog',route=>route.fulfill({json:[]}))
  await page.setViewportSize({width:1366,height:768})
  await page.goto(origin+'/configuracoes/permissoes')
  await page.getByText('API de teste',{exact:true}).click()
  await page.getByRole('button',{name:'Editar permissões do usuário selecionado',exact:true}).click()
  await page.getByRole('heading',{name:'Permissões API · API de teste',exact:true}).waitFor()
  await page.getByRole('button',{name:'Cancelar',exact:true}).click()
  await page.setViewportSize({width:390,height:844})
  await page.goto(origin+'/docs/integracao-whatsapp.html')
  await page.getByRole('heading',{name:'Guia das APIs para atendimento WhatsApp',exact:true}).waitFor()
  assert.equal(await page.locator('.endpoint').count(),47)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
  const broken=await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"]')].filter(a=>!document.getElementById(a.getAttribute('href').slice(1))).map(a=>a.getAttribute('href')))
  assert.deepEqual(broken,[])
  await page.screenshot({path:path.join(out,'guide-mobile.png')})
  await page.setViewportSize({width:1366,height:900});await page.screenshot({path:path.join(out,'guide-desktop.png')})
  assert.deepEqual(errors,[])
  console.log('PASS API accounts UI: explicit endpoint selection, creation, revision save, cancel preserves grants, compact mobile layout; HTML guide has 47 endpoints, valid anchors and no page overflow.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
