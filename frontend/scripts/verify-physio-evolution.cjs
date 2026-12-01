const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.REALMED_PLAYWRIGHT_ROOT||'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {prepare}=require('./verify-screen-pattern.cjs'),{generateText,signedText}=require('../../backend/services/physioEvolutionText');
const origin=process.env.REALMED_UI_TEST_URL||'http://127.0.0.1:5198';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.REALMED_BROWSER_EXECUTABLE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
 const output=path.resolve(__dirname,'../../.deployment/physio-evolution-qa');fs.mkdirSync(output,{recursive:true});
 try{
  const page=await browser.newPage({viewport:{width:1024,height:600},hasTouch:true}),errors=[],calls=[];
  page.on('pageerror',e=>errors.push(e.message));await prepare(page,{id:70,role:'user',name:'Fisio Teste',authProvider:'LOCAL',physiotherapistId:7,permissionsEnabled:true,permissions:[]});
  const date='2026-11-12',progress={current:10,total:10,final:true},professional={name:'Fisio Teste',crefito:'TEST-123',state:'PR'};
  const appointment={id:'appointment-a',patient_id:'patient-a',patient_name:'Paciente fictício para teste',schedule_id:'schedule-a',schedule_name:'Agenda Teste',startDate:date+'T13:01:00-03:00',status:'in_attendance',expenses:[],session_progress:progress};
  const session={id:'session-a',schedule_id:'schedule-a',schedule_name:'Agenda Teste',number:1,start_time:'13:00',end_time:'13:45',start_minute:780,end_minute:825,date,items:[appointment]};
  const access={server_time:date+'T18:15:00Z',evolution_access_policy:'DAY'};
  let multi=false,bodyMode=false;
  const notes=new Map();
  const bodyNotes=new Map(),marks=[
   {key:'a'.repeat(64),number:1,kind:'ATTENTION',x:.42,y:.24,label:'Ponto 1 · Atenção'},
   {key:'b'.repeat(64),number:2,kind:'PAIN',x:.68,y:.55,label:'Ponto 2 · Dor'},
  ];
  await page.route('**/api/physio/**',async route=>{
   const req=route.request(),url=new URL(req.url());calls.push(req.method()+' '+url.pathname);let json;
   if(url.pathname.endsWith('/me'))json={professionalName:'Fisio Teste',needsSession:false,schedules:[{schedule_id:'schedule-a'}]};
   else if(url.pathname.endsWith('/clinical/preview')){
    assert.equal(req.method(),'POST');const body=req.postDataJSON(),counter=multi?null:progress;
    assert.equal(body.expectedProgress,JSON.stringify(counter));const text=generateText(body.answers,{date,progress:counter});
    if(multi)assert.ok([11,22].includes(body.processId));
    const point=bodyMode?marks.find(mark=>mark.key===body.bodyPointKey):null;
    json={text,signedText:signedText(text,{professional_name:professional.name,council_number:professional.crefito,state:professional.state},date,point?.label),progress:counter};
   }
   else if(url.pathname.endsWith('/clinical/finish')){
    assert.equal(req.method(),'POST');const body=req.postDataJSON();
    if(bodyMode){
     const notesForTreatment=bodyNotes.get(body.processId)||new Map();
     assert.ok(!notesForTreatment.has(body.bodyPointKey));
     const recordId='body-note-'+body.processId+'-'+notesForTreatment.size;
     notesForTreatment.set(body.bodyPointKey,{state:'FINISHED',recordId,snapshot:{text:body.text}});
     bodyNotes.set(body.processId,notesForTreatment);appointment.status='finished';
     json={finished:true,recordId,appointmentStatus:'finished',processId:body.processId};
    }else if(multi){
     assert.ok([11,22].includes(body.processId));assert.equal(body.expectedProgress,'null');
     assert.ok(!notes.has(body.processId));assert.match(body.text,new RegExp('Nota do tratamento '+body.processId));
     const recordId='record-'+body.processId;
     notes.set(body.processId,{state:'FINISHED',recordId,snapshot:{text:body.text}});appointment.status='finished';
     json={finished:true,recordId,appointmentStatus:'finished',processId:body.processId};
    }else{
     assert.match(body.text,/Observação complementar editada/);assert.equal(body.expectedProgress,JSON.stringify(progress));
     json={finished:true,recordId:'record-a',appointmentStatus:'finished',progress};
    }
   }
   else if(url.pathname.endsWith('/clinical')){
    if(bodyMode){
     const id=Number(url.searchParams.get('processId'))||null,key=url.searchParams.get('bodyPointKey')||'';
     const pointsForTreatment=bodyNotes.get(id)||new Map();
     const writeEnabled=Boolean(id&&!pointsForTreatment.has(key)&&!pointsForTreatment.has('')&&(key||!pointsForTreatment.size));
     json={processId:id,progress:null,professional,writeEnabled,previewEnabled:writeEnabled,appointmentStatus:appointment.status,
      evolution:pointsForTreatment.get(key),treatments:[{id:11,guide_number:1},{id:22,guide_number:1}],
      bodyFocus:id?{key,label:marks.find(mark=>mark.key===key)?.label||null,canChooseGeneral:!pointsForTreatment.size||pointsForTreatment.has(''),
       requiresPoint:!key&&pointsForTreatment.size>0&&!pointsForTreatment.has(''),
       points:marks.map(mark=>({...mark,covered:pointsForTreatment.has('')||pointsForTreatment.has(mark.key)})),
       completed:[...pointsForTreatment.keys()].map(key=>({key,label:marks.find(mark=>mark.key===key)?.label||'Evolução geral'})),
      }:null};
    }else if(multi){
     const id=Number(url.searchParams.get('processId'))||null;
     json={processId:id,progress:null,professional,writeEnabled:Boolean(id&&!notes.has(id)),previewEnabled:Boolean(id&&!notes.has(id)),
      appointmentStatus:appointment.status,evolution:notes.get(id),
      treatments:[{id:11,guide_number:1,medical_diagnosis:'Tratamento de teste A',evolution_state:notes.get(11)?.state},
       {id:22,guide_number:1,medical_diagnosis:'Tratamento de teste B',evolution_state:notes.get(22)?.state}]};
    }else json={progress,professional,writeEnabled:appointment.status==='in_attendance',appointmentStatus:appointment.status,evolution:null};
   }
   else if(url.pathname.endsWith('/evaluation')){const id=url.searchParams.get('processId');json=id?{process:{id,continuation_of_id:id==='2'?1:null},evaluation:{status:'COMPLETED',evaluation_date:date,chief_complaint:'Avaliação fictícia '+id,individual_monitoring:1,responsible_name:'Avaliador teste',responsible_crefito:'TEST-A',regions:[{region:'Joelho',laterality:'RIGHT'}],treatment_days:[]}}:{options:[{id:1,guide_number:1,evaluation_status:'COMPLETED',evaluation_date:date},{id:2,guide_number:2,continuation_of_id:1,evaluation_status:'COMPLETED',evaluation_date:date}]};}
   else if(url.pathname.endsWith('/agenda'))json={date,...access,items:[appointment],sessions:[session]};
   else{assert.ok(url.pathname.endsWith('/appointment-a'));json={date,...access,appointment,session,history:[],capabilities:{start:false,saveEvolution:false,finish:true}};}
   if(!url.pathname.endsWith('/preview')&&!url.pathname.endsWith('/finish'))assert.equal(req.method(),'GET');return route.fulfill({json});
  });
  await page.goto(origin+'/modo-fisio?date='+date);await page.locator('.physio-session-toggle').click();await page.getByText('Sessão 10/10',{exact:false}).first().waitFor();
  await page.getByText('Dia liberado',{exact:true}).waitFor();
  const patientCard=page.getByRole('link',{name:'Abrir atendimento de '+appointment.patient_name,exact:true});
  await patientCard.getByText(/Preparar evolução/).waitFor();
  await patientCard.click();await page.getByRole('heading',{name:appointment.patient_name}).waitFor();
  await page.getByRole('button',{name:'Ver Avaliação',exact:true}).click();await page.getByRole('dialog').getByLabel('Tratamento',{exact:true}).selectOption('2');await page.getByText('Avaliação fictícia 2',{exact:true}).waitFor();await page.getByText(/Avaliação inicial preservada/).waitFor();assert.equal(await page.getByRole('dialog').locator('textarea').count(),0);await page.getByRole('dialog').getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('button',{name:'Preparar evolução',exact:true}).click();await page.getByText('Última sessão prevista · 10/10',{exact:true}).waitFor();
  for(const viewport of [{width:1024,height:600},{width:390,height:844}]){await page.setViewportSize(viewport);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));await page.screenshot({path:path.join(output,'touch-questions-'+viewport.width+'.png'),fullPage:true})}await page.setViewportSize({width:1024,height:600});
  async function answerStage(choices,nextHeading){const questions=page.locator('.evolution-question');assert.equal(await questions.count(),3);for(let i=0;i<3;i++)await questions.nth(i).locator('.answer-options button').nth(choices[i]).click();await page.getByRole('heading',{name:nextHeading,exact:true}).waitFor()}
  await answerStage([0,0,3],'O que foi realizado e como o paciente respondeu?');
  await answerStage([0,1,2],'Segurança, orientações e próximos passos');
  await answerStage([0,0,0],'Reavaliação ao final das sessões previstas');
  const finalQuestions=page.locator('.evolution-question');for(const [index,choice] of [1,1,0].entries())await finalQuestions.nth(index).locator('.answer-options button').nth(choice).click();
  await page.getByRole('heading',{name:'Confira e edite a evolução',exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.clinical-text textarea')?.value.includes('REAVALIAÇÃO AO FINAL'));
  let text=await page.getByLabel('Texto da evolução',{exact:true}).inputValue();assert.ok(text.includes('Sessão 10/10'));assert.ok(text.includes('Objetivos terapêuticos parcialmente alcançados'));
  await page.getByRole('button',{name:'Voltar às perguntas',exact:true}).click();await page.getByRole('heading',{name:'Reavaliação ao final das sessões previstas',exact:true}).waitFor();await page.locator('.evolution-question').first().locator('.answer-options button').first().click();await page.getByRole('heading',{name:'Confira e edite a evolução',exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.clinical-text textarea')?.value.includes('melhora global'));
  const editor=page.getByLabel('Texto da evolução',{exact:true});text=await editor.inputValue();await editor.fill(text+'\nObservação complementar editada pelo fisioterapeuta.');
  await page.getByRole('button',{name:'Conferir prévia',exact:true}).click();await page.getByRole('dialog').getByText(/Fisioterapeuta responsável: Fisio Teste/).waitFor();await page.getByRole('dialog').getByText(/Observação complementar editada/).waitFor();await page.getByRole('button',{name:'Continuar revisando',exact:true}).click();
  await page.getByRole('tab',{name:'Resumo',exact:true}).click();await page.getByRole('tab',{name:'Anamnese / evolução',exact:true}).click();assert.match(await editor.inputValue(),/Observação complementar editada/);
  for(const viewport of [{width:1024,height:600},{width:800,height:360},{width:390,height:844}]){await page.setViewportSize(viewport);await page.evaluate(()=>document.fonts.ready);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));await page.screenshot({path:path.join(output,'questionnaire-'+viewport.width+'.png'),fullPage:true});}
  assert.equal(await page.getByRole('button',{name:'Salvar rascunho no Stenci',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Finalizar atendimento',exact:true}).isEnabled(),true);
  const storage=await page.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));assert.ok(!storage.includes('Observação complementar editada'));assert.ok(!storage.includes('Objetivos terapêuticos parcialmente'));
  await page.getByRole('button',{name:'Ver Avaliação',exact:true}).click();await page.getByRole('dialog').getByLabel('Tratamento',{exact:true}).selectOption('1');await page.getByText('Avaliação fictícia 1',{exact:true}).waitFor();await page.screenshot({path:path.join(output,'evaluation-mobile.png')});await page.getByRole('dialog').getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('button',{name:'Finalizar atendimento',exact:true}).click();await page.getByRole('dialog',{name:'Finalizar evolução no Stenci?'}).waitFor();await page.getByRole('button',{name:'Confirmar e finalizar',exact:true}).click();await page.getByText('Evolução finalizada no Stenci',{exact:true}).waitFor();await page.getByText(/Fisioterapeuta responsável: Fisio Teste/).waitFor();
  await page.getByRole('button',{name:'Consultar evolução',exact:true}).waitFor();
  await page.evaluate(()=>history.back());await page.waitForURL('**/modo-fisio?date='+date);assert.equal(await page.getByRole('dialog',{name:'Sair sem enviar a evolução?'}).count(),0);
  appointment.status='finished';
  await page.goto(origin+'/modo-fisio/atendimentos/appointment-a?date='+date);
  await page.getByRole('button',{name:'Consultar evolução',exact:true}).click();
  await page.getByText('Confira se há uma evolução registrada no prontuário do Stenci.').waitFor();
  assert.equal(await page.getByRole('button',{name:'Finalizar atendimento',exact:true}).count(),0);
  assert.deepEqual(errors,[]);assert.equal(calls.filter(call=>call.endsWith('POST /api/physio/agenda/appointment-a/clinical/finish')).length,1);
  multi=true;appointment.status='in_attendance';
  await page.goto(origin+'/modo-fisio/atendimentos/appointment-a?date='+date);
  await page.getByRole('button',{name:'Preparar evolução',exact:true}).click();
  await page.getByText('Selecione o tratamento que deseja evoluir.').waitFor();
  const treatment=page.getByLabel('Tratamento da evolução',{exact:true});
  await treatment.selectOption('11');
  await page.getByRole('heading',{name:'Como o paciente se apresenta hoje?',exact:true}).waitFor();
  await answerStage([0,0,3],'O que foi realizado e como o paciente respondeu?');
  await treatment.selectOption('22');
  await page.getByRole('heading',{name:'Como o paciente se apresenta hoje?',exact:true}).waitFor();
  assert.equal(await page.getByRole('radio',{checked:true}).count(),0);
  await answerStage([1,1,4],'O que foi realizado e como o paciente respondeu?');
  async function completeTreatment(id,buttonName='Finalizar atendimento',extra=''){
   await answerStage([0,1,2],'Segurança, orientações e próximos passos');
   await answerStage([0,0,0],'Confira e edite a evolução');
   const text=await editor.inputValue();assert.doesNotMatch(text,/Sessão 10\/10|REAVALIAÇÃO AO FINAL/);
   await editor.fill(text+'\nNota do tratamento '+id+extra);
   await page.getByRole('button',{name:buttonName,exact:true}).click();
   await page.getByRole('button',{name:'Confirmar e finalizar',exact:true}).click();
   await page.locator('.finished-evolution').getByText('Nota do tratamento '+id,{exact:false}).waitFor();
  }
  await completeTreatment(22);
  await treatment.selectOption('11');
  await page.getByRole('heading',{name:'O que foi realizado e como o paciente respondeu?',exact:true}).waitFor();
  await completeTreatment(11);
  await treatment.selectOption('22');
  await page.locator('.finished-evolution').getByText('Nota do tratamento 22',{exact:false}).waitFor();
  assert.doesNotMatch(await page.locator('.finished-evolution').innerText(),/Nota do tratamento 11/);
  assert.equal(notes.size,2);assert.deepEqual(errors,[]);
  bodyMode=true;appointment.status='in_attendance';
  await page.goto(origin+'/modo-fisio/atendimentos/appointment-a?date='+date);
  await page.getByRole('button',{name:'Preparar evolução',exact:true}).click();
  await treatment.selectOption('11');
  await page.getByRole('heading',{name:'Mapa corporal da avaliação',exact:true}).waitFor();
  const point=label=>page.locator('.body-map-selection').getByRole('button',{name:label,exact:true});
  for(const viewport of [{width:1024,height:600},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await page.screenshot({path:path.join(output,'body-map-'+viewport.width+'.png'),fullPage:true});
  }
  await point('Ponto 1 · Atenção').tap();
  await page.locator('.body-map-selection').getByRole('button',{name:'Ponto 1 · Atenção',pressed:true}).waitFor();
  await page.getByRole('button',{name:'Limpar seleção',exact:true}).click();
  await page.getByText('Evolução geral',{exact:true}).waitFor();
  await point('Ponto 1 · Atenção').tap();
  await page.locator('.body-map-selection').getByRole('button',{name:'Ponto 1 · Atenção',pressed:true}).waitFor();
  await answerStage([0,0,3],'O que foi realizado e como o paciente respondeu?');
  await completeTreatment(11,'Finalizar evolução',' ponto 1');
  assert.equal(await point('Ponto 1 · Atenção — Evoluído').isDisabled(),true);
  assert.equal(await point('Ponto 2 · Dor').isEnabled(),true);
  await point('Ponto 2 · Dor').tap();
  await page.locator('.body-map-selection').getByRole('button',{name:'Ponto 2 · Dor',pressed:true}).waitFor();
  await answerStage([0,0,3],'O que foi realizado e como o paciente respondeu?');
  await completeTreatment(11,'Finalizar evolução',' ponto 2');
  assert.equal(await point('Ponto 2 · Dor — Evoluído').isDisabled(),true);
  await page.getByRole('button',{name:'Consultar Ponto 1 · Atenção',exact:true}).click();
  await page.locator('.finished-evolution').getByText('Nota do tratamento 11 ponto 1',{exact:false}).waitFor();
  await treatment.selectOption('22');
  await page.getByText('Evolução geral',{exact:true}).waitFor();
  assert.equal(await point('Ponto 1 · Atenção').isEnabled(),true);
  await answerStage([0,0,3],'O que foi realizado e como o paciente respondeu?');
  await completeTreatment(22,'Finalizar evolução',' geral');
  assert.equal(await point('Ponto 1 · Atenção — Evoluído').isDisabled(),true);
  assert.equal(await point('Ponto 2 · Dor — Evoluído').isDisabled(),true);
  assert.deepEqual([...bodyNotes.get(11).keys()],marks.map(mark=>mark.key));
  assert.deepEqual([...bodyNotes.get(22).keys()],['']);
  assert.deepEqual(errors,[]);
  console.log('PASS mapa corporal: pontos independentes, pontos concluídos desabilitados, consulta e evolução geral.');
  console.log('PASS evolução por tratamento: seleção manual, rascunhos independentes, duas finalizações e consulta isolada.');
  console.log('PASS evolution UI: touch wizard, automatic advance, signed immutable Stenci finalization, final reassessment, back/edit/review, no browser persistence, tablet and mobile.');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
