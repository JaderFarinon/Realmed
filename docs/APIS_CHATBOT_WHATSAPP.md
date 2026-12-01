# APIs para integração do chatbot WhatsApp

## Revisão de entrega — 26/11/2026

Contrato vigente 1.4.0. Três unidades com escolha placeId, telefone atual no GET do agendamento e coleta automática de amanhã para D-1. As consultas das listas enfileiram datas ainda não coletadas; aguardar coverage.complete antes dos disparos. Testes reais de cadastro/avaliação, identificação, confirmação, remarcação, cancelamento, idempotência e bloqueio livre/desbloqueio foram executados e suas correções publicadas. Relatório separa cenários positivos, validações de erro e jornadas ainda dependentes de casos clínicos fictícios elegíveis. Não houve envio WhatsApp.

O guia para a equipe, com respostas a todas as perguntas, textos e pendências operacionais, é `docs/ENTREGA_OMNVYE_REALMED.md`. O draw.io é `frontend/public/docs/fluxo-whatsapp-realmed.drawio`. Guia HTML vigente: `frontend/public/docs/integracao-whatsapp.html`, com autenticação por usuário API e permissão por endpoint. A definição mais recente mantém confirmação sem prazo de resposta e usa Configurações para o prazo de quem avaliou e não começou.

Novos contratos de integração (mesmo Bearer Realmed):

| Endpoint | Contrato |
|---|---|
| `GET /settings` | Parâmetros de conversão salvos e confirmação pendente sem expiração. |
| `GET /locations` | IDs dos locais Matriz/Tatuquara/Hauer e endereços cadastrados. |
| `GET /holidays?advanceDays=10` | Feriados ativos do horizonte; dez dias como sugestão de revisão. |
| `GET /conversion-candidates` | Prazo/janela exclusivamente das Configurações. |
| `POST /absence-cases/:caseToken/contact` | Timestamp real do envio feito pela Omnvye. |
| `GET /absence-followups` | Pendências de contato de faltas após o prazo salvo em Configurações (inicialmente 48 h); não é temporizador da confirmação. |
| `GET /absence-cases/:caseToken/future-appointments` | Futuros ativos consultados no Stenci. |
| `POST /absence-cases/:caseToken/cancel-future` | Cancelar seleção após desistência expressa; preserva histórico e informa parcial. |

Configurações → Atendimento WhatsApp: `GET/PUT /api/whatsapp/settings`, somente administradores, e `GET/PUT /api/whatsapp/locations`, conforme permissão. A lista de agenda agora inclui local/endereço, status e instante da coleta. Ver esquemas/exemplos completos no OpenAPI e no guia de entrega.

## Base revisada em 24/11/2026

O fluxograma consolidado, construído exclusivamente a partir das regras da Realmed, está em `frontend/public/docs/fluxo-whatsapp-realmed.drawio`. Cada etapa contém um cartão de endpoints e origem/destino dos dados; os contratos completos estão separados em `frontend/public/docs/whatsapp-realmed-openapi.yaml` e `docs/ENTREGA_OMNVYE_REALMED.md`. Referências visuais de outros sistemas não definem etapas, decisões ou contratos deste fluxo.

O chatbot de terceiro usa a API oficial da Meta. O Realmed fornece regras de negócio, públicos, agenda e grava as respostas. O consumidor usa conta LOCAL do tipo API criada na Realmed, com endpoints escolhidos pelo administrador. Nunca recebe credenciais Stenci ou JWT administrativo.

Base da integração: `/api/integrations/whatsapp/v1`  
Autenticação: `POST /api/auth/login` com conta LOCAL do tipo API; depois `Authorization: Bearer <TOKEN_DO_LOGIN_API>`.
Todas as respostas usam `Cache-Control: no-store`.

A unidade é obrigatoriamente a instalação configurada em `STENCI_BRANCH_ID`. A API recusa operação sem esse valor e repete `branch_id` em todas as consultas locais de lotes, casos, campanhas, pesquisas e operações; IDs ou tokens de outra unidade retornam `404`.

Na retomada, o `caseToken` não autoriza um agendamento arbitrário: cada `sourceAppointmentId`, data e agenda precisam constar no snapshot de faltas daquele caso, a mesma falta não pode ser reutilizada e o conector confirma novamente no calendário Stenci que `source.patient.id` corresponde ao paciente do caso antes de copiar qualquer dado.

Estados deste documento:

- **ENTREGUE**: endpoint implementado e coberto por teste.
- **BLOQUEADO STENCI**: o formato de sucesso apareceu no HAR, mas falta evidência de conflito/reconciliação para habilitar gravação.
- **FALTA CONTRATO**: não há HAR suficiente para implementar sem inventar operação remota.

## 1. Infraestrutura comum

| Endpoint | Uso | Estado |
|---|---|---|
| `GET /health` | Credencial, versão, relógio e fuso. | **ENTREGUE** |
| `GET /capabilities` | Informa dinamicamente quais leituras e escritas estão habilitadas. | **ENTREGUE** |

`/capabilities` informa evaluationBooking=true e evaluationBookingRequiresConfiguration=true para o escritor autenticado do parceiro; stenciAtomicSlotReservation=false explicita o limite de concorrência. A habilitação real depende das configurações da clínica e dos contratos aceitos pela grade.

As respostas do paciente são idempotentes por `externalEventId`. Todas as rotinas são chamadas pelo consumidor, inclusive campanhas: `GET /campaigns` e `GET /campaigns/:id/recipients?revision=N`. Sem configuração de webhook ou segredo HMAC.

Estados `SENT`, `DELIVERED`, `READ` e `FAILED` da Meta continuam sob responsabilidade do sistema de chatbot; o Realmed não duplica a outbox da Meta.

## 2. Agendamentos para confirmação e lembrete

| Endpoint | Uso | Estado |
|---|---|---|
| `GET /appointments/scheduled?from=AAAA-MM-DD&days=2` | Lista agendamentos com status `scheduled`; por padrão hoje e amanhã. | **ENTREGUE** |
| `GET /appointments/confirmed?from=AAAA-MM-DD&days=2` | Lista agendamentos `confirmed` para lembrete; por padrão hoje e amanhã. | **ENTREGUE** |

O retorno inclui a cobertura diária da coleta. Se a cobertura não estiver completa, o consumidor não deve tratar a lista como completa. Cancelados permanecem no histórico Stenci e não entram nessas duas listas. O Stenci já libera o horário cancelado; não existe regra especial de encaixe.

Cada item informa `modality` (`EVALUATION`, `PHYSIOTHERAPY`, `PILATES` ou `OTHER`) e `modalityConfigured`. O mapeamento explícito por agenda é administrado por `GET/PUT /api/whatsapp/service-mappings`; quando não configurado, a API mantém a classificação conservadora disponível na coleta e sinaliza `modalityConfigured: false`.

As escritas usam `Idempotency-Key`, trava local do horário, reconsulta imediata e reconciliação pelo `GET /v1/calendar`:

| Endpoint | Uso | Estado |
|---|---|---|
| `POST /appointments/:appointmentId/status` | Grava `scheduled`, `confirmed`, `patient_canceled` ou `professional_canceled`. Exige `date` e `scheduleId`. | **ENTREGUE** |
| `POST /appointments/:appointmentId/reschedule` | Remarca na mesma agenda por `PUT`; entre agendas cria o novo, reconcilia e cancela o original preservando o histórico. | **ENTREGUE** |
| `GET /operations/:operationKey` | Consulta o resultado durável sem repetir uma escrita ambígua. | **ENTREGUE** |

## 3. Faltas e retomada

| Endpoint | Uso | Estado |
|---|---|---|
| `POST /absence-batches` | Cria/reobtém o lote diário. Sem corpo ou `{}` usa hoje; aceita somente `date` opcional para dia anterior. Quantidade vem de Configurações (inicialmente 3); histórico é definido pela Realmed. | **ENTREGUE** |
| `GET /absence-batches/:batchId` | Totais, cobertura e excluídos sem telefone. | **ENTREGUE** |
| `GET /absence-batches/:batchId/items` | Casos tokenizados para contato. | **ENTREGUE** |
| `POST /absence-cases/:caseToken/response` | Grava `CONTINUE_TREATMENT`, `STOP_TREATMENT`, `NO_RESPONSE`, `HUMAN_ASSISTANCE` ou `OTHER`. | **ENTREGUE** |
| `GET /absence-cases/:caseToken/resumption` | Retorna faltas concretizadas, agendamentos futuros e dias/horários habituais. | **ENTREGUE** |
| `POST /absence-cases/:caseToken/availability` | Recebe `keepUsualDays: true` ou `weekdays`, `preferredTime` e `horizonDays`; consulta vagas reais e separa horário exato de sugestões. | **ENTREGUE** |
| `POST /absence-cases/:caseToken/book` | Grava exatamente as reposições confirmadas pelo paciente, copiando o agendamento faltado e preservando falta/futuros. | **ENTREGUE** |

A disponibilidade reconsulta o paciente, plano e agendas envolvidas no Stenci. Ela não remove nem substitui implicitamente agendamentos futuros. A IA deve apresentar as alternativas e somente chamar a futura gravação depois da confirmação expressa do paciente.

## 4. Pesquisa após conclusão

Entra no lote apenas ciclo Stenci explicitamente `finished`, com `bundle.current = bundle.total` e `bundle.total >= 10`. Sessões soltas não são somadas para inferir conclusão.

| Endpoint | Uso | Estado |
|---|---|---|
| `POST /completion-batches` | Sem corpo ou `{}` usa ontem em São Paulo (D-1); date opcional consulta outro dia não futuro. | **ENTREGUE** |
| `GET /completion-batches/:batchId` | Totais e cobertura. | **ENTREGUE** |
| `GET /completion-batches/:batchId/items` | Casos tokenizados para pesquisa. | **ENTREGUE** |
| `POST /completion-cases/:caseToken/response` | Grava notas de estrutura, atendimento, profissionais e geral, recomendação e comentário. | **ENTREGUE** |

## 5. Eventos, feriados e campanhas

A tela administrativa **Atendimento WhatsApp** foi criada com permissão independente `whatsapp_automation`. Nenhuma permissão é concedida automaticamente. O feriado é um evento local e não bloqueia a agenda Stenci.

| Endpoint administrativo | Uso | Estado |
|---|---|---|
| `GET /api/whatsapp/events` | Lista feriados, campanhas e outros eventos. | **ENTREGUE** |
| `POST /api/whatsapp/events` | Cria evento/campanha. | **ENTREGUE** |
| `PUT /api/whatsapp/events/:id` | Altera por revisão concorrente. | **ENTREGUE** |
| `DELETE /api/whatsapp/events/:id` | Exclusão lógica auditada. | **ENTREGUE** |
| `POST /api/whatsapp/events/:id/preview` | Calcula até 100 exemplos e totais do público, sem enviar. | **ENTREGUE** |
| `POST /api/whatsapp/events/:id/approve` | Congela texto, revisão e destinatários para consulta por API no período de envio. | **ENTREGUE** |
| `POST /api/whatsapp/events/:id/notify` | Tentativa administrativa manual quando a campanha já venceu o horário inicial. | **ENTREGUE** |
| `GET /campaigns/:id/recipients?revision=N` | Entrega ao chatbot o público congelado da revisão aprovada. | **ENTREGUE** |

Filtros disponíveis no cadastro: situação do paciente, sexo explícito, idade mínima/máxima e tipos de serviço explícitos. A base é isolada pela unidade Stenci configurada. Dados ausentes não são inferidos. A campanha exige início e prazo final de envio; editar uma campanha invalida a aprovação anterior.

## 6. Relatórios administrativos

| Endpoint | Uso | Estado |
|---|---|---|
| `GET /api/whatsapp/absence-responses` | Lista respostas, inclusive quem informou que vai parar. | **ENTREGUE** |
| `PATCH /api/whatsapp/absence-responses/:id/billing` | Controla cobrança `PENDING`, `CONTACTED`, `RESOLVED` ou `NOT_APPLICABLE`, com revisão e auditoria. | **ENTREGUE** |
| `GET /api/whatsapp/completion-responses` | Lista pesquisas finais e avaliações. | **ENTREGUE** |

## 7. Avaliação pelo WhatsApp

Contrato vigente: `docs/AVALIACAO_WHATSAPP_API.md`; evidência: `docs/STENCI_AVALIACAO_CONTRATOS.md`. Usar `/api/integrations/whatsapp/v1/evaluations/*`, com Bearer Realmed, e contexto nos passos pessoais.

O parceiro consulta catálogos e horários antes do CPF. Depois identifica, valida nascimento quando existente, prepara dados, obtém proposta e confirma com chave única. O cadastro novo é integrado ao POST de agendamento Stenci; preços vêm do endpoint de valores do profissional/plano/agenda/data. Não há POST separado de paciente na nova captura.

O HAR demonstrou duas gravações aceitas na mesma posição. Trava local e reconsulta antes/depois não são reserva atômica do fornecedor. Resultado incerto exige recepção; não repetir com chave nova nem cancelar automaticamente. Somente posição real integral de 20 minutos é aceita; não converter minutos em reservas. O portal público tem confirmação própria para pacientes e usa o mesmo conector e trava por horário.

## 8. Bloqueio de agenda e troca de fisioterapeuta

O HAR confirmou que um bloqueio é criado por `POST /v1/appointments?toCalendar=true`, com agenda, início/fim, profissional, observação e `status: blocked`. O HAR de 24/11/2026 confirmou que o desbloqueio remove esse agendamento por `DELETE /v1/appointments/:id`. A tela **Atendimento WhatsApp → Bloqueios de agenda** cria um planejamento, congela os pacientes do período e só efetiva o bloqueio depois que todos forem remarcados ou transferidos e a agenda estiver livre.

| Endpoint | Uso | Estado |
|---|---|---|
| `POST /api/integrations/whatsapp/v1/schedule-blocks` | Cria bloqueio pelo chatbot/serviço, com `Idempotency-Key`. | **ENTREGUE** |
| `DELETE /api/integrations/whatsapp/v1/schedule-blocks/:appointmentId` | Remove e reconcilia um bloqueio Stenci, com `Idempotency-Key`. | **ENTREGUE** |
| `GET /api/integrations/whatsapp/v1/schedule-block-plans` | Lista planejamentos que a Omnvye precisa tratar. | **ENTREGUE** |
| `GET /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients` | Lista pacientes congelados e situação individual. | **ENTREGUE** |
| `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/response` | Registra a escolha do paciente. | **ENTREGUE** |
| `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/options` | Consulta agendas vinculadas e vagas reais compatíveis com o plano do paciente. | **ENTREGUE** |
| `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/reschedule` | Remarca ou transfere e reconcilia o Stenci. | **ENTREGUE** |
| `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/resolve` | Confere no Stenci uma remarcação manual ou a remoção aceita pelo paciente. | **ENTREGUE** |
| `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/finalize` | Reconsulta o período e cria o bloqueio somente se estiver livre. | **ENTREGUE** |
| `GET /api/whatsapp/schedule-block-options` | Agendas e profissionais explicitamente vinculados. | **ENTREGUE** |
| `GET/POST /api/whatsapp/schedule-blocks` | Histórico e criação administrativa do planejamento/bloqueio. | **ENTREGUE** |
| `POST /api/whatsapp/schedule-blocks/:id/release` | Ação administrativa Desbloquear. | **ENTREGUE** |

Estados do planejamento: `AWAITING_PATIENTS`, `READY_TO_BLOCK`, `BLOCKED` e `RELEASED`. Paciente sem telefone ou que pede ajuda permanece `NEEDS_HUMAN` e impede a finalização até a equipe resolver seu agendamento no Stenci. Uma resposta da conversa nunca é tratada como alteração concluída. A consulta de opções aceita de uma a vinte datas e até dez agendas por vez; sem seleção, ela devolve primeiro as agendas quando houver mais de dez possibilidades.

## 9. Homologação e publicação

Contrato 1.3.0: guia HTML, OpenAPI e draw.io com APIs por etapa. Configurações clínicas, endereços e decisões operacionais exigem conferência; testes respeitam a grade existente, sem alterar agendas. Publicação registrada em deploy/README.md.
