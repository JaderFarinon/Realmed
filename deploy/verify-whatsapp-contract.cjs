const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'), yaml = require(path.join(root, 'frontend/node_modules/js-yaml'))
const api = yaml.load(fs.readFileSync(path.join(root, 'backend/integration-docs/whatsapp-realmed-openapi.yaml'), 'utf8'))
let operations = 0
for (const [route, item] of Object.entries(api.paths)) for (const [method, operation] of Object.entries(item)) {
  if (!['get', 'put', 'post', 'delete', 'patch'].includes(method)) continue
  operations++
  for (const match of route.matchAll(/\{([^}]+)\}/g)) assert.ok(operation.parameters?.some(p => p.in === 'path' && p.name === match[1]), 'Parâmetro ausente: ' + route)
  assert.ok(operation.responses && Object.keys(operation.responses).length, 'Resposta ausente: ' + route)
}
function checkRefs(value) {
  if (!value || typeof value !== 'object') return
  if (value.$ref) {
    assert.ok(value.$ref.startsWith('#/'))
    let target = api
    for (const part of value.$ref.slice(2).split('/')) target = target?.[part]
    assert.ok(target, 'Referência ausente: ' + value.$ref)
  }
  for (const child of Object.values(value)) checkRefs(child)
}
checkRefs(api)
const normalize = value => value.replace(/\{[^}]+\}/g, '{}')
for (const [file,prefix,router] of [['whatsapp.js','', 'integrationRouter'],['whatsapp-evaluations.js','/evaluations','router'],['whatsapp-patients.js','/patients','router']]) {
const source = fs.readFileSync(path.join(root, 'backend/routes/'+file), 'utf8')
for (const match of source.matchAll(new RegExp(router+"\\.(get|post|put|delete)\\('([^']+)'",'g'))) {
  const route = '/api/integrations/whatsapp/v1' + prefix + match[2].replace(/:([A-Za-z]+)/g, '{$1}')
  const found = Object.entries(api.paths).find(([key]) => normalize(key) === normalize(route))
  assert.ok(found?.[1]?.[match[1]], 'Rota implementada sem documentação: ' + route)
}
}
const {pages}=require('./whatsapp-standard-model.cjs')
const catalog=require('../backend/services/apiEndpointCatalog').catalog
const availableApi=new Set(Object.entries(api.paths).flatMap(([p,v])=>Object.keys(v).filter(m=>['get','post','put','delete'].includes(m)).map(m=>m.toUpperCase()+' '+p.replace('/api/integrations/whatsapp/v1',''))))
for(const endpoint of catalog)assert.ok(availableApi.has(endpoint.key),'Endpoint de permissão sem documentação: '+endpoint.key)
for(const page of pages)for(const node of page.nodes)for(const key of node.calls)if(!key.includes('/api/'))assert.ok(availableApi.has(key),'Endpoint desconhecido no fluxo: '+key)
require('./verify-standard-flow.cjs')
console.log(JSON.stringify({paths:Object.keys(api.paths).length,operations,references:'valid',integrationRoutes:'covered',flowPages:pages.length,flowSteps:pages.reduce((n,p)=>n+p.nodes.length,0),flowDecisions:pages.reduce((n,p)=>n+p.nodes.filter(x=>x.kind==='decision').length,0)}))
