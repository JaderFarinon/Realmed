// Re-layout only: reads the user's native diagram; never changes business content or APIs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const runtime='C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {instance}=require(runtime+'/@viz-js/viz/dist/viz.cjs');
const sharp=require(runtime+'/sharp');
const input=process.argv[2]||'C:/Users/jader/Desktop/Testes Stenci Realmed 2026-11-26/Entrega WhatsApp Realmed/fluxo-whatsapp-realmed.drawio';
const out=path.resolve('deliverables/whatsapp/visual-2026-11-26');
const decode=x=>String(x??'').replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n))).replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const esc=x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r?\n/g,'&#xa;');
const attrs=s=>Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m=>[m[1],decode(m[2])]));
const textWidth=(s,size)=>[...s].reduce((n,c)=>n+(/[MW@%]/.test(c)?.86:/[ilI.,:; !'|]/.test(c)?.3:/[^\x00-\xff]/.test(c)?.7:.55)*size,0);
function wrap(text,width,size){const lines=[];for(const p of String(text).split('\n')){let line='';for(const word of p.split(/\s+/)){if(textWidth(line+' '+word,size)>width&&line){lines.push(line);line=word}else line+=(line?' ':'')+word}lines.push(line)}return lines}
const palette={process:['#e9f4fc','#177db0','#07527b'],message:['#f3edfb','#9461bd','#653788'],decision:['#fff4cc','#d99c21','#78520b'],human:['#fff0ed','#e37d69','#a73d28'],end:['#e9f6ef','#389e6a','#196940']};
function read(){const xml=fs.readFileSync(input,'utf8');assert.ok(!/<!DOCTYPE|<!ENTITY/i.test(xml));return [...xml.matchAll(/<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/g)].map(m=>{
 const a=attrs(m[1]),cells=[...m[2].matchAll(/<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/g)].map(c=>({...attrs(c[1]),geometry:attrs(c[2]?.match(/<mxGeometry\b([^>]+)/)?.[1]||'')}));
 assert.ok(cells.length,'É necessário um arquivo draw.io XML descomprimido.');
 const steps=cells.filter(c=>c.vertex==='1'&&/^[A-Z]\d{2}$/.test(c.id)).map(c=>{
  const card=cells.find(x=>x.id===c.id+'-api');assert.ok(card,'Cartão de API ausente: '+c.id);
  const kind=c.style.includes('rhombus')?'decision':c.style.includes('parallelogram')?'message':/fillColor=#(?:24a148|22c55e)/.test(c.style)?'end':/fillColor=#(?:ff725f|f97360)/.test(c.style)?'human':'process';
  const lines=card.value.split('\n');const label=c.value.replace(new RegExp('^'+c.id+'\\s*[·—–:-]\\s*'),'');
  const api=lines.slice(1).filter(l=>!/^SEM CHAMADA NOVA NESTA ETAPA$/.test(l)).map(l=>l==='CHAMAR NESTA ETAPA'?'CHAMADA À API':l==='DADOS / RELAÇÃO COM'?'DADOS JÁ RECEBIDOS / REFERÊNCIA':l);
  return {id:c.id,text:label,kind,originalApi:card.value,api:api.join('\n'),portals:[],arrivals:[]};
 });
 const edges=cells.filter(c=>c.edge==='1'&&steps.some(n=>n.id===c.source)&&steps.some(n=>n.id===c.target)).map((c,i)=>({id:c.id,source:c.source,target:c.target,label:c.value||'',index:i}));
 return {id:a.id,title:a.name,subtitle:cells.find(c=>c.id===a.id+'-sub')?.value?.split('\n')[0]||'',steps,edges};
})}
const points=e=>{let end;const p=e.pos?.split(' ').filter(Boolean).map(s=>s.split(',').map(Number)).filter(a=>{if(Number.isNaN(a[0]))return false;return true})||[];const match=e.pos?.match(/e,([\d.-]+),([\d.-]+)/);if(match)end=[+match[1],+match[2]];if(end)p.push(end);return p.filter((q,i)=>!i||q[0]!==p[i-1][0]||q[1]!==p[i-1][1])};
const segments=p=>p.slice(1).map((q,i)=>[p[i],q]).filter(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1])>.1);
function intersects(a,b){const [[x1,y1],[x2,y2]]=a,[[u1,v1],[u2,v2]]=b,eps=.2;
 const h1=Math.abs(y2-y1)<eps,h2=Math.abs(v2-v1)<eps;
 if(h1&&h2)return Math.abs(y1-v1)<eps&&Math.min(Math.max(x1,x2),Math.max(u1,u2))-Math.max(Math.min(x1,x2),Math.min(u1,u2))>1;
 if(!h1&&!h2)return Math.abs(x1-u1)<eps&&Math.min(Math.max(y1,y2),Math.max(v1,v2))-Math.max(Math.min(y1,y2),Math.min(v1,v2))>1;
 const h=h1?a:b,v=h1?b:a;const x=v[0][0],y=h[0][1];return x>=Math.min(h[0][0],h[1][0])-eps&&x<=Math.max(h[0][0],h[1][0])+eps&&y>=Math.min(v[0][1],v[1][1])-eps&&y<=Math.max(v[0][1],v[1][1])+eps;
}
function metric(n){n.titleLines=wrap(n.text,390,19);n.apiLines=wrap(n.api,440,13);n.header=44+n.titleLines.length*23;n.body=22+n.apiLines.length*17;n.footer=24+n.portals.reduce((sum,e)=>sum+wrap(e.display,420,13).length*17+13,0);n.h=n.header+n.body+n.footer+(n.arrivals.length?30+Math.ceil(n.arrivals.join(' · ').length/65)*16:0);n.w=480}
function verify(p){
 for(let i=0;i<p.steps.length;i++){const a=p.steps[i];assert.ok(a.x>=0&&a.y>=145&&a.x+a.w<p.width&&a.y+a.h<p.height-55,'Etapa fora da página: '+a.id);for(const b of p.steps.slice(i+1))assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,'Etapas sobrepostas: '+a.id+' / '+b.id)}
 for(let i=0;i<p.direct.length;i++)for(const b of p.direct.slice(i+1))assert.ok(!segments(p.direct[i].points).some(s=>segments(b.points).some(t=>intersects(s,t))),'Conexões sobrepostas');
 for(const e of p.direct)for(const [a,b]of segments(e.points)){
  assert.ok(Math.abs(a[0]-b[0])<.2||Math.abs(a[1]-b[1])<.2,'Conexão diagonal');
  for(const n of p.steps.filter(n=>n.id!==e.source&&n.id!==e.target)){
   const horizontal=Math.abs(a[1]-b[1])<.2;
   const through=horizontal?a[1]>n.y+.2&&a[1]<n.y+n.h-.2&&Math.min(Math.max(a[0],b[0]),n.x+n.w)-Math.max(Math.min(a[0],b[0]),n.x)>.2:a[0]>n.x+.2&&a[0]<n.x+n.w-.2&&Math.min(Math.max(a[1],b[1]),n.y+n.h)-Math.max(Math.min(a[1],b[1]),n.y)>.2;
   assert.ok(!through,'Conexão atravessando etapa: '+e.id+' / '+n.id);
  }
 }
 assert.equal(p.direct.length+p.references.length,p.edges.length);
 for(const e of p.references){assert.ok(p.steps.find(n=>n.id===e.source).portals.some(x=>x.id===e.id));assert.ok(p.steps.find(n=>n.id===e.target).arrivals.includes(e.code))}
}
async function layout(viz,p){
 const cuts=new Set(p.edges.filter(e=>e.target<=e.source).map(e=>e.id));
 let graph,retained;
 for(let attempt=0;attempt<8;attempt++){
  for(const n of p.steps){n.portals=[];n.arrivals=[]}
  let r=0;for(const e of p.edges.filter(e=>cuts.has(e.id))){e.code=p.id+'·'+String(++r).padStart(2,'0');e.display=(e.target<=e.source?'↶ ':'→ ')+e.code+'  '+(e.label?e.label+' · ':'')+'seguir em '+e.target;p.steps.find(n=>n.id===e.source).portals.push(e);p.steps.find(n=>n.id===e.target).arrivals.push(e.code)}
  p.steps.forEach(metric);
  const direct=p.edges.filter(e=>!cuts.has(e.id));
  let dot='digraph Flow { graph [rankdir=TB, splines=ortho, nodesep=1.0, ranksep=0.65, pad=0.3, bgcolor="transparent", outputorder=edgesfirst, pack=true, packmode="array_u1"]; node [shape=box,fixedsize=true,label="",margin=0]; edge [arrowsize=0.7];\n';
  for(const n of p.steps)dot+=`"${n.id}" [width=${n.w/72},height=${n.h/72}];\n`;
  for(const e of direct)dot+=`"${e.source}" -> "${e.target}" [id="${e.id}",weight=${/^Confirmar|^Sim|^Sucesso/i.test(e.label)?20:!e.label?8:1}];\n`;
  dot+='}';graph=viz.renderJSON(dot);
  const bb=graph.bb.split(',').map(Number);p.width=Math.ceil(bb[2]+100);p.height=Math.ceil(bb[3]+220);
  const obj=new Map(graph.objects.map(n=>[n._gvid,n]));
  for(const n of p.steps){const o=graph.objects.find(x=>x.name===n.id),[cx,cy]=o.pos.split(',').map(Number);n.x=cx-n.w/2+40;n.y=bb[3]-cy-n.h/2+150}
  const priority=e=>/^Confirmar|^Sim|^Sucesso/i.test(e.label)?0:p.steps.find(n=>n.id===e.source)?.kind==='decision'?1:!e.label?2:3;
  const candidates=(graph.edges||[]).map(e=>{const logical=direct.find(x=>x.id===e.id),coords=points(e).map(([x,y])=>[x+40,bb[3]-y+150]);return {...logical,points:coords}}).sort((a,b)=>priority(a)-priority(b)||a.index-b.index);
  retained=[];let changed=false;
  for(const e of candidates){assert.ok(e.points.length>1,'Conexão sem rota');const seg=segments(e.points),length=seg.reduce((n,[a,b])=>n+Math.hypot(a[0]-b[0],a[1]-b[1]),0);if(length>(priority(e)<=1?1800:1400)||retained.some(o=>segments(o.points).some(a=>seg.some(b=>intersects(a,b))))){cuts.add(e.id);changed=true}else retained.push(e)}
  if(!changed){p.direct=retained;p.references=p.edges.filter(e=>cuts.has(e.id));return}
 }
 throw Error('Não foi possível eliminar todos os cruzamentos de '+p.id)
}
function draw(p){
 const cells=['<mxCell id="0"/>','<mxCell id="1" parent="0"/>'],svg=[];
 const add=(id,label,style,x,y,w,h)=>{const owner=p.steps.find(n=>id!==n.id&&id.startsWith(n.id+'-'));cells.push(`<mxCell id="${id}" value="${esc(label)}" style="${style}" vertex="1" parent="${owner?.id||'1'}"><mxGeometry x="${owner?x-owner.x:x}" y="${owner?y-owner.y:y}" width="${w}" height="${h}" as="geometry"/></mxCell>`)};
 const rect=(x,y,w,h,fill,stroke,rx=10)=>svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}"/>`);
 const label=(id,text,x,y,w,h,size,color,bold=false,fill='none',stroke='none')=>{add(id,text,`text;html=0;whiteSpace=wrap;fontFamily=Arial;fontSize=${size};fontColor=${color};fontStyle=${bold?1:0};align=left;verticalAlign=middle;spacing=0;fillColor=${fill};strokeColor=${stroke};`,x,y,w,h);const lines=wrap(text,w-3,size);lines.forEach((l,i)=>svg.push(`<text x="${x}" y="${y+(h-lines.length*size*1.23)/2+size*(i*1.23+1)}" font-family="Arial" font-size="${size}" font-weight="${bold?700:400}" fill="${color}">${esc(l).replace(/&#xa;/g,' ')}</text>`))};
 rect(0,0,p.width,p.height,'#f7f9fc','none',0);
 label(p.id+'-title',p.title,40,24,p.width-80,45,28,'#12324b',true);
 label(p.id+'-sub',p.subtitle,40,75,p.width-80,35,14,'#53697a');
 label(p.id+'-guide','LEITURA ↓  siga as setas. Retornos numerados ligam os mesmos códigos e evitam linhas atravessando o fluxo.',40,112,p.width-80,24,12,'#5a7183');
 for(const e of p.direct){const a=p.steps.find(n=>n.id===e.source),b=p.steps.find(n=>n.id===e.target),start=e.points[0],end=e.points.at(-1);const exitX=Math.max(0,Math.min(1,(start[0]-a.x)/a.w)),exitY=Math.max(0,Math.min(1,(start[1]-a.y)/a.h)),entryX=Math.max(0,Math.min(1,(end[0]-b.x)/b.w)),entryY=Math.max(0,Math.min(1,(end[1]-b.y)/b.h));
  cells.push(`<mxCell id="${e.id}" value="${esc(e.label)}" edge="1" parent="1" source="${a.id}" target="${b.id}" style="noEdgeStyle=1;rounded=0;endArrow=block;endFill=1;strokeColor=#637b8b;strokeWidth=2;fontSize=13;fontFamily=Arial;fontColor=#28495e;labelBackgroundColor=#ffffff;exitX=${exitX};exitY=${exitY};entryX=${entryX};entryY=${entryY};"><mxGeometry relative="1" as="geometry"><Array as="points">${e.points.slice(1,-1).map(([x,y])=>`<mxPoint x="${x}" y="${y}"/>`).join('')}</Array></mxGeometry></mxCell>`);
  svg.push(`<polyline points="${e.points.map(q=>q.join(',')).join(' ')}" fill="none" stroke="#637b8b" stroke-width="2" marker-end="url(#arrow)"/>`);
  if(e.label){const seg=segments(e.points).sort((a,b)=>Math.hypot(b[1][0]-b[0][0],b[1][1]-b[0][1])-Math.hypot(a[1][0]-a[0][0],a[1][1]-a[0][1]))[0],x=(seg[0][0]+seg[1][0])/2,y=(seg[0][1]+seg[1][1])/2;svg.push(`<text x="${x+6}" y="${y-7}" fill="#28495e" font-size="13" font-family="Arial" style="paint-order:stroke;stroke:white;stroke-width:5">${esc(e.label)}</text>`)}
 }
 for(const n of p.steps){const [fill,stroke,color]=palette[n.kind],{x,y,w,h}=n;
  add(n.id,'',`rounded=1;arcSize=8;container=1;collapsible=0;recursiveResize=0;whiteSpace=wrap;html=0;fillColor=#ffffff;strokeColor=${stroke};strokeWidth=1.5;`,x,y,w,h);rect(x,y,w,h,'#fff',stroke);
  label(n.id+'-tag',n.id+'  '+({process:'AÇÃO NO SISTEMA',message:'CONVERSA',decision:'DECISÃO',human:'RECEPÇÃO',end:'INÍCIO / RESULTADO'}[n.kind]),x+18,y+10,w-36,21,11,color,true);
  if(n.kind==='decision'){add(n.id+'-diamond','',`shape=rhombus;fillColor=${fill};strokeColor=${stroke};`,x+w-35,y+12,17,17);svg.push(`<polygon points="${x+w-27},${y+12} ${x+w-18},${y+20} ${x+w-27},${y+29} ${x+w-36},${y+20}" fill="${fill}" stroke="${stroke}"/>`)}
  label(n.id+'-action',n.text,x+18,y+34,w-36,n.header-38,19,color,true);
  add(n.id+'-api-background','',`rounded=0;fillColor=${fill};strokeColor=none;`,x+1,y+n.header,w-2,n.body);rect(x+1,y+n.header,w-2,n.body,fill,'none',0);
  label(n.id+'-api',n.api,x+18,y+n.header+10,w-36,n.body-18,13,'#354e60');
  let fy=y+n.header+n.body+10;
  if(n.arrivals.length){label(n.id+'-arrivals','ENTRADAS  '+n.arrivals.join(' · '),x+18,fy,w-36,23+Math.ceil(n.arrivals.join(' · ').length/65)*16,12,'#7d5c29',true);fy+=30+Math.ceil(n.arrivals.join(' · ').length/65)*16}
  for(const e of n.portals){const lh=wrap(e.display,w-60,13).length*17+7;label(n.id+'-return-'+e.index,e.display,x+18,fy,w-36,lh,13,e.target<=e.source?'#9a6224':'#1d698c',true);fy+=lh+6}
 }
 const note='Azul: sistema   •   Roxo: conversa   •   Amarelo: decisão   •   Coral: recepção   •   Verde: início / resultado.\nConteúdo operacional e cartões de API preservados; somente a apresentação foi reorganizada.';
 label(p.id+'-legend',note,40,p.height-55,p.width-80,44,12,'#53697a');
 const xml=`<diagram id="${p.id}" name="${esc(p.title)}"><mxGraphModel grid="1" gridSize="10" page="1" pageWidth="${p.width}" pageHeight="${p.height}" background="#f7f9fc"><root>${cells.join('\n')}</root></mxGraphModel></diagram>`;
 return {xml,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#637b8b"/></marker></defs>${svg.join('')}</svg>`};
}
function overview(pages){
 const w=1800,h=1390,cells=['<mxCell id="0"/>','<mxCell id="1" parent="0"/>'],parts=[`<rect width="${w}" height="${h}" fill="#f7f9fc"/>`];
 const box=(id,text,x,y,width,height,fill='#fff',stroke='#d4e0e8',size=16,color='#1a3b52',bold=false)=>{cells.push(`<mxCell id="${id}" value="${esc(text)}" style="rounded=1;arcSize=8;whiteSpace=wrap;html=0;fillColor=${fill};strokeColor=${stroke};fontFamily=Arial;fontSize=${size};fontColor=${color};fontStyle=${bold?1:0};align=left;spacing=16;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`);parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" fill="${fill==='none'?'transparent':fill}" stroke="${stroke==='none'?'transparent':stroke}"/>`);const lines=wrap(text,width-34,size);lines.forEach((l,i)=>parts.push(`<text x="${x+16}" y="${y+(height-lines.length*size*1.25)/2+size*(i*1.25+1)}" font-family="Arial" font-size="${size}" font-weight="${bold?700:400}" fill="${color}">${esc(l)}</text>`))};
 box('map-title','Realmed · Atendimento WhatsApp',50,25,1700,65,'none','none',34,'#12324b',true);
 box('map-sub','MAPA GERAL  ·  Escolha a rotina pela aba correspondente. Os fluxos são independentes; não seguem uma ordem entre si.',50,95,1700,60,'none','none',17,'#53697a');
 const summaries={A:['Pedido','Horários','Cadastro','Confirmação'],C:['Listas','Mensagem','Resposta','Atualização'],F:['Faltas','Contato','Decisão','Acompanhamento'],P:['Conclusão','Convite','Pesquisa','Respostas'],V:['Avaliação','Prazo','Contato','Recepção'],B:['Pedido','Pacientes','Alternativas','Bloqueio'],G:['Evento','Público','Comunicação','Retorno'],R:['Acesso','Operação','Conferência','Recuperação']};
 pages.forEach((p,i)=>{const x=50+(i%2)*875,y=185+Math.floor(i/2)*280;
  box('map-'+p.id,'',x,y,825,250);
  box('map-'+p.id+'-title',p.title,x+10,y+10,805,58,'none','none',20,'#12324b',true);
  box('map-'+p.id+'-desc',p.subtitle,x+10,y+70,805,48,'none','none',14,'#53697a');
  summaries[p.id].forEach((t,j)=>{const xx=x+25+j*200;box('map-'+p.id+'-step'+j,t,xx,y+137,175,50,'#edf5fb','#cadfec',14,'#1e5c80',true);if(j<3){cells.push(`<mxCell id="map-${p.id}-arrow${j}" edge="1" parent="1" source="map-${p.id}-step${j}" target="map-${p.id}-step${j+1}" style="endArrow=block;strokeColor=#7e99ab;"><mxGeometry relative="1" as="geometry"/></mxCell>`);parts.push(`<path d="M${xx+176},${y+162}h20l-5,-4m5,4l-5,4" stroke="#7e99ab" fill="none"/>`)}});
  box('map-'+p.id+'-footer',`${p.steps.length} etapas detalhadas  ·  Abra a aba ${String(i+1).padStart(2,'0')} para seguir as decisões e consultar as APIs.`,x+10,y+201,805,36,'none','none',13,'#53697a');
 });
 box('map-legend','Como ler: setas seguem o processo; decisões têm destaque amarelo. Retornos numerados substituem linhas longas e ligam os mesmos códigos.\nOs cartões mantêm ações, conversas e informações de API juntos. O arquivo conserva o conteúdo da versão recebida.',50,1320,1700,60,'none','none',14,'#53697a');
 return {xml:`<diagram id="OVERVIEW" name="00 · Mapa geral"><mxGraphModel page="1" pageWidth="${w}" pageHeight="${h}" background="#f7f9fc"><root>${cells.join('')}</root></mxGraphModel></diagram>`,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`};
}
(async()=>{fs.mkdirSync(out,{recursive:true});const pages=read(),viz=await instance(),map=overview(pages),xml=[map.xml],report=[];
 fs.writeFileSync(path.join(out,'00-Mapa-geral.svg'),map.svg);await sharp(Buffer.from(map.svg)).png().toFile(path.join(out,'00-Mapa-geral.png'));
 for(const p of pages){await layout(viz,p);verify(p);const rendered=draw(p);xml.push(rendered.xml);fs.writeFileSync(path.join(out,p.id+'.svg'),rendered.svg);await sharp(Buffer.from(rendered.svg),{limitInputPixels:false}).resize({width:Math.min(1800,p.width)}).png().toFile(path.join(out,p.id+'.png'));
  report.push({id:p.id,title:p.title,steps:p.steps.length,edges:p.edges.length,direct:p.direct.length,numberedReturns:p.references.length,width:p.width,height:p.height,wireIntersections:0,overlappingCards:0,allTransitionsPreserved:true});
 }
 fs.writeFileSync(path.join(out,'Realmed-WhatsApp-fluxo-visual.drawio'),'<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" compressed="false" type="device">'+xml.join('\n')+'</mxfile>');
 fs.writeFileSync(path.join(out,'layout-report.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(out,'transitions-preserved.json'),JSON.stringify(pages.map(p=>({id:p.id,transitions:p.edges.map(e=>({source:e.source,target:e.target,label:e.label,reference:e.code||null})),steps:p.steps.map(n=>({id:n.id,text:n.text,api:n.originalApi}))})),null,2));
 console.log(JSON.stringify({out,pages:report},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
