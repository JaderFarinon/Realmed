// Stable, explicit allowlist. New routes are never automatically authorized.
const BASE = '/api/integrations/whatsapp/v1'
const endpoints = [
  {method:'POST',path:'/absence-cases/{caseToken}/contact-events',label:'Registra envio, entrega, leitura, falha ou resposta ao contato de faltas',group:'Faltas e retomada'},
  {method:'POST',path:'/patient-notifications/{eventId}/status',label:'Registra o resultado da mensagem de interrupção solicitada pela Realmed',group:'Faltas e retomada'},
  {
    "method": "GET",
    "path": "/holiday-notifications",
    "label": "Lista pacientes em tratamento durante fechamentos, no dia do aviso e por unidade",
    "group": "Feriados e campanhas"
  },
  {
    "method": "POST",
    "path": "/appointments/{appointmentId}/replacements",
    "label": "Repõe uma falta, cancelamento ou remarcação no final da mesma série",
    "group": "Agenda"
  },
  {
    "method": "GET",
    "path": "/health",
    "label": "Verifica credencial, versão, unidade, relógio e fuso",
    "group": "Consultas e operação"
  },
  {
    "method": "GET",
    "path": "/capabilities",
    "label": "Informa capacidades habilitadas e lacunas conhecidas",
    "group": "Consultas e operação"
  },
  {
    "method": "GET",
    "path": "/appointments/scheduled",
    "label": "Lista agendamentos que aguardam confirmação",
    "group": "Agenda"
  },
  {
    "method": "GET",
    "path": "/appointments/confirmed",
    "label": "Lista confirmados elegíveis ao lembrete",
    "group": "Agenda"
  },
  {
    "method": "POST",
    "path": "/appointments/{appointmentId}/status",
    "label": "Confirma ou cancela um agendamento observado",
    "group": "Agenda"
  },
  {
    "method": "POST",
    "path": "/appointments/{appointmentId}/reschedule",
    "label": "Remarca na mesma agenda ou move para outra preservando o original no histórico",
    "group": "Agenda"
  },
  {
    "method": "GET",
    "path": "/operations/{operationKey}",
    "label": "Consulta uma escrita sem repeti-la após timeout",
    "group": "Consultas e operação"
  },
  {
    "method": "POST",
    "path": "/absence-batches",
    "label": "Cria ou recupera o lote diário de pacientes com faltas consecutivas",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/absence-batches/{batchId}",
    "label": "Consulta totais e cobertura do lote",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/absence-batches/{batchId}/items",
    "label": "Lista casos tokenizados para contato",
    "group": "Faltas e retomada"
  },
  {
    "method": "POST",
    "path": "/absence-cases/{caseToken}/response",
    "label": "Registra a resposta estruturada do paciente",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/absence-cases/{caseToken}/resumption",
    "label": "Retorna faltas, futuros e padrão habitual do paciente",
    "group": "Faltas e retomada"
  },
  {
    "method": "POST",
    "path": "/absence-cases/{caseToken}/availability",
    "label": "Consulta horários exatos e alternativas reais",
    "group": "Faltas e retomada"
  },
  {
    "method": "POST",
    "path": "/absence-cases/{caseToken}/book",
    "label": "Cria exatamente as reposições confirmadas",
    "group": "Faltas e retomada"
  },
  {
    "method": "POST",
    "path": "/completion-batches",
    "label": "Cria ou recupera lote de ciclos explicitamente concluídos",
    "group": "Pesquisa"
  },
  {
    "method": "GET",
    "path": "/completion-batches/{batchId}",
    "label": "Consulta totais do lote de pesquisa",
    "group": "Pesquisa"
  },
  {
    "method": "GET",
    "path": "/completion-batches/{batchId}/items",
    "label": "Lista pacientes tokenizados para pesquisa",
    "group": "Pesquisa"
  },
  {
    "method": "POST",
    "path": "/completion-cases/{caseToken}/response",
    "label": "Registra a pesquisa final",
    "group": "Pesquisa"
  },
  {
    "method": "GET",
    "path": "/campaigns/{campaignId}/recipients",
    "label": "Retorna mensagem e público congelado da revisão aprovada",
    "group": "Campanhas"
  },
  {
    "method": "POST",
    "path": "/schedule-blocks",
    "label": "Cria um bloqueio técnico em período livre",
    "group": "Bloqueios"
  },
  {
    "method": "DELETE",
    "path": "/schedule-blocks/{appointmentId}",
    "label": "Remove e reconcilia um bloqueio existente",
    "group": "Bloqueios"
  },
  {
    "method": "GET",
    "path": "/schedule-block-plans",
    "label": "Lista planejamentos aguardando tratamento dos pacientes",
    "group": "Bloqueios"
  },
  {
    "method": "GET",
    "path": "/schedule-block-plans/{planId}/patients",
    "label": "Lista pacientes congelados no planejamento",
    "group": "Bloqueios"
  },
  {
    "method": "POST",
    "path": "/schedule-block-plans/{planId}/patients/{caseToken}/response",
    "label": "Registra a escolha individual do paciente",
    "group": "Bloqueios"
  },
  {
    "method": "POST",
    "path": "/schedule-block-plans/{planId}/patients/{caseToken}/options",
    "label": "Consulta opções reais para remarcação ou troca de profissional",
    "group": "Bloqueios"
  },
  {
    "method": "POST",
    "path": "/schedule-block-plans/{planId}/patients/{caseToken}/reschedule",
    "label": "Remarca ou transfere o paciente e reconcilia o Stenci",
    "group": "Bloqueios"
  },
  {
    "method": "POST",
    "path": "/schedule-block-plans/{planId}/patients/{caseToken}/resolve",
    "label": "Confere uma solução executada manualmente no Stenci",
    "group": "Bloqueios"
  },
  {
    "method": "POST",
    "path": "/schedule-block-plans/{planId}/finalize",
    "label": "Bloqueia somente depois que o período estiver sem pacientes",
    "group": "Bloqueios"
  },
  {
    "method": "GET",
    "path": "/settings",
    "label": "Consulta parâmetros salvos na Realmed",
    "group": "Consultas e operação"
  },
  {
    "method": "GET",
    "path": "/locations",
    "label": "Lista locais Stenci e endereços configurados",
    "group": "Consultas e operação"
  },
  {
    "method": "GET",
    "path": "/holidays",
    "label": "Lista feriados ativos no horizonte; não altera a agenda",
    "group": "Consultas e operação"
  },
  {
    "method": "POST",
    "path": "/absence-cases/{caseToken}/contact",
    "label": "Registra quando a Omnvye enviou o contato de faltas",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/absence-followups",
    "label": "Lista contatos de faltas que aguardam resposta; não se aplica à confirmação da agenda",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/absence-cases/{caseToken}/future-appointments",
    "label": "Reconsulta no Stenci os agendamentos futuros ativos do mesmo paciente",
    "group": "Faltas e retomada"
  },
  {
    "method": "POST",
    "path": "/absence-cases/{caseToken}/cancel-future",
    "label": "Cancela somente sessões selecionadas após desistência explícita, preservando o histórico",
    "group": "Faltas e retomada"
  },
  {
    "method": "GET",
    "path": "/conversion-candidates",
    "label": "Lista quem avaliou e não tem sessão posterior; usa exclusivamente Configurações da Realmed",
    "group": "Consultas e operação"
  },
  {
    "method": "GET",
    "path": "/evaluations/catalogs",
    "label": "opções da avaliação antes de identificar o paciente",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/availability",
    "label": "horários reais; consulta não reserva vaga nem exige CPF",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/identify",
    "label": "localizar CPF exato; sem dados existentes antes do nascimento",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/birth-date",
    "label": "validar nascimento; cinco falhas por CPF bloqueiam por 15 minutos",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/details",
    "label": "preparar dados em memória; gender obrigatório para paciente novo",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/quote",
    "label": "reconsultar vaga, profissional e preço; proposta por três minutos sem reserva",
    "group": "Avaliações"
  },
  {
    "method": "POST",
    "path": "/evaluations/book",
    "label": "criar cadastro/agendamento e reconciliar; sem repetir POST incerto",
    "group": "Avaliações"
  },
  {
    "method": "GET",
    "path": "/appointments/{appointmentId}",
    "label": "conferir situação atual no Stenci antes de enviar",
    "group": "Agenda"
  },
  {
    "method": "GET",
    "path": "/campaigns",
    "label": "Listar campanhas aprovadas disponíveis para consulta",
    "group": "Campanhas"
  }
]
endpoints.push({method:'POST',path:'/appointments/{appointmentId}/availability',label:'Consultar vagas para remarcação na mesma agenda, profissional e plano',group:'Agenda'})
endpoints.push({method:'POST',path:'/appointments/{appointmentId}/replacement-options',label:'Consultar a série completa e sugerir reposições no final pelo padrão confirmado',group:'Agenda'})
endpoints.push({method:'POST',path:'/patients/identify',label:'Iniciar identificação por CPF sem revelar dados do paciente',group:'Paciente e histórico'},{method:'POST',path:'/patients/birth-date',label:'Validar nascimento no contexto da conversa',group:'Paciente e histórico'},{method:'GET',path:'/patients/appointments',label:'Consultar o histórico após validar CPF e nascimento',group:'Paciente e histórico'})
endpoints.push({method:'POST',path:'/absence-cases/{caseToken}/replacement-options',label:'Planejar reposições das faltas por série completa e padrão habitual',group:'Faltas e retomada'})
const catalog = Object.freeze(endpoints.map(e => Object.freeze({ ...e, key: e.method + ' ' + e.path, fullPath: BASE + e.path })))
function matchEndpoint(method, pathname) {
  return catalog.find(e => e.method === method && new RegExp('^' + e.path.replace(/\{[^}]+\}/g, '[^/]+') + '/?$').test(pathname))
}
function normalizeEndpoints(input) {
  if (!Array.isArray(input) || input.some(k => typeof k !== 'string' || !catalog.some(e => e.key === k)))
    throw Object.assign(new Error('Selecione somente endpoints do catálogo da API.'), { status: 422 })
  return [...new Set(input)].sort()
}
module.exports = { BASE, catalog, matchEndpoint, normalizeEndpoints }

