const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pages}=require('./whatsapp-standard-model.cjs')
const {catalog}=require('../backend/services/apiEndpointCatalog'),norm=x=>x.replace(/\{[^}]+\}|:[a-zA-Z]+/g,'{}'),implemented=new Set(catalog.map(x=>norm(x.key)))
implemented.add('POST /api/auth/login')
const routes=fs.readFileSync(path.resolve(__dirname,'../backend/routes/whatsapp.js'),'utf8')
for(const m of routes.matchAll(/adminRouter\.(get|post|put|delete)\('([^']+)'/g))implemented.add(norm(m[1].toUpperCase()+' /api/whatsapp'+m[2]))
for(const m of fs.readFileSync(path.resolve(__dirname,'../backend/routes/reception-audit.js'),'utf8').matchAll(/router\.(get|post|put|delete)\('([^']+)'/g))implemented.add(norm(m[1].toUpperCase()+' /api/reception-audit'+(m[2]==='/'?'':m[2])))
const all=new Map(pages.flatMap(p=>p.nodes.map(n=>[n.id,n]))),terminal=new Set(pages.flatMap(p=>p.nodes.filter(n=>n.kind==='end').map(n=>n.id)))
let count=0,decisions=0,gaps=[]
for(const p of pages){
 const ids=new Set(p.nodes.map(n=>n.id));assert.equal(ids.size,p.nodes.length,p.id+' duplicate node')
 for(const e of p.edges){assert.ok(ids.has(e.source)&&ids.has(e.target),p.id+' bad edge '+JSON.stringify(e));assert.notEqual(e.source,e.target,'Self loop without an action')}
 for(const n of p.nodes){
  const out=p.edges.filter(e=>e.source===n.id),inside=p.edges.filter(e=>e.target===n.id)
  assert.ok(n.kind==='start'||inside.length,n.id+' orphan')
  if(n.kind==='end')assert.equal(out.length,0,n.id+' terminator has outgoing flow')
  else if(n.kind==='jump'){assert.ok(n.go&&all.has(n.go),n.id+' unresolved off-page connector')}
  else assert.ok(out.length,n.id+' dangling flow')
  if(n.kind==='decision'){assert.ok(out.length>=2&&out.every(e=>e.label),n.id+' incomplete decision');assert.equal(new Set(out.map(e=>e.label)).size,out.length,n.id+' ambiguous branch');decisions++}
  if(n.go)assert.ok(all.has(n.go),n.id+' undefined subflow')
  for(const api of n.calls)assert.ok(implemented.has(norm(api)),n.id+' undocumented/invented endpoint '+api)
  if(n.gap)gaps.push({id:n.id,issue:n.note})
 }
 const seen=new Set(p.nodes.filter(n=>n.kind==='start').map(n=>n.id));for(let pass=0;pass<p.nodes.length;pass++)for(const e of p.edges)if(seen.has(e.source))seen.add(e.target)
 assert.equal(seen.size,p.nodes.length,p.id+' unreachable nodes '+p.nodes.filter(n=>!seen.has(n.id)).map(n=>n.id))
 count+=p.edges.length
}
const resolved=new Set(terminal)
for(let pass=0;pass<all.size;pass++)for(const p of pages)for(const n of p.nodes){if(p.edges.some(e=>e.source===n.id&&resolved.has(e.target))||(n.kind==='jump'&&resolved.has(n.go)))resolved.add(n.id)}
assert.equal(resolved.size,all.size,'Flow with no route to a result: '+[...all.keys()].filter(x=>!resolved.has(x)))
const result={pages:pages.length,steps:all.size,transitions:count,decisions,deadEnds:0,unreachableSteps:0,unknownEndpoints:0,gaps}
fs.mkdirSync(path.resolve(__dirname,'../deliverables/whatsapp/padrao-2026-11-26'),{recursive:true});fs.writeFileSync(path.resolve(__dirname,'../deliverables/whatsapp/padrao-2026-11-26/validacao-fluxo.json'),JSON.stringify(result,null,2))
console.log(JSON.stringify({...result,gaps:gaps.map(g=>g.id)}))
