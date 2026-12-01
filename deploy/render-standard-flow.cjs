const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const runtime='C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
const {instance}=require(runtime+'/@viz-js/viz/dist/viz.cjs'),sharp=require(runtime+'/sharp'),{pages}=require('./whatsapp-standard-model.cjs')
const output=path.resolve(process.env.FLOW_OUTPUT||path.resolve(__dirname,'../deliverables/whatsapp/padrao-2026-11-26')),UW=1120,TOP=230
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replace(/\r?\n/g,'&#xa;')
const colors={process:['#087EBD','#075D8C','#FFFFFF'],call:['#087EBD','#075D8C','#FFFFFF'],message:['#8B2BD6','#681EA5','#FFFFFF'],decision:['#FFC43D','#D69700','#10233F'],human:['#FF5A4F','#D83C33','#FFFFFF'],start:['#1BA64B','#14803A','#FFFFFF'],end:['#1BA64B','#14803A','#FFFFFF'],jump:['#087EBD','#075D8C','#FFFFFF']}
function width(s,size){return [...s].reduce((n,c)=>n+(/[MW@%]/.test(c)?.86:/[ilI.,:; !'|]/.test(c)?.3:.55)*size,0)}
function wrap(text,w,size){const out=[];for(const paragraph of String(text).split('\n')){let line='';const words=[];for(let word of paragraph.split(/\s+/)){while(width(word,size)>w){let count=1;while(count<word.length&&width(word.slice(0,count+1),size)<=w)count++;words.push(word.slice(0,count));word=word.slice(count)}words.push(word)}for(const word of words){if(line&&width(line+' '+word,size)>w){out.push(line);line=word}else line+=(line?' ':'')+word}out.push(line)}return out}
const external=new Set(pages.flatMap(p=>p.nodes.filter(n=>n.go).map(n=>n.go)))
function metric(n){
 n.inRef=Boolean(n.inRef||external.has(n.id));n.ports=(n.inRef?1:0)+n.outRefs.length
 n.fw=n.kind==='decision'?380:n.kind==='jump'?100:340
 const title=n.kind==='jump'?[n.go]:[n.id,...wrap(n.text,n.kind==='decision'?200:n.kind==='message'?248:286,16)]
 n.title=title;n.fh=Math.max(n.kind==='decision'?224:['start','end'].includes(n.kind)?100:n.kind==='jump'?100:130,title.length*21+36,n.ports*76+24)
 let label=n.calls.length?(n.calls.some(x=>x.includes('/api/whatsapp'))?'ADMINISTRATIVO REALMED':'CHAMADA À API'):'CONVERSA / CONTEXTO · SEM NOVA API'
 const body=[n.id+' · '+label,...n.calls]
 if(n.go)body.push((n.kind==='jump'?'CONTINUAR EM ':'SUBFLUXO ')+n.go+' · '+pages.find(p=>p.id===n.go[0]).title)
 if(n.gap)body.push('PENDÊNCIA DE IMPLEMENTAÇÃO / CONFERÊNCIA')
 body.push(n.note)
 if(n.calls.length&&n.id[0]!=='R')body.push('Falha técnica → R01; retomar esta etapa pelo resultado.')
 n.api=wrap(body.join('\n'),292,12);n.ah=n.api.length*16+30;n.h=Math.max(n.fh,n.ah,120)+42
}
function segments(points){return points.slice(1).map((b,i)=>[points[i],b]).filter(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1])>.5)}
function hit(a,b){const [[x1,y1],[x2,y2]]=a,[[u1,v1],[u2,v2]]=b,eps=.25,h1=Math.abs(y1-y2)<eps,h2=Math.abs(v1-v2)<eps
 if(h1&&h2)return Math.abs(y1-v1)<eps&&Math.min(Math.max(x1,x2),Math.max(u1,u2))-Math.max(Math.min(x1,x2),Math.min(u1,u2))>1
 if(!h1&&!h2)return Math.abs(x1-u1)<eps&&Math.min(Math.max(y1,y2),Math.max(v1,v2))-Math.max(Math.min(y1,y2),Math.min(v1,v2))>1
 const h=h1?a:b,v=h1?b:a;return v[0][0]>Math.min(h[0][0],h[1][0])+eps&&v[0][0]<Math.max(h[0][0],h[1][0])-eps&&h[0][1]>Math.min(v[0][1],v[1][1])+eps&&h[0][1]<Math.max(v[0][1],v[1][1])-eps
}
function simplify(a){const out=[];for(const p of a){if(out.length&&Math.hypot(p[0]-out.at(-1)[0],p[1]-out.at(-1)[1])<.25)continue;while(out.length>1){const b=out.at(-1),c=out.at(-2);if((Math.abs(c[0]-b[0])<.25&&Math.abs(b[0]-p[0])<.25)||(Math.abs(c[1]-b[1])<.25&&Math.abs(b[1]-p[1])<.25))out.pop();else break}out.push(p)}return out}
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y
function backEdges(p){const seen=new Set(),active=new Set(),back=new Set();function walk(id){if(seen.has(id))return;seen.add(id);active.add(id);for(const e of p.edges.filter(e=>e.source===id).sort((a,b)=>priority(a)-priority(b))){if(active.has(e.target))back.add(e.id);else walk(e.target)}active.delete(id)}for(const n of p.nodes.filter(n=>n.kind==='start'))walk(n.id);return back}
function priority(e){return /^Sim|^Aceita|^SUCCEEDED|^Sucesso|^Confirmado|^200/.test(e.label)?0:!e.label?1:2}
async function layout(viz,p){
 p.edges=p.edges.map((e,i)=>({...e,id:p.id+'-e'+i}));const cuts=backEdges(p)
 for(let pass=0;pass<16;pass++){
  for(const n of p.nodes){n.outRefs=p.edges.filter(e=>cuts.has(e.id)&&e.source===n.id);n.inRef=p.edges.some(e=>cuts.has(e.id)&&e.target===n.id);metric(n)}
  const direct=p.edges.filter(e=>!cuts.has(e.id));let dot='digraph Flow { graph [rankdir=TB,splines=ortho,nodesep=0.9,ranksep=0.8,pad=0.25,bgcolor="transparent",outputorder=edgesfirst,pack=true,packmode="array_u2"]; node [shape=box,fixedsize=true,label=""]; edge [tailport=s,headport=n,arrowsize=0.65];\n'
  for(const n of p.nodes)dot+=`"${n.id}" [width=${UW/72},height=${n.h/72}];\n`
  for(const e of direct)dot+=`"${e.source}" -> "${e.target}" [id="${e.id}",weight=${priority(e)===0?15:priority(e)===1?6:2}];\n`
  const graph=viz.renderJSON(dot+'}'),bb=graph.bb.split(',').map(Number);p.w=Math.ceil(bb[2]+120);p.h=Math.ceil(bb[3]+TOP+150)
  for(const n of p.nodes){const o=graph.objects.find(x=>x.name===n.id),[cx,cy]=o.pos.split(',').map(Number);n.x=cx-UW/2+60;n.y=bb[3]-cy-n.h/2+TOP;n.fx=n.x+UW/2-n.fw/2;n.fy=n.y+(n.h-n.fh)/2;n.ax=n.x+UW/2+Math.max(170,n.fw/2)+28;n.ay=n.y+(n.h-n.ah)/2}
  const byId=new Map(p.nodes.map(n=>[n.id,n]));let retained=[],changed=false
  for(const logical of direct.sort((a,b)=>priority(a)-priority(b))){
   const source=byId.get(logical.source),target=byId.get(logical.target),sx=source.fx+source.fw/2,tx=target.fx+target.fw/2,sy=source.fy+source.fh,ty=target.fy
   const lower=source.y+source.h+16,upper=target.y-16
   let chosen=null
   for(const lane of [(lower+upper)/2,lower,upper]){
    if(upper<lower)continue
    const points=simplify([[sx,sy],[sx,lane],[tx,lane],[tx,ty]]),seg=segments(points)
    const blocked=seg.some(([a,b])=>p.nodes.some(n=>n.id!==logical.source&&n.id!==logical.target&&overlap({x:Math.min(a[0],b[0])+.5,y:Math.min(a[1],b[1])+.5,w:Math.max(1,Math.abs(a[0]-b[0])-1),h:Math.max(1,Math.abs(a[1]-b[1])-1)},{x:n.x,y:n.y,w:UW,h:n.h})))
    const conflict=retained.some(r=>r.source!==logical.source&&r.target!==logical.target&&segments(r.points).some(a=>seg.some(b=>hit(a,b))))
    const distance=seg.reduce((s,[a,b])=>s+Math.hypot(a[0]-b[0],a[1]-b[1]),0)
    if(!blocked&&!conflict&&distance<5800){chosen={...logical,points};break}
   }
   if(chosen)retained.push(chosen);else {cuts.add(logical.id);changed=true}
  }
  if(changed)continue
  p.direct=retained;p.references=p.edges.filter(e=>cuts.has(e.id));return
 }
 throw Error('Unstable routing '+p.id)
}
function primitive(kind,x,y,w,h,fill,stroke){
 const attrs=`fill="${fill}" stroke="${stroke}" stroke-width="2"`
 if(kind==='decision')return `<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}" ${attrs}/>`
 if(kind==='message'){const slant=32;return `<polygon points="${x+slant},${y} ${x+w},${y} ${x+w-slant},${y+h} ${x},${y+h}" ${attrs}/>`}
 if(kind==='jump')return `<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}" ${attrs}/>`
 let out=`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${['start','end'].includes(kind)?h/2:kind==='human'?18:12}" ${attrs}/>`
 if(kind==='call')out+=`<path d="M${x+15} ${y}v${h}M${x+w-15} ${y}v${h}" stroke="${stroke}" stroke-width="2"/>`
 return out
}
function shapeStyle(kind){if(kind==='decision')return 'rhombus;';if(kind==='message')return 'shape=parallelogram;perimeter=parallelogramPerimeter;';if(kind==='jump')return 'ellipse;aspect=fixed;';if(kind==='call')return 'shape=process;';return `rounded=1;arcSize=${['start','end'].includes(kind)?50:kind==='human'?16:12};`}
function txt(svg,lines,x,y,size,color,bold=false,anchor='middle',line=1.26){for(let i=0;i<lines.length;i++)svg.push(`<text x="${x}" y="${y+i*size*line}" text-anchor="${anchor}" font-family="Arial" font-size="${size}" font-weight="${bold?700:400}" fill="${color}">${esc(lines[i])}</text>`)}
function centerAlong(points){const seg=segments(points),len=seg.reduce((s,[a,b])=>s+Math.hypot(a[0]-b[0],a[1]-b[1]),0);let remaining=len/2;for(const[a,b]of seg){const d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(remaining<=d)return [a[0]+(b[0]-a[0])*remaining/d,a[1]+(b[1]-a[1])*remaining/d];remaining-=d}return points[0]}
function draw(p){
 const cells=['<mxCell id="0"/>','<mxCell id="1" parent="0"/>'],svg=[`<rect width="${p.w}" height="${p.h}" fill="#ffffff"/>`],byId=new Map(p.nodes.map(n=>[n.id,n])),boxes=p.nodes.flatMap(n=>[{id:n.id,x:n.fx,y:n.fy,w:n.fw,h:n.fh},{id:n.id+'-api',x:n.ax,y:n.ay,w:320,h:n.ah}]),labelBoxes=[]
 function cell(id,value,style,x,y,w,h,parent='1',extra=''){cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${style}" vertex="1" parent="${parent}" ${extra}><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`)}
 function text(id,lines,x,y,w,h,size=14,color='#10233F',bold=false){cell(id,lines.join('\n'),`text;html=0;whiteSpace=wrap;align=left;verticalAlign=middle;fontFamily=Arial;fontSize=${size};fontColor=${color};fontStyle=${bold?1:0};`,x,y,w,h);txt(svg,lines,x,y+(h-lines.length*size*1.26)/2+size,size,color,bold,'start')}
 text(p.id+'-title',[p.title],60,25,p.w-120,54,30,'#0A376A',true)
 text(p.id+'-subtitle',wrap(p.subtitle,p.w-120,15),60,82,p.w-120,43,15,'#536270')
 text(p.id+'-rule',[p.continuous?'Todas as transições chegam à etapa de destino. Linhas azuis = retornos e alternativas. Cartões cinza = API/dados.':'Setas = sequência. Círculos azuis = continuação no mesmo código. Cartões cinza = API/dados; não são etapas.'],60,134,p.w-120,28,14,'#536270')
 text(p.id+'-errors',[p.id==='R'?'Retorne ao fluxo chamador com sucesso, nova escolha necessária ou pendência humana.':'Falha técnica em qualquer chamada de API → rotina 11 · R01. Depois, retomar a etapa pelo resultado conhecido.'],60,170,p.w-120,28,14,'#8A4D19')
 for(const e of p.direct){const a=byId.get(e.source),b=byId.get(e.target),mid=centerAlong(e.points);let chosen=null,lines=wrap(e.label,170,12),lw=Math.max(35,...lines.map(x=>width(x,12)))+16,lh=Math.max(22,lines.length*15+8)
  if(e.label){for(const[one,two]of segments(e.points).reverse()){for(const f of [.5,.75,.25]){const vertical=Math.abs(one[0]-two[0])<.6;for(const shift of vertical?[lw/2+9,-lw/2-9,0]:[0]){const x=one[0]+(two[0]-one[0])*f+shift,y=one[1]+(two[1]-one[1])*f,box={x:x-lw/2,y:y-lh/2,w:lw,h:lh};const hitsWire=p.direct.filter(w=>w.id!==e.id).some(w=>segments(w.points).some(([a,b])=>overlap(box,{x:Math.min(a[0],b[0]),y:Math.min(a[1],b[1]),w:Math.max(1,Math.abs(a[0]-b[0])),h:Math.max(1,Math.abs(a[1]-b[1]))})));if(box.x>0&&box.x+lw<p.w&&!boxes.some(b=>overlap(box,b))&&!labelBoxes.some(b=>overlap(box,b))&&!hitsWire){chosen={x,y,box};break}}if(chosen)break}if(chosen)break}assert.ok(chosen,e.id+' label has no clear position');labelBoxes.push(chosen.box)}
  const geometry=e.points.slice(1,-1).map(([x,y])=>`<mxPoint x="${x}" y="${y}"/>`).join(''),offset=chosen?`<mxPoint x="${chosen.x-mid[0]}" y="${chosen.y-mid[1]}" as="offset"/>`:''
  const lineColor=e.return?'#075D8C':'#10233F',exit=e.exit||[.5,1],entry=e.entry||[.5,0]
  cells.push(`<mxCell id="${e.id}" value="" edge="1" parent="1" source="${a.id}" target="${b.id}" style="noEdgeStyle=1;rounded=0;jumpStyle=arc;jumpSize=10;endArrow=block;endFill=1;strokeWidth=2;strokeColor=${lineColor};exitX=${exit[0]};exitY=${exit[1]};exitPerimeter=0;entryX=${entry[0]};entryY=${entry[1]};entryPerimeter=0;"><mxGeometry relative="1" as="geometry"><Array as="points">${geometry}</Array></mxGeometry></mxCell>`)
  if(e.return)svg.push(`<polyline points="${e.points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="white" stroke-width="6"/>`)
  svg.push(`<polyline points="${e.points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${lineColor}" stroke-width="2" marker-end="url(#${e.return?'arrowBlue':'arrow'})"/>`)
  if(chosen){cell(e.id+'-label',lines.join('\n'),'text;html=0;whiteSpace=wrap;align=center;verticalAlign=middle;fontFamily=Arial;fontSize=12;fontColor=#10233F;fillColor=#FFFFFF;',chosen.box.x,chosen.box.y,lw,lh);svg.push(`<rect x="${chosen.box.x}" y="${chosen.box.y}" width="${lw}" height="${lh}" rx="4" fill="white"/>`);txt(svg,lines,chosen.x,chosen.y-(lines.length-1)*7.5+4,12,'#10233F')}
 }
 let portalWires=0
 for(const n of p.nodes){
  const [fill,stroke,color]=colors[n.kind],group=n.id+'-group'
  cell(group,'','group;container=1;collapsible=0;recursiveResize=0;',n.x,n.y,UW,n.h)
  cell(n.id,n.title.join('\n'),shapeStyle(n.kind)+`whiteSpace=wrap;html=0;fillColor=${fill};strokeColor=${stroke};fontColor=${color};fontFamily=Arial;fontSize=16;fontStyle=1;strokeWidth=2;spacing=8;`,n.fx-n.x,n.fy-n.y,n.fw,n.fh,group,n.go?`link="data:page/id,${n.go[0]}"`:'')
  svg.push(primitive(n.kind,n.fx,n.fy,n.fw,n.fh,fill,stroke));txt(svg,n.title,n.fx+n.fw/2,n.fy+(n.fh-n.title.length*20.2)/2+17,16,color,true)
  cell(n.id+'-api',n.api.join('\n'),'rounded=1;arcSize=12;whiteSpace=wrap;html=0;fillColor=#EEF3F8;strokeColor=#A7B8CC;fontColor=#10233F;fontFamily=Arial;fontSize=12;align=left;verticalAlign=top;spacing=14;strokeWidth=1;',n.ax-n.x,n.ay-n.y,320,n.ah,group)
  svg.push(`<rect x="${n.ax}" y="${n.ay}" width="320" height="${n.ah}" rx="12" fill="#EEF3F8" stroke="#A7B8CC"/>`);txt(svg,n.api,n.ax+14,n.ay+23,12,'#10233F',false,'start',1.333)
  cells.push(`<mxCell id="${n.id}-association" edge="1" parent="1" source="${n.id}" target="${n.id}-api" style="endArrow=none;dashed=1;strokeColor=#A7B8CC;exitX=1;exitY=0.5;entryX=0;entryY=0.5;"><mxGeometry relative="1" as="geometry"/></mxCell>`)
  svg.push(`<path d="M${n.fx+n.fw} ${n.fy+n.fh/2}H${n.ax}" stroke="#A7B8CC" stroke-dasharray="5 5" fill="none"/>`)
  const ports=[...(n.inRef?[{incoming:true,code:n.id,label:'ENTRADA / RETOMADA'}]:[]),...n.outRefs.map(e=>({incoming:false,code:e.target,label:(e.label?e.label+' · ':'')+'continuar em',edge:e}))]
  for(let i=0;i<ports.length;i++){const port=ports[i],y=n.fy+n.fh*(i+1)/(ports.length+1),cx=n.x+220,r=27,id=port.incoming?n.id+'-entry':n.id+'-return-'+port.edge.id;let ax=n.fx
   if(n.kind==='decision')ax=n.fx+n.fw/2*Math.abs(y-(n.fy+n.fh/2))/(n.fh/2)
   else if(n.kind==='message')ax=n.fx+32*(1-(y-n.fy)/n.fh)
   else if(n.kind==='jump'){const dy=(y-(n.fy+n.fh/2))/(n.fh/2);ax=n.fx+n.fw/2-n.fw/2*Math.sqrt(Math.max(0,1-dy*dy))}
   cell(id,port.code,'ellipse;aspect=fixed;whiteSpace=wrap;html=0;fillColor=#087EBD;strokeColor=#075D8C;fontColor=#FFFFFF;fontFamily=Arial;fontSize=14;fontStyle=1;strokeWidth=2;',cx-r-n.x,y-r-n.y,r*2,r*2,group,`link="data:page/id,${port.code[0]}"`)
   svg.push(`<circle cx="${cx}" cy="${y}" r="${r}" fill="#087EBD" stroke="#075D8C" stroke-width="2"/>`);txt(svg,[port.code],cx,y+5,14,'white',true)
   text(id+'-caption',wrap(port.label,155,11),n.x+16,y-27,160,54,11,'#075D8C',true)
   const points=port.incoming?[[cx+r,y],[ax,y]]:[[ax,y],[cx+r,y]],src=port.incoming?id:n.id,tgt=port.incoming?n.id:id
   const nx=(ax-n.fx)/n.fw,ny=(y-n.fy)/n.fh
   cells.push(`<mxCell id="${id}-wire" edge="1" parent="1" source="${src}" target="${tgt}" style="noEdgeStyle=1;endArrow=block;endFill=1;strokeColor=#075D8C;strokeWidth=2;${port.incoming?`exitX=1;exitY=0.5;entryX=${nx};entryY=${ny};`:`exitX=${nx};exitY=${ny};entryX=1;entryY=0.5;`}"><mxGeometry relative="1" as="geometry"/></mxCell>`)
   svg.push(`<polyline points="${points.map(a=>a.join(',')).join(' ')}" fill="none" stroke="#075D8C" stroke-width="2" marker-end="url(#arrowBlue)"/>`);portalWires++
  }
 }
 const legend=[['start','Início / fim'],['process','Ação no sistema'],['decision','Decisão'],['message','Conversa'],['human','Recepção'],[p.continuous?'call':'jump',p.continuous?'Subfluxo':'Conector']];let lx=60,ly=p.h-116
 for(const [kind,title]of legend){const [fill,stroke,color]=colors[kind];cell(p.id+'-legend-'+kind,title,shapeStyle(kind)+`fillColor=${fill};strokeColor=${stroke};fontColor=${color};fontFamily=Arial;fontSize=12;whiteSpace=wrap;`,lx,ly,145,58);svg.push(primitive(kind,lx,ly,145,58,fill,stroke));txt(svg,[title],lx+72.5,ly+34,12,color,true);lx+=170}
 text(p.id+'-legend-note',[p.continuous?'Cada seta liga origem e destino. Subfluxos entre abas têm nome completo e link. Pendências ficam explícitas no cartão cinza.':'Conectores: sair de um círculo com código leva ao círculo de entrada do mesmo código. Pendência de API fica explícita no cartão cinza.'],60,p.h-43,p.w-120,26,12,'#536270')
 const xml=`<diagram id="${p.id}" name="${esc(p.title)}"><mxGraphModel grid="1" gridSize="10" page="1" pageWidth="${p.w}" pageHeight="${p.h}" background="#FFFFFF"><root>${cells.join('\n')}</root></mxGraphModel></diagram>`
 return {xml,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${p.w}" height="${p.h}" viewBox="0 0 ${p.w} ${p.h}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#10233F"/></marker><marker id="arrowBlue" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#075D8C"/></marker></defs>${svg.join('')}</svg>`,portalWires}
}
function verifyGeometry(p){
 for(const a of p.nodes){assert.ok(a.fx>=0&&a.ax+320<=p.w,a.id+' outside page');for(const b of p.nodes.filter(b=>b!==a))assert.ok(!overlap({x:a.x,y:a.y,w:UW,h:a.h},{x:b.x,y:b.y,w:UW,h:b.h}),a.id+' / '+b.id+' overlapping units')}
 for(const e of p.direct)for(const [a,b]of segments(e.points)){assert.ok(Math.abs(a[0]-b[0])<.6||Math.abs(a[1]-b[1])<.6,e.id+' diagonal');const lineBox={x:Math.min(a[0],b[0])+.5,y:Math.min(a[1],b[1])+.5,w:Math.max(1,Math.abs(a[0]-b[0])-1),h:Math.max(1,Math.abs(a[1]-b[1])-1)};for(const n of p.nodes.filter(n=>n.id!==e.source&&n.id!==e.target)){assert.ok(!overlap(lineBox,{x:n.fx,y:n.fy,w:n.fw,h:n.fh}),e.id+' crosses shape '+n.id);assert.ok(!overlap(lineBox,{x:n.ax,y:n.ay,w:320,h:n.ah}),e.id+' crosses API card '+n.id)}}
}
function overview(continuous=false){const w=2360,h=1980,cells=['<mxCell id="0"/>','<mxCell id="1" parent="0"/>'],svg=[`<rect width="${w}" height="${h}" fill="white"/>`]
 const text=(id,lines,x,y,width,height,size=20,color='#10233F')=>{cells.push(`<mxCell id="${id}" value="${esc(lines.join('\n'))}" style="text;html=0;whiteSpace=wrap;fontFamily=Arial;fontSize=${size};fontColor=${color};align=left;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`);txt(svg,lines,x,y+size,size,color,true,'start')}
 text('title',['Realmed · Fluxos WhatsApp'],70,45,2220,70,42,'#0A376A');text('subtitle',['Índice de rotinas independentes. Use a aba e os conectores para seguir cada cenário; não é uma sequência entre todos os fluxos.'],70,122,2220,75,21,'#536270')
 pages.forEach((p,i)=>{const x=70+(i%2)*1140,y=235+Math.floor(i/2)*235,[fill,stroke,color]=colors.process;cells.push(`<mxCell id="index-${p.id}" value="${esc(p.title)}" style="shape=process;whiteSpace=wrap;html=0;fillColor=${fill};strokeColor=${stroke};fontColor=${color};fontFamily=Arial;fontSize=23;fontStyle=1;spacing=20;" link="data:page/id,${p.id}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="1070" height="90" as="geometry"/></mxCell>`);svg.push(primitive('call',x,y,1070,90,fill,stroke));txt(svg,[p.title],x+535,y+53,23,color,true);text('index-'+p.id+'-note',wrap(p.subtitle,1040,17),x+10,y+108,1040,90,17,'#536270')})
 text('legendTitle',['Formas do fluxograma — mesmo padrão visual da referência fornecida'],70,1670,2220,45,25,'#0A376A');let x=70;for(const [kind,label]of [['start','Início / fim'],['process','Sistema'],['decision','Decisão'],['message','Conversa'],['human','Humano'],[continuous?'call':'jump',continuous?'Subfluxo':'Conector']]){const [fill,stroke,color]=colors[kind];cells.push(`<mxCell id="legend-${kind}" value="${esc(label)}" style="${shapeStyle(kind)}fillColor=${fill};strokeColor=${stroke};fontColor=${color};fontSize=17;whiteSpace=wrap;" vertex="1" parent="1"><mxGeometry x="${x}" y="1740" width="280" height="105" as="geometry"/></mxCell>`);svg.push(primitive(kind,x,1740,280,105,fill,stroke));txt(svg,[label],x+140,1800,17,color,true);x+=365}
 text('notes',['• Cartão cinza ao lado: endpoint, dados e regra da etapa. Não é uma ação extra.',continuous?'• Setas contínuas até o destino; linhas azuis nos retornos. Subfluxos entre abas têm nome completo e link.':'• Círculo azul com código: continuação identificada dos dois lados, sem setas terminando em texto solto.','• Lacunas de automação aparecem como pendências e têm encaminhamento humano explícito.','• API: https://realmedapi.qyvia.com.br/api/integrations/whatsapp/v1 + caminho. Caminhos /api/ usam apenas o domínio.'],70,1880,2220,90,17,'#536270')
 return {xml:`<diagram id="OVERVIEW" name="00 · Índice e legenda"><mxGraphModel page="1" pageWidth="${w}" pageHeight="${h}" background="#FFFFFF"><root>${cells.join('\n')}</root></mxGraphModel></diagram>`,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${svg.join('')}</svg>`}
}
module.exports={draw,overview,verifyGeometry,segments,hit,simplify,overlap,wrap}
if(require.main===module)(async()=>{fs.mkdirSync(output,{recursive:true});const viz=await instance(),index=overview(),xml=[index.xml],report=[];fs.writeFileSync(path.join(output,'00-Indice.svg'),index.svg);await sharp(Buffer.from(index.svg)).resize({width:1800}).png().toFile(path.join(output,'00-Indice.png'))
 for(const p of pages){await layout(viz,p);verifyGeometry(p);const rendered=draw(p);xml.push(rendered.xml);fs.writeFileSync(path.join(output,p.id+'.svg'),rendered.svg);await sharp(Buffer.from(rendered.svg),{limitInputPixels:false}).resize({width:Math.min(2000,p.w)}).png().toFile(path.join(output,p.id+'.png'));report.push({page:p.id,steps:p.nodes.length,transitions:p.edges.length,directArrows:p.direct.length,pairedReturns:p.references.length,portals:rendered.portalWires,width:p.w,height:p.h,overlappingUnits:0,wiresThroughShapesOrCards:0});console.log(p.id,JSON.stringify(report.at(-1)))}
 fs.writeFileSync(path.join(output,'Realmed.drawio'),'<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" compressed="false" type="device">'+xml.join('\n')+'</mxfile>');fs.writeFileSync(path.join(output,'geometria.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(output,'modelo-completo.json'),JSON.stringify({pages},null,2));console.log('Generated '+path.join(output,'Realmed.drawio'))
})().catch(e=>{console.error(e);process.exitCode=1})
