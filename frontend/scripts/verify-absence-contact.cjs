const assert=require('node:assert/strict'),{chromium}=require(process.env.REALMED_PLAYWRIGHT_ROOT||'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {prepare}=require('./verify-screen-pattern.cjs')
;(async()=>{const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});try{
 const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
 await prepare(page,{id:1,name:'Recepção teste',role:'admin',permissionsEnabled:true,permissions:[]})
 const contact={sentAt:'2026-11-24T12:00:00Z',lastSentAt:'2026-11-24T12:00:00Z',respondedAt:null,choice:'PENDING',eligibleAt:'2026-11-26T12:00:00Z',canCancel:true,deliveredAt:'2026-11-24T12:01:00Z',timeline:[{event:'SENT',occurredAt:'2026-11-24T12:00:00Z'},{event:'DELIVERED',occurredAt:'2026-11-24T12:01:00Z'}],notification:{eventId:'test-event',status:'WAITING_CONFIGURATION',message:'Olá, Paciente Teste! Seu tratamento ficará interrompido por enquanto.',createdAt:'2026-11-27T12:00:00Z',acceptedAt:null,errorCode:'WEBHOOK_NOT_CONFIGURED'}}
 const row={key:'contact:1',type:'CONTACT',patientName:'Paciente Teste',detail:'Interrupção · aviso ao paciente',row:{id:'contact:1',date:'2026-11-27',startAt:contact.sentAt,scheduleName:'Agenda Teste'},contact,action:null}
 await page.route('**/api/reception-audit',route=>route.fulfill({json:{patients:0,applicationEnabled:false,configuration:{minimum:3,waitingHours:48},coverage:{today:'2026-11-27',through:'2027-02-24',futureCovered:90,futureDays:90,historyCovered:121,historicalDays:121,complete:true},alerts:[],contacts:[row]}}))
 await page.goto((process.env.REALMED_UI_TEST_URL||'http://127.0.0.1:5198')+'/recepcao/auditoria')
 await page.getByRole('button',{name:'Contatos (1)',exact:true}).click()
 await page.locator('tbody tr[aria-selected]').first().click()
 await page.getByRole('button',{name:'Conferir pendência',exact:true}).click()
 const dialog=page.getByRole('dialog').filter({hasText:'Conferir pendência'})
 await dialog.getByText('Histórico do contato (2)',{exact:true}).click()
 await dialog.getByText('Aguardando o endereço e a chave do webhook da Omnvye.',{exact:true}).waitFor()
 assert.ok((await dialog.innerText()).includes('Entregue'))
 assert.equal(await dialog.getByRole('button',{name:'Aceitar e aplicar'}).count(),0)
 for(const width of [1366,1024,768,390]){await page.setViewportSize({width,height:844});await page.waitForTimeout(150);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))}
 assert.deepEqual(errors,[]);console.log('PASS audit contact history persists without active appointments, shows timestamps and pending webhook without claiming delivery; responsive modal.')
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
