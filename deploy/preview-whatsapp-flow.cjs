// Local artifact rendering only; never connects to Stenci or any user browser session.
const fs = require('node:fs'), path = require('node:path')
const { chromium } = require(process.env.REALMED_PLAYWRIGHT_ROOT || 'C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const review=process.argv.includes('--review')
const pages = review?require('./whatsapp-review-model.cjs').pages:require('./whatsapp-flow-model.cjs')
const xml = review?fs.readFileSync(path.resolve(__dirname,'../deliverables/whatsapp/revisao-2026-11-26/Realmed-WhatsApp-fluxo-revisado.drawio'),'utf8'):require('./render-whatsapp-flow.cjs').build(pages)
;(async () => {
 const out = path.resolve(__dirname,review?'../.deployment/whatsapp-review-preview':'../.deployment/whatsapp-preview'); fs.mkdirSync(out,{recursive:true})
 const browser = await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try {
  const p = await browser.newPage({viewport:{width:1600,height:1100}})
  await p.setContent('<html><body style="margin:0;background:white"></body></html>')
  const reports=[]
  for(let index=0;index<pages.length;index++) {
   const report = await p.evaluate(({xml,index})=>{
    const documentXML = new DOMParser().parseFromString(xml,'text/xml'), diagram = documentXML.querySelectorAll('diagram')[index], model = diagram.querySelector('mxGraphModel')
    const width=+model.getAttribute('pageWidth'), height=+model.getAttribute('pageHeight'), ns='http://www.w3.org/2000/svg'
    const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.width='1600px';svg.style.height=`${height/width*1600}px`;svg.style.background='white'
    const element=(tag,attrs)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));return e}
    const nodes=new Map(), failures=[], ctx=document.createElement('canvas').getContext('2d')
    const cells=[...diagram.querySelectorAll('mxCell')]
    for(const cell of cells.filter(x=>x.getAttribute('vertex')==='1')){ const g=cell.querySelector('mxGeometry'), style=Object.fromEntries(cell.getAttribute('style').split(';').map(x=>x.split('='))),n={id:cell.id,cell,x:+g.getAttribute('x'),y:+g.getAttribute('y'),w:+g.getAttribute('width'),h:+g.getAttribute('height'),style};nodes.set(cell.id,n) }
    for(const c of cells.filter(x=>x.getAttribute('edge')==='1')){
      const a=nodes.get(c.getAttribute('source')),b=nodes.get(c.getAttribute('target'));if(!a||!b)continue
      const style=Object.fromEntries(c.getAttribute('style').split(';').map(x=>x.split('='))),points=[...c.querySelectorAll('mxPoint')].map(n=>[+n.getAttribute('x'),+n.getAttribute('y')])
      const start=[a.x+a.w*Number(style.exitX??0.5),a.y+a.h*Number(style.exitY??1)],end=[b.x+b.w*Number(style.entryX??0.5),b.y+b.h*Number(style.entryY??0)]
      if(!points.length&&start[0]!==end[0]&&start[1]!==end[1])points.push([start[0],(start[1]+end[1])/2],[end[0],(start[1]+end[1])/2])
      const line=[start,...points,end];svg.append(element('polyline',{points:line.map(x=>x.join(',')).join(' '),fill:'none',stroke:'#12345e','stroke-width':2}))
      svg.append(element('circle',{cx:end[0],cy:end[1],r:4,fill:'#12345e'}))
      const label=c.getAttribute('value');if(label){const segments=line.slice(1).map((q,i)=>({p:line[i],q,length:Math.abs(q[0]-line[i][0])+Math.abs(q[1]-line[i][1])})).sort((a,b)=>b.length-a.length),seg=segments[0],mid=[(seg.p[0]+seg.q[0])/2,(seg.p[1]+seg.q[1])/2],t=element('text',{x:mid[0]+8,y:mid[1]-6,'font-size':15,'font-family':'Arial',fill:'#08254b','paint-order':'stroke',stroke:'white','stroke-width':5});t.textContent=label;svg.append(t)}
    }
    for(const n of nodes.values()){
      const {x,y,w,h,style:s,cell}=n
      let shape
      if(s.shape==='rhombus')shape=element('polygon',{points:`${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}`})
      else if(s.shape==='parallelogram')shape=element('polygon',{points:`${x+20},${y} ${x+w},${y} ${x+w-20},${y+h} ${x},${y+h}`})
      else shape=element('rect',{x,y,width:w,height:h,rx:s.rounded?16:0})
      shape.setAttribute('fill',s.fillColor==='none'?'transparent':s.fillColor||'white');shape.setAttribute('stroke',s.strokeColor==='none'?'none':s.strokeColor||'#12345e');svg.append(shape)
      const size=Number(s.fontSize)||16,lineHeight=size*1.18,limit=s.shape==='rhombus'?w*0.57:w-34
      ctx.font=`${size}px Arial`;const lines=[]
      for(const paragraph of cell.getAttribute('value').split('\n')){let line='';for(const word of paragraph.split(' ')){if(ctx.measureText((line?line+' ':'')+word).width>limit&&line){lines.push(line);line=word}else line+=(line?' ':'')+word}lines.push(line)}
      if(!n.id.endsWith('-title')&&!n.id.endsWith('-sub')&&lines.length*lineHeight>h-10)failures.push({id:n.id,lines:lines.length,height:h,required:lines.length*lineHeight})
      const t=element('text',{x:s.align==='left'?x+8:x+w/2,y:y+h/2-(lines.length-1)*lineHeight/2,'text-anchor':s.align==='left'?'start':'middle','dominant-baseline':'middle','font-size':size,'font-family':'Arial','font-weight':s.fontStyle==='1'?'bold':'normal',fill:s.fontColor||'#08254b'})
      lines.forEach((line,i)=>{const span=element('tspan',{x:t.getAttribute('x'),dy:i?lineHeight:0});span.textContent=line;t.append(span)});svg.append(t)
    }
    document.body.replaceChildren(svg)
    return {title:diagram.getAttribute('name'),width,height,failures,svg:svg.outerHTML}
   },{xml,index})
   fs.writeFileSync(path.join(out,pages[index].id+'.svg'),report.svg)
   await p.locator('svg').screenshot({path:path.join(out,pages[index].id+'.png')})
   delete report.svg;reports.push(report)
  }
  console.log(JSON.stringify({out,reports},null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
