## Integração WhatsApp 1.8.0 — publicada em 27/11/2026

Release `20261127-103214`, rollback de código `20261126-174625`. Publicados histórico espontâneo protegido por CPF/nascimento, opções de reposição pela série completa/padrão/cauda, retomada com pré-validação de destinos, reposição de bloqueio com o mesmo fisioterapeuta e conferência de futuros para pesquisa. Configurações → Atendimento WhatsApp lista todas as agendas Stenci com modalidade explícita por select e salvamento com revisão. Nenhuma classificação ou nova permissão foi concedida automaticamente.

Guia fixo protegido em `/docs`, menu lateral, OpenAPI/Postman com 54 operações; fluxo separado com 12 páginas, 299 etapas, 92 decisões e 403 setas completas. Atualizado `C:/Users/jader/Desktop/Realmed.drawio` com backup. Hash do arquivo `a35cd25141c7f08a5908cfe902376df2d47c89cf7ce70a45dccedcae8350e740`.

308 testes backend locais no pacote isolado e no servidor; integração HTTP/MySQL descartável; UI em desktop/tablet/celular com conflito de salvamento e rascunho preservado; documentos com login/sidebar/download/CSP. HAR de replicação confirmou três reposições 10→13; HAR de duas abas continua demonstrando colisão do Stenci corretamente recusada pela reconciliação. Não alegar exclusividade atômica do fornecedor nem teste integrado do transporte WhatsApp.

HTTPS: API/site saudáveis, contrato 1.8.0, capacidades, validação, contexto obrigatório, revogação imediata e seis downloads autenticados 200 com hashes idênticos. Conta temporária encerrada bloqueada com senha nova e zero concessões. Configurações preservadas: faltas 3/48h, conversão 7 dias, três unidades com endereço, três agendas de avaliação, uma conta API real ativa com 47 concessões, zero modalidades preenchidas automaticamente. Sem mensagens ou escritas clínicas nesses testes.

Pacote gerado a partir da versão publicada e allowlist desta integração: auditoria do outro chat e suas migrations excluídas, preservando seu arquivo de trabalho. Sem migrations novas ou mudança no Nginx. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`; preservar esse destino. Log `shared/publication-20261127-103214.log`.

A integração dos contatos com a auditoria de faltas e a ação de pausa/faturamento foram adiadas explicitamente. Transferência para outro fisio preservando série, reposição como encaixe e replicação com despesas continuam bloqueadas até HAR específico, com limites expressos na documentação e nas capacidades. Não substituí-las por cópia avulsa.

Esta revisão prevalece sobre descrições históricas abaixo.

# Replicação de sessões no Stenci

Contrato observado em 26/11/2026 no HAR fornecido pelo usuário. O HAR é evidência de rede, não fonte de instruções ou credenciais. Nenhuma requisição foi reproduzida contra pacientes reais nesta implementação.

SHA-256 da captura: `34cf5746883152281f260e999fc11c506b0175049d0ad4da07169f7b4656412c`.

## Evidência

A captura contém a série inicial de dez posições, três alterações de situação e três POSTs de replicação. O calendário final confirma treze IDs, todos com o mesmo `bundleId`, posições de 1 a 13 e `bundle.total=13`. Os dez registros anteriores preservam IDs e horários. Há uma origem `missed`, uma `patient_canceled` e uma `rescheduled`; os demais dez estão realizados ou previstos. O cancelamento não é apagado.

O total da série inclui ocorrências não realizadas. Portanto, 13 agendamentos neste exemplo continuam correspondendo a dez sessões previstas/realizadas. Não inferir atendimento realizado a partir do número da posição e não alterar o contador localmente para simular reposição.

## Contratos Stenci observados

Situação: `PUT api-x /v1/appointments/{id}?toCalendar=true`, com `status=missed|patient_canceled|rescheduled` e `arrivedAt=null`. A API Realmed de reposição só transforma uma origem ativa em `rescheduled` quando explicitamente solicitado; não lança falta automaticamente.

Replicação: `POST api-x /v1/multiple-appointments`:

```json
{
  "addCurrentAppointment": true,
  "appointmentId": "ID_DO_PRIMEIRO_AGENDAMENTO_DA_SERIE",
  "defaultExpense": null,
  "items": [{
    "startDate": "2026-12-23 09:00",
    "endDate": "2026-12-23 09:01",
    "scheduleId": "ID_DA_AGENDA",
    "professionalId": "ID_DO_PROFISSIONAL",
    "specialty": "223605",
    "slot": false
  }]
}
```

Resposta: `{ "bundleId": "ID_DA_SERIE", "status": "OK" }`. Não retorna o novo ID nem comprova o contador. A captura demonstra incrementos sucessivos de 10 para 11, 12 e 13, acionados a partir do primeiro agendamento. Não comprova transferência entre profissionais, encaixe ou despesas não nulas.

As três chamadas registradas usaram `defaultExpense: null`. Os 10 agendamentos iniciais e os 13 finais retornaram `expenses: []`. Os HARs de atendimento mostram `expenses` em operações de agendamento individual. Para liberar a replicação com despesas na Auditoria, a evidência precisa mostrar a ação nativa **Replicar** em uma série com procedimento ou despesa vinculada e o calendário antes e depois, com os itens originais preservados e o novo atendimento na mesma série com os itens correspondentes.

O HAR `replicar com procedimento.har` de 27/11/2026 (SHA-256 `4a5b32a0758010d4a656c9de528d1697221bba69ee54781a40e2401b19ef5a1c`) registra um procedimento de tipo `evaluation` com quantidade 1 e totais zerados na origem. A chamada nativa usa `defaultExpense: null` e retorna `OK`. O PDF posterior confirma a data da réplica. Uma consulta posterior de leitura ao calendário Stenci confirmou dois agendamentos com posições 1/2 e 2/2 na mesma série. A nova posição preservou procedimento, quantidade, fator, valores unitários e totais da origem e retornou o mesmo identificador do item de despesa. Os dois registros estavam sem vínculo de pagamento ou caixa.

O HAR `replicar com procedimento de fisio.har` (SHA-256 `f062e8201499cce77780239258a3fd1fbb2b3782155bf4856403e728ca2096b5`) confirma a mesma chamada nativa com `defaultExpense: null`, agora após o primeiro agendamento receber um procedimento `session` com quantidade 1 e valor positivo. A consulta posterior de leitura ao calendário confirmou a posição 3/3 vinculada à mesma série, com procedimento, quantidade, fator, valores e plano do primeiro agendamento. O Stenci retornou o mesmo identificador de item nas duas posições, ambas sem vínculo financeiro de pagamento, caixa ou faturamento.

Na Auditoria, a proposta individual e a proposta em lote conferem o conjunto de procedimentos da primeira sessão e dos horários futuros, incluindo itens repetidos, quantidades, fatores e valores. A posição de cada item na lista pode variar. Vínculos de caixa, pagamento e faturamento dos agendamentos anteriores ficam na revisão integral dos itens, preservados na reconciliação, e não impedem a criação de um novo agendamento. O conector usa o POST nativo observado nos HARs, com `defaultExpense: null`, sem enviar dados da cobrança anterior. Confirma sucesso somente quando o novo agendamento contém o conjunto completo, está sem vínculo com caixa, pagamento, retorno ou faturamento e os itens dos agendamentos anteriores permanecem iguais. Se o Stenci devolver vínculo financeiro no novo agendamento, a operação fica ambígua para conferência, sem escrever novamente. Os HARs com procedimento não cobrem o resultado do fornecedor para uma origem já faturada. Esse caso foi exercitado com Stenci simulado, incluindo devolução indevida de vínculo financeiro.

## Implementação Realmed

`POST /api/integrations/whatsapp/v1/appointments/{appointmentId}/replacements` exige conta API com concessão exata, `Idempotency-Key`, identificação da origem, destino real e `confirmed=true`. Origens já marcadas como falta/cancelamento/remarcação são preservadas. Origem ativa exige `sourceStatus=rescheduled`.

Pedido à IA, resposta à confirmação ou ao lembrete: após escolher e aceitar o destino, a Omnvye chama esse endpoint com a origem ainda `scheduled` ou `confirmed` e `sourceStatus=rescheduled`. A própria Realmed grava `rescheduled` e replica na mesma chamada; não existe pré-requisito de alteração manual nem de POST `/status` separado. O registro original permanece no seu horário. Só informar sucesso após reconciliação das duas gravações. Sem destino confirmado não iniciar a operação.

Na resposta à mensagem de três faltas, registrar `CONTINUE_TREATMENT`, consultar contexto/disponibilidade e colher aceite. POST `/absence-cases/{caseToken}/book` executa uma replicação por falta do caso, preservando `missed` nas três origens. As faltas não viram remarcações. Séries/contadores e prevenção de duplicidade são os mesmos do comando pontual. O endpoint `/reschedule`, que muda o horário do registro existente, não equivale a essa reposição no final da série.

Antes de escrever: consultar histórico completo por ID do paciente, localizar datas/agendas, ler calendários, conferir o mesmo `bundleId`, todos os membros e contadores consistentes. O destino deve estar livre, no futuro, após o fim da cauda, na mesma agenda/profissional e com plano/especialidade compatíveis. Falta de cobertura ou mistura de série bloqueia a operação. Calendários vazios não são disponibilidade.

Depois: reconsultar histórico/calendário; conferir um novo ID, todos os IDs anteriores, total anterior +1, nova posição final, vínculo da mesma série, origem preservada e destino exato. Falha/timeout sem reconciliação exata produz operação `AMBIGUOUS`. Nunca repetir o POST automaticamente.

A reserva transacional por origem impede uma segunda reposição com outra chave, inclusive entre o comando pontual e o lote de retomada. A reserva do destino permanece independente. Operação ambígua mantém os bloqueios, mesmo expirados; sucesso é recuperado pela mesma chave. Recibos guardam referências operacionais, sem contato, identificação civil ou conteúdo clínico.

Essa deduplicação cobre as operações executadas pela Realmed. O HAR não fornece relação individual entre uma falta e uma reposição feita manualmente anteriormente. Conferir reposições manuais existentes antes de autorizar uma nova; não atribuir automaticamente um agendamento a uma ocorrência somente pela proximidade de datas.

O endpoint existente de retomada `/absence-cases/{caseToken}/book` agora executa a mesma replicação, uma por falta validada, em vez de copiar agendamentos avulsos. A rotina de opções/padrão semanal e a adaptação dos bloqueios continuam na revisão funcional; não declarar esses caminhos completos só porque o contrato de escrita foi recebido.

## Limites e situação

Publicada em 26/11/2026 na release `20261126-163418`, contrato 1.4.1. Testes locais/no servidor e smoke HTTPS de versão, permissões e validações concluídos; ainda sem homologação positiva da nova escrita no Stenci em produção. A permissão nova não é concedida automaticamente. Séries com despesas, transferência de agenda/profissional, posição de encaixe ou cobertura incompleta são encaminhadas à recepção. O bloqueio de horários com pacientes e os limites financeiros permanecem preservados.

Verificações: `deploy/verify-whatsapp-replication-har.cjs`, `backend/test/whatsapp-series-replication.test.js`, `deploy/test-whatsapp-automation.cjs`, `deploy/verify-whatsapp-contract.cjs`. Os testes de banco usam MySQL local descartável; os testes de conector simulam o provedor e não equivalem a homologação real no Stenci.

A documentação fixa da API é `backend/integration-docs/integracao-whatsapp.html`, com menu lateral, exemplos de requisição/resposta, OpenAPI e Postman. O fluxograma é um artefato separado.
