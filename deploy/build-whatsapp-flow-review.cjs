const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pages,bindings,S}=require('./whatsapp-review-model.cjs');
const messages=require('./whatsapp-review-messages.cjs');
const {catalog}=require('../backend/services/apiEndpointCatalog');
const norm=x=>x.replace(/\{[^}]+\}/g,'{}');
const implemented=new Set(catalog.map(x=>norm(x.key)));
const routes=fs.readFileSync(path.resolve(__dirname,'../backend/routes/whatsapp.js'),'utf8');
for(const m of routes.matchAll(/adminRouter\.(get|post|put|delete)\('([^']+)'/g))implemented.add(norm(m[1].toUpperCase()+' /api/whatsapp'+m[2].replace(/:([A-Za-z]+)/g,'{$1}')));
const proposed=new Map(),counts={};
for(const p of pages){
 assert.equal(new Set(p.nodes.map(n=>n.key)).size,p.nodes.length);
 for(const n of p.nodes){
  assert.ok(!p.nodes.some(x=>x!==n&&x.row===n.row&&x.col===n.col),'Overlapping steps: '+p.id+n.key);
  const api=bindings[p.id+n.key];assert.ok(api,'Missing API card');assert.ok(Object.values(S).includes(api.status));counts[api.status]=(counts[api.status]||0)+1;
  if(n.kind==='decision')assert.ok(p.edges.filter(e=>e[0]===n.key&&e[2]).length>=2,'Decision branches: '+p.id+n.key);
  if(!['end','human','note'].includes(n.kind))assert.ok(p.edges.some(e=>e[0]===n.key),'Dead end '+p.id+n.key);
  for(const call of api.calls){
   if([S.live,S.change].includes(api.status))assert.ok(implemented.has(norm(call)),'Existing endpoint is not implemented: '+call);
   if(!implemented.has(norm(call))){const list=proposed.get(call)||[];list.push(p.id+n.key);proposed.set(call,list)}
  }
 }
 for(const [from,to]of p.edges)assert.ok(p.nodes.some(n=>n.key===from)&&p.nodes.some(n=>n.key===to),'Missing edge target');
}
const out=path.resolve(__dirname,'../deliverables/whatsapp/revisao-2026-11-26');fs.mkdirSync(out,{recursive:true});
const caption='RASCUNHO DE REGRAS · /api/integrations/whatsapp/v1 · Cartões indicam API existente, regra a ajustar, proposta ou HAR pendente. Não é uma nova versão publicada.';
fs.writeFileSync(path.join(out,'Realmed-WhatsApp-fluxo-revisado.drawio'),require('./render-whatsapp-flow.cjs').build(pages,{bindings,caption}));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const table=(headers,rows)=>'<div class="table"><table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const changes=[
 ['Atendimento geral','Endereços disponíveis; não há base completa de funcionamento/referências/convênios para todos os serviços.','Criar fonte oficial de informações públicas por unidade/modalidade, com texto aprovado.'],
 ['Busca de avaliação','Consulta atual por data única; grade e identificação já disponíveis.','Busca por intervalo e preferência de período; devolver primeiras opções ordenadas. IA interpreta a frase e pergunta quando ambígua.'],
 ['Confirmação','GET scheduled retorna D0/D+1; modalidades atuais não incluem estética.','Quatro modalidades, dados atuais e duplicação controlada por finalidade. Consulta fixa pela manhã.'],
 ['Lembrete','Serviço compartilhado assume dois dias quando days não é informado.','Endpoint de confirmados deve assumir apenas hoje; validar horário ainda futuro.'],
 ['Não poderá comparecer','Escritor atual permite patient_canceled; reschedule pode mover o próprio registro.','Pedido pontual: preservar origem como reagendada e acrescentar no final da mesma série. Atendimento avulso precisa de regra específica.'],
 ['Replicar','HAR recebido e conferido: dez posições viraram treze, mantendo a mesma série e as três origens.','Escrita local implementada e testada com Replicar, trava por ocorrência e reconciliação. Ainda aguarda publicação e homologação da nova escrita no Stenci.'],
 ['Três faltas','Lote por data; depende de telefone local e pode usar status coletado antigo.','Lista de casos pendentes, com sequência e telefone revalidados no Stenci; não perder um caso porque a consulta ocorreu no dia seguinte.'],
 ['48 horas','Relatório de acompanhamento exige waitingHours; cancelamento atual só aceita STOP_TREATMENT.','Prazo definido em 48 h após envio real, encerramento verificado no servidor, cancelamento de futuros e pendência para faturamento incompleto.'],
 ['Pesquisa','Busca finished e x/x com total≥10, sem bloquear novos atendimentos futuros.','Última sequência concluída, total positivo, sem futuros ativos em todas as agendas/unidades; uma pesquisa por encerramento.'],
 ['Feriados/recesso','Evento atual HOLIDAY tem escopo global e consulta por horizonte.','Unidades selecionadas, períodos, tipo e antecedência(s); lista somente no dia devido, com pacientes de agenda ativa de todas as agendas afetadas.'],
 ['Bloqueio por fisio','Planejamento por paciente já existe, sem impor toda a nova prioridade e sem comprovar réplica da série.','Oferecer outro fisio no mesmo dia/horário; depois de aceite efetivar. Sem vaga/aceite, manter fisio e replicar no final. Só bloquear período livre.'],
 ['Conversão','Parâmetro de dias já existe; rastreio completo de resposta/adiamento ainda não existe na Realmed.','Manter o fluxo anterior, revalidar futuros e definir onde registrar resposta/retorno. Não aplicar a regra de 48 h de faltantes.'],
];
const decisions=[
 'Contar as três faltas e cancelar futuros por série/tratamento? Proposta: sim, para uma falta na fisioterapia não cancelar outro atendimento independente do paciente.',
 'Se o paciente comparecer a uma sessão dentro das 48 h, mesmo sem responder no WhatsApp, o caso deve sair do encerramento automático? Proposta: revalidar continuidade antes de cancelar.',
 'Avaliação e demais atendimentos avulsos: ao não poder comparecer, oferecer novas datas e obter a escolha; não aplicar a lógica de cauda de uma série inexistente. Regra a confirmar.',
 'Definir limites de manhã/tarde/noite e o horário exato das rotinas na Omnvye. Não confundir a grade da avaliação com o funcionamento de todas as unidades.',
 'Fechamentos: antecedência única ou várias notificações por evento (por exemplo, 10 e 1 dia)? O desenho deixa o campo antecedência(s) explícito, sem adotar uma cadência.',
 'Após fechamento por 48 h, uma resposta tardia pede revisão e novas vagas, sem restaurar automaticamente horários já cancelados. Confirmar o procedimento da recepção.',
];
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Realmed — revisão dos fluxos WhatsApp</title><style>body{margin:0;background:#f3f6fa;color:#203047;font:15px/1.6 Arial,sans-serif}main{max-width:1240px;margin:24px auto;padding:28px;background:white;border:1px solid #dce3ed;border-radius:10px}h1{font-size:28px;color:#082a52;line-height:1.25}h2{font-size:21px;color:#082a52;margin-top:32px}h3{font-size:16px;margin:24px 0 8px}.notice{padding:16px;border-left:4px solid #d69b00;background:#fff7e2}.table{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px;margin:16px 0}th,td{padding:10px;border:1px solid #dae2ec;text-align:left;vertical-align:top}th{background:#edf3f9}code{font-size:12px;overflow-wrap:anywhere}pre{font:14px/1.6 Arial,sans-serif;white-space:pre-wrap;background:#f5f7fb;border-left:3px solid #6c8bad;padding:16px}nav{display:flex;gap:12px;flex-wrap:wrap}a{color:#1269a9}small{color:#617189}.actions{color:#44328b}details{margin:18px 0}summary{font-weight:bold;cursor:pointer}@media(max-width:700px){main{margin:0;padding:18px;border:0}h1{font-size:24px}td,th{padding:7px}}@media print{main{margin:0;border:0;max-width:none}body{background:white}nav,details{display:none}}</style><main>
<h1>Revisão do atendimento WhatsApp da Realmed</h1><p>26/11/2026 · Rascunho para revisar fluxo e contratos de API</p><div class="notice"><strong>Este material descreve a regra desejada, não uma implementação publicada.</strong> Cada etapa do draw.io tem seu cartão de API e status. Rotas propostas são nomes para discussão. O HAR de replicação foi recebido: a escrita local já foi implementada e testada, mas ainda aguarda publicação e homologação. Este material é separado da documentação fixa da API.</div>
<nav><a href="Realmed-WhatsApp-fluxo-revisado.drawio" download>Baixar draw.io</a><a href="#mudancas">Regras e brechas</a><a href="#endpoints">APIs propostas</a><a href="#decisoes">Decisões abertas</a><a href="#textos">Textos das mensagens</a></nav>
<h2>Fluxos reunidos</h2><p>Além dos fluxos descritos no pedido, a conversão foi mantida por já ter sido definida e ter seu texto solicitado. A comunicação dos bloqueios/desbloqueios foi explicitamente confirmada nesta revisão: o comando pertence à Realmed e a Omnvye conversa com os pacientes afetados. Campanhas gerais não receberam um novo fluxo nesta versão.</p>${table(['Aba','Conteúdo'],pages.map(p=>[p.title,p.subtitle]))}
<p>Legenda dos cartões: verde = implementado; amarelo = endpoint existe mas precisa de ajuste de regra; azul claro = API proposta; coral = HAR necessário; cinza = conversa sem nova chamada. Uma etapa interna ou decisão pode relacionar endpoints sem efetuar outra requisição.</p>
<h2 id="mudancas">O que muda e por quê</h2>${table(['Ponto','Situação atual','Regra revisada'],changes)}
<h2 id="endpoints">Contratos novos propostos</h2><p>Base das rotas curtas: <code>/api/integrations/whatsapp/v1</code>. Rotas com <code>/api/whatsapp</code> são administrativas. Nomes abaixo ainda não são contratos disponíveis no servidor. Endpoints atuais reutilizados aparecem nos cartões amarelos/verdes.</p>${table(['Rota proposta / pendente','Etapas que usam'],[...proposed.entries()].map(([route,steps])=>[route,steps.join(', ')]))}
<h2 id="decisoes">Decisões para fechar a revisão</h2><ol>${decisions.map(x=>'<li>'+esc(x)+'</li>').join('')}</ol>
<h2>Replicação validada e captura restante</h2><p>O HAR recebido registrou falta, cancelamento, reagendado e três replicações a partir do primeiro registro. O calendário final comprovou a mesma série com treze posições. Não é necessário reenviar essas ações. A captura ainda não demonstra transferência para outro profissional mantendo o vínculo da série; esse caminho permanece pendente e deve ser observado com paciente/agenda de teste.</p>
<h2 id="textos">Textos propostos para revisão</h2><p>São sugestões de conteúdo. Variáveis são preenchidas somente por informações verificadas. Cadastro/aprovação dos templates e transporte pertencem à Omnvye/canal; não houve envio de mensagem por este rascunho.</p>${messages.map(m=>`<section id="msg-${esc(m.id)}"><h3>${esc(m.title)}</h3><pre>${esc(m.text)}</pre>${m.actions?'<p class="actions">Opções: '+m.actions.map(esc).join(' · ')+'</p>':''}<small>${esc(m.note)}</small></section>`).join('')}
<h2>Etapas e cartões para conferência</h2>${pages.map(p=>`<details><summary>${esc(p.title)} · ${p.nodes.length} etapas</summary>${table(['Etapa','Status','Chamadas / relação','Dados e regra'],p.nodes.map(n=>{const a=bindings[p.id+n.key];return[p.id+n.key+' · '+n.text,a.status,(a.calls.length?'CHAMAR: '+a.calls.join(' | '):'Sem chamada nova')+(a.related.length?' / RELAÇÃO: '+a.related.join(' | '):''),a.note]}))}</details>`).join('')}
<small>Sem dados de pacientes reais neste material compartilhável. Fonte: regras descritas pelo usuário, fluxos anteriores da Realmed e contratos existentes no código. Nenhuma etapa de outro sistema foi importada.</small></main></html>`;
fs.writeFileSync(path.join(out,'Revisao-dos-fluxos-e-textos.html'),html);
const manifest={reviewOnly:true,date:'2026-11-26',pages:pages.length,steps:pages.reduce((n,p)=>n+p.nodes.length,0),decisions:pages.reduce((n,p)=>n+p.nodes.filter(x=>x.kind==='decision').length,0),apiCards:Object.keys(bindings).length,statusCounts:counts,proposedRoutes:[...proposed.keys()],messageTemplates:messages.length};
fs.writeFileSync(path.join(out,'revisao-manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({out,...manifest},null,2));
