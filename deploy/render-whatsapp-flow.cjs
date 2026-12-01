const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g,'&#xa;')
const palette = { process: ['#008bd2','#005f9d','#ffffff'], message: ['#9040b0','#652685','#ffffff'], decision: ['#ffe05a','#d69b00','#182743'], human: ['#ff725f','#d64b40','#ffffff'], end: ['#24a148','#187734','#ffffff'], note: ['#edf1f6','#99a8ba','#263d58'] }
const bindings = require('./whatsapp-flow-api.cjs')
function endpointLines(value) {
  let line = '', result = []
  for (const part of value.split(/(?=\/)/)) {
    if (line.length + part.length > 58) { result.push(line); line = '  ' + part }
    else line += part
  }
  result.push(line)
  return result.join('\n')
}
function build(pages, options = {}) {
  const selectedBindings = options.bindings || bindings
  return '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" compressed="false" type="device">\n' + pages.map(page => {
    const height = 580 + Math.max(...page.nodes.map(n => n.row)) * 310, width = Math.max(2400, 140 + (Math.max(...page.nodes.map(n=>n.col))+1)*820)
    const cells = ['<mxCell id="0"/>','<mxCell id="1" parent="0"/>']
    const add = (id,value,style,x,y,w,h) => cells.push(`<mxCell id="${id}" value="${escape(value)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`)
    add(page.id+'-title',page.title,'text;html=0;strokeColor=none;fillColor=none;align=left;fontSize=38;fontStyle=1;fontColor=#08254b;',65,25,width-130,65)
    add(page.id+'-sub',page.subtitle+'\n'+(options.caption || 'Base dos caminhos curtos: /api/integrations/whatsapp/v1 · Todas as chamadas do parceiro usam token de usuário API · Cartões de dados não representam chamadas extras.'),'text;html=0;strokeColor=none;fillColor=none;align=left;fontSize=19;fontColor=#344e70;',65,95,width-130,65)
    const obstacles = []
    for (const node of page.nodes) {
      const [fill,stroke,font] = palette[node.kind], isDecision = node.kind === 'decision'
      node.x = 65 + node.col * 820; node.y = 210 + node.row * 310 + 50; node.w = 280; node.h = isDecision ? 150 : 140
      const shape = isDecision ? 'shape=rhombus;' : node.kind === 'message' ? 'shape=parallelogram;size=0.08;' : node.kind === 'end' ? 'rounded=1;arcSize=45;' : 'rounded=1;arcSize=12;'
      add(page.id+node.key, `${page.id}${node.key} · ${node.text}`,shape+`whiteSpace=wrap;html=0;fontFamily=Arial;fontSize=16;fontColor=${font};fillColor=${fill};strokeColor=${stroke};strokeWidth=2;align=center;verticalAlign=middle;spacing=10;`,node.x,node.y,node.w,node.h)
      const api = selectedBindings[page.id+node.key]
      if (!api) throw new Error('API card missing: '+page.id+node.key)
      const card = { key: node.key+'-api', x:node.x+320, y:node.y-50, w:400, h:250 }
      const callHeading = api.status === 'API PROPOSTA' ? 'ENDPOINT PROPOSTO; AINDA NÃO EXISTE' : api.status === 'HAR NECESSÁRIO' ? 'ESCRITA PENDENTE DO HAR' : api.status === 'AJUSTAR REGRA' ? 'ENDPOINT EXISTENTE; AJUSTAR REGRA' : 'CHAMAR NESTA ETAPA'
      const value = `${page.id}${node.key} · API e dados\n` + (api.status ? 'STATUS: '+api.status+'\n' : '') + (api.calls.length ? callHeading+'\n'+api.calls.map(endpointLines).join('\n') : 'SEM CHAMADA NOVA NESTA ETAPA') + (api.related.length ? '\nDADOS / RELAÇÃO COM\n'+api.related.map(endpointLines).join('\n') : '') + '\n'+api.note
      const cardColors = {IMPLEMENTADO:['#edf9f0','#8dbb99'],'AJUSTAR REGRA':['#fff6dc','#d5b45a'],'API PROPOSTA':['#edf4ff','#8eabd6'],'HAR NECESSÁRIO':['#fff0ed','#dc9e91'],CONVERSA:['#f2f6fb','#a6b9cf']}
      const [cardFill,cardStroke] = cardColors[api.status] || ['#f2f6fb','#a6b9cf']
      add(page.id+node.key+'-api',value,`rounded=1;whiteSpace=wrap;html=0;fontFamily=Arial;fontSize=12;fontColor=#243c55;fillColor=${cardFill};strokeColor=${cardStroke};align=left;verticalAlign=middle;spacing=12;`,card.x,card.y,card.w,card.h)
      cells.push(`<mxCell id="${page.id+node.key}-association" edge="1" parent="1" source="${page.id+node.key}" target="${page.id+node.key}-api" style="dashed=1;endArrow=none;strokeColor=#94a3b8;exitX=1;exitY=0.35;entryX=0;entryY=0.4;"><mxGeometry relative="1" as="geometry"/></mxCell>`)
      obstacles.push(node,card)
    }
    page.edges.forEach(([from,to,label=''],i) => {
      const a=page.nodes.find(n=>n.key===from), b=page.nodes.find(n=>n.key===to)
      if (!a || !b) throw new Error(`Missing node ${page.id}: ${from} → ${to}`)
      const routed = require('./route-whatsapp-flow.cjs').route(obstacles,a,b,width,height-130), anchors = routed.anchors
      const points = '<Array as="points">'+routed.points.map(([x,y])=>`<mxPoint x="${x}" y="${y}"/>`).join('')+'</Array>'
      cells.push(`<mxCell id="${page.id}-e${i}" value="${escape(label)}" edge="1" parent="1" source="${page.id+from}" target="${page.id+to}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=25;endArrow=block;endFill=1;strokeColor=#12345e;strokeWidth=2;fontFamily=Arial;fontSize=15;fontColor=#08254b;labelBackgroundColor=#ffffff;${anchors}"><mxGeometry relative="1" as="geometry">${points}</mxGeometry></mxCell>`)
    })
    const y=height-115
    add(page.id+'-legend','AZUL · ação de sistema     ROXO · conversa do parceiro     AMARELO · decisão     CORAL · humano     VERDE · início / fim     CINZA · endpoint / dados da etapa\nCHAMAR indica requisição; DADOS / RELAÇÃO identifica origem ou ação seguinte, sem repetir a chamada. Conversas e envio WhatsApp são operados pelo parceiro.','rounded=1;whiteSpace=wrap;html=0;fillColor=#f3f6fa;strokeColor=#a7b8cb;fontSize=17;fontColor=#08254b;',65,y,width-130,75)
    return `<diagram id="${page.id}" name="${escape(page.title)}"><mxGraphModel grid="1" gridSize="10" page="1" pageWidth="${width}" pageHeight="${height}" background="#ffffff"><root>${cells.join('\n')}</root></mxGraphModel></diagram>`
  }).join('\n')+'\n</mxfile>\n'
}
module.exports = { build }
