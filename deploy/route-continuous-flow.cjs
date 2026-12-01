// Preserve approved positions. Replace every local reference with a real routed edge.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {draw,overview,verifyGeometry,segments,simplify,wrap,hit}=require('./render-standard-flow.cjs')
const sharp=require('C:/Users/jader/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp')
const root=path.resolve(__dirname,'..'),input=process.env.FLOW_BASE_MODEL||path.join(root,'deliverables/whatsapp/padrao-2026-11-26/modelo-completo.json'),output=process.env.FLOW_CONTINUOUS_OUTPUT||path.join(root,'deliverables/whatsapp/linhas-continuas-2026-11-27')
const {pages}=JSON.parse(fs.readFileSync(input,'utf8'))
const round=x=>Math.round(x*100)/100
class Heap{
 constructor(){this.a=[]}
 push(item){const a=this.a;let i=a.length;a.push(item);while(i){const p=(i-1)>>1;if(a[p][0]<=item[0])break;a[i]=a[p];i=p}a[i]=item}
 pop(){const a=this.a,top=a[0],last=a.pop();if(a.length){let i=0;while(i*2+1<a.length){let j=i*2+1;if(j+1<a.length&&a[j+1][0]<a[j][0])j++;if(a[j][0]>=last[0])break;a[i]=a[j];i=j}a[i]=last}return top}
}
function axis(values,min,max){return [...new Set(values.filter(x=>x>=min&&x<=max).map(round))].sort((a,b)=>a-b)}
function leftPort(n,index,total){const rel=.16+.68*(index+1)/(total+1),y=n.fy+n.fh*rel;let x=n.fx
 if(n.kind==='decision')x+=n.fw/2*Math.abs(2*rel-1)
 else if(n.kind==='message')x+=32*(1-rel)
 else if(['start','end'].includes(n.kind)){const r=n.fh/2,dy=y-(n.fy+r);x+=r-Math.sqrt(Math.max(0,r*r-dy*dy))}
 return {point:[round(x),round(y)],stub:[round(n.fx-32),round(y)],anchor:[(x-n.fx)/n.fw,rel]}
}
function router(p,returns){
 const existing=p.direct.flatMap(e=>segments(e.points)),boxes=p.nodes.flatMap(n=>[{x:n.fx-16,y:n.fy-16,w:n.fw+32,h:n.fh+32},{x:n.ax-16,y:n.ay-16,w:352,h:n.ah+32}])
 const xs=[30,p.w-30],ys=[218,p.h-145]
 for(const n of p.nodes){for(const offset of [32,56,80,104,128,152,176,200])xs.push(n.fx-offset);xs.push(n.fx+n.fw+24,n.ax+344);ys.push(n.fy-24,n.fy-46,n.fy+n.fh+24,n.fy+n.fh+46,n.ay-24,n.ay+n.ah+24)}
 for(const e of existing)for(const [x,y]of e){xs.push(x);ys.push(y)}
 for(const e of returns){xs.push(e.from.stub[0],e.to.stub[0]);ys.push(e.from.stub[1],e.to.stub[1])}
 const X=axis(xs,30,p.w-30),Y=axis(ys,218,p.h-145),nx=X.length,ny=Y.length,size=nx*ny,ix=new Map(X.map((v,i)=>[v,i])),iy=new Map(Y.map((v,i)=>[v,i])),H=new Float64Array(size),V=new Float64Array(size)
 const collision=(a,b)=>boxes.some(r=>Math.min(a[0],b[0])<r.x+r.w&&Math.max(a[0],b[0])>r.x&&Math.min(a[1],b[1])<r.y+r.h&&Math.max(a[1],b[1])>r.y)
 // Include touching point on an obstacle, but allow its outer boundary to act as a lane.
 function blocked(a,b){if(a[1]===b[1])return boxes.some(r=>a[1]>r.y+.1&&a[1]<r.y+r.h-.1&&Math.max(a[0],b[0])>r.x+.1&&Math.min(a[0],b[0])<r.x+r.w-.1);return boxes.some(r=>a[0]>r.x+.1&&a[0]<r.x+r.w-.1&&Math.max(a[1],b[1])>r.y+.1&&Math.min(a[1],b[1])<r.y+r.h-.1)}
 for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const k=y*nx+x;H[k]=x+1<nx&&!blocked([X[x],Y[y]],[X[x+1],Y[y]])?X[x+1]-X[x]:Infinity;V[k]=y+1<ny&&!blocked([X[x],Y[y]],[X[x],Y[y+1]])?Y[y+1]-Y[y]:Infinity}
 function occupy([a,b]){const horizontal=Math.abs(a[1]-b[1])<.5
  if(horizontal){const y=iy.get(round(a[1])),lo=ix.get(round(Math.min(a[0],b[0]))),hi=ix.get(round(Math.max(a[0],b[0])));if(y==null||lo==null||hi==null)return
   for(let x=lo;x<hi;x++)H[y*nx+x]+=15000+(X[x+1]-X[x])*150
   for(let x=lo+1;x<hi;x++){if(y>0)V[(y-1)*nx+x]+=700;if(y+1<ny)V[y*nx+x]+=700}
  }else{const x=ix.get(round(a[0])),lo=iy.get(round(Math.min(a[1],b[1]))),hi=iy.get(round(Math.max(a[1],b[1])));if(x==null||lo==null||hi==null)return
   for(let y=lo;y<hi;y++)V[y*nx+x]+=15000+(Y[y+1]-Y[y])*150
   for(let y=lo+1;y<hi;y++){if(x>0)H[y*nx+x-1]+=700;if(x+1<nx)H[y*nx+x]+=700}
  }
 }
 for(const seg of existing)occupy(seg)
 function find(start,end){const sx=ix.get(round(start[0])),sy=iy.get(round(start[1])),tx=ix.get(round(end[0])),ty=iy.get(round(end[1]));assert.ok([sx,sy,tx,ty].every(x=>x!=null),'Missing grid port')
  const startK=sy*nx+sx,goal=ty*nx+tx,dist=new Float64Array(size*2).fill(Infinity),parent=new Int32Array(size*2).fill(-1),heap=new Heap(),heuristic=k=>Math.abs(X[k%nx]-end[0])+Math.abs(Y[Math.floor(k/nx)]-end[1])
  for(let dir=0;dir<2;dir++){dist[startK*2+dir]=0;heap.push([heuristic(startK),startK*2+dir,0])}
  while(heap.a.length){const[,state,cost]=heap.pop();if(cost!==dist[state])continue;const k=state>>1,dir=state%2,x=k%nx,y=Math.floor(k/nx);if(k===goal){const points=[];for(let s=state;s>=0;s=parent[s]){const id=s>>1;points.push([X[id%nx],Y[Math.floor(id/nx)]])}return simplify(points.reverse())}
   for(const [next,d,c]of [[x>0?k-1:-1,0,x>0?H[k-1]:Infinity],[x+1<nx?k+1:-1,0,H[k]],[y>0?k-nx:-1,1,y>0?V[k-nx]:Infinity],[y+1<ny?k+nx:-1,1,V[k]]]){if(next<0||!Number.isFinite(c))continue;const ns=next*2+d,nc=cost+c+(dir===d?0:95);if(nc<dist[ns]){dist[ns]=nc;parent[ns]=state;heap.push([nc+heuristic(next),ns,nc])}}
  }throw Error('No continuous route '+p.id+' '+JSON.stringify([start,end]))
 }
 const original=p.direct.slice(),baseH=H.slice(),baseV=V.slice();let best=null
 const length=e=>Math.abs(e.from.stub[1]-e.to.stub[1])+Math.abs(e.from.stub[0]-e.to.stub[0])
 for(const ordering of [(a,b)=>length(b)-length(a),(a,b)=>length(a)-length(b),(a,b)=>a.from.stub[1]-b.from.stub[1]]){
  H.set(baseH);V.set(baseV);const routed=[]
  for(const item of [...returns].sort(ordering)){const e={...item},middle=find(e.from.stub,e.to.stub);e.points=simplify([e.from.point,...middle,e.to.point]);e.return=true;e.exit=e.from.anchor;e.entry=e.to.anchor;for(const seg of segments(middle))occupy(seg);routed.push(e)}
  const all=[...original,...routed];let cross=0,overlap=0,distance=0
  for(const e of routed)for(const[a,b]of segments(e.points))distance+=Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){if(!all[i].return&&!all[j].return)continue;for(const s of segments(all[i].points))for(const t of segments(all[j].points))if(hit(s,t)){if((Math.abs(s[0][0]-s[1][0])<.5)===(Math.abs(t[0][0]-t[1][0])<.5))overlap++;else cross++}}
  const score=overlap*1e9+cross*1e6+distance
  if(!best||score<best.score)best={routed,score}
 }
 p.direct=[...original,...best.routed]
 return {gridColumns:nx,gridRows:ny,routingAlternativesCompared:3}
}
;(async()=>{fs.mkdirSync(output,{recursive:true});const index=overview(true),xml=[index.xml],reports=[];fs.writeFileSync(path.join(output,'00-Indice.svg'),index.svg);await sharp(Buffer.from(index.svg)).resize({width:1600}).png().toFile(path.join(output,'00-Indice.png'))
 for(const p of pages){
  p.continuous=true
  const byId=new Map(p.nodes.map(n=>[n.id,n]))
  for(const n of p.nodes){n.inRef=false;n.outRefs=[];if(n.kind==='jump'){n.logicalKind='jump';n.kind='call';n.fw=340;n.title=[n.id,...wrap(n.text,286,16),'Fluxo '+n.go[0]+' · etapa '+n.go];n.fh=Math.max(130,n.title.length*21+36);const center=n.y+n.h/2;n.fx=n.x+560-170;n.fy=center-n.fh/2;assert.ok(n.fh<=n.h,n.id+' subflow requires more room')}}
  for(const e of p.direct){const a=byId.get(e.source),b=byId.get(e.target);e.points[0]=[a.fx+a.fw/2,a.fy+a.fh];e.points[e.points.length-1]=[b.fx+b.fw/2,b.fy];e.points=simplify(e.points)}
  const returns=p.references.map(e=>({...e})),ports=new Map(p.nodes.map(n=>[n.id,[]]))
  for(const e of returns){ports.get(e.source).push({e,side:'from'});ports.get(e.target).push({e,side:'to'})}
  for(const[id,items]of ports){const n=byId.get(id);items.sort((a,b)=>byId.get(a.side==='from'?a.e.target:a.e.source).fy-byId.get(b.side==='from'?b.e.target:b.e.source).fy);items.forEach((item,i)=>item.e[item.side]=leftPort(n,i,items.length))}
  const grid=router(p,returns);p.references=[];verifyGeometry(p)
  assert.equal(p.direct.length,p.edges.length,p.id+' missing transition')
  const rendered=draw(p);assert.equal(rendered.portalWires,0)
  xml.push(rendered.xml);fs.writeFileSync(path.join(output,p.id+'.svg'),rendered.svg);await sharp(Buffer.from(rendered.svg),{limitInputPixels:false}).resize({width:Math.min(p.w,2200)}).png().toFile(path.join(output,p.id+'.png'))
  let overlap=0,crossings=0
  for(let i=0;i<p.direct.length;i++)for(let j=i+1;j<p.direct.length;j++){const a=p.direct[i],b=p.direct[j];if(!a.return&&!b.return)continue;for(const s of segments(a.points))for(const t of segments(b.points))if(hit(s,t)){if((Math.abs(s[0][0]-s[1][0])<.5)===(Math.abs(t[0][0]-t[1][0])<.5))overlap++;else crossings++}}
  reports.push({page:p.id,transitions:p.edges.length,continuousArrows:p.direct.length,referenceCircles:0,rerouted:returns.length,overlapSegments:overlap,crossings,...grid});console.log(JSON.stringify(reports.at(-1)))
 }
 fs.writeFileSync(path.join(output,'Realmed.drawio'),'<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" compressed="false" type="device">'+xml.join('\n')+'</mxfile>')
 fs.writeFileSync(path.join(output,'modelo-completo.json'),JSON.stringify({pages},null,2));fs.writeFileSync(path.join(output,'validacao-linhas.json'),JSON.stringify(reports,null,2));console.log('Generated '+path.join(output,'Realmed.drawio'))
})().catch(e=>{console.error(e);process.exitCode=1})
