## CONTATOS, AUDITORIA E WEBHOOK DE INTERRUPÇÃO — 27/11/2026

Release 20261127-113250, contrato 1.9.0. Ler docs/CONTATOS_FALTAS_E_AVISO_INTERRUPCAO.md. A pedido do usuário, retomada a integração antes adiada: callbacks de contato e recibos finais, auditoria com histórico persistente e outbox do aviso após ação humana CANCEL totalmente reconciliada. Esse aviso é a exceção autorizada de webhook Realmed → Omnvye; outras rotinas continuam por consulta API. URL/chave do parceiro ainda não fornecidas: não ativar exemplo nem afirmar mensagem real enviada. Configuração em Atendimento WhatsApp, cifrada e por revisão. Novos endpoints exigem concessão exata, sem auto-grants. Aplicação das correções foi ativada pelo outro chat e permaneceu habilitada, sem alteração de ambiente nesta publicação. Não inferir faturamento/alta a partir do aviso; antigos rascunhos de pausa/faturamento em .deployment continuam fora da publicação. Atualizar docs privados e fluxo separado, preservando formato e setas completas.

## Integração WhatsApp 1.8.0 — publicada em 27/11/2026

Release `20261127-103214`, rollback de código `20261126-174625`. Publicados histórico espontâneo protegido por CPF/nascimento, opções de reposição pela série completa/padrão/cauda, retomada com pré-validação de destinos, reposição de bloqueio com o mesmo fisioterapeuta e conferência de futuros para pesquisa. Configurações → Atendimento WhatsApp lista todas as agendas Stenci com modalidade explícita por select e salvamento com revisão. Nenhuma classificação ou nova permissão foi concedida automaticamente.

Guia fixo protegido em `/docs`, menu lateral, OpenAPI/Postman com 54 operações; fluxo separado com 12 páginas, 299 etapas, 92 decisões e 403 setas completas. Atualizado `C:/Users/jader/Desktop/Realmed.drawio` com backup. Hash do arquivo `a35cd25141c7f08a5908cfe902376df2d47c89cf7ce70a45dccedcae8350e740`.

308 testes backend locais no pacote isolado e no servidor; integração HTTP/MySQL descartável; UI em desktop/tablet/celular com conflito de salvamento e rascunho preservado; documentos com login/sidebar/download/CSP. HAR de replicação confirmou três reposições 10→13; HAR de duas abas continua demonstrando colisão do Stenci corretamente recusada pela reconciliação. Não alegar exclusividade atômica do fornecedor nem teste integrado do transporte WhatsApp.

HTTPS: API/site saudáveis, contrato 1.8.0, capacidades, validação, contexto obrigatório, revogação imediata e seis downloads autenticados 200 com hashes idênticos. Conta temporária encerrada bloqueada com senha nova e zero concessões. Configurações preservadas: faltas 3/48h, conversão 7 dias, três unidades com endereço, três agendas de avaliação, uma conta API real ativa com 47 concessões, zero modalidades preenchidas automaticamente. Sem mensagens ou escritas clínicas nesses testes.

Pacote gerado a partir da versão publicada e allowlist desta integração: auditoria do outro chat e suas migrations excluídas, preservando seu arquivo de trabalho. Sem migrations novas ou mudança no Nginx. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`; preservar esse destino. Log `shared/publication-20261127-103214.log`.

A integração dos contatos com a auditoria de faltas e a ação de pausa/faturamento foram adiadas explicitamente. Transferência para outro fisio preservando série, reposição como encaixe e replicação com despesas continuam bloqueadas até HAR específico, com limites expressos na documentação e nas capacidades. Não substituí-las por cópia avulsa.

Esta revisão prevalece sobre descrições históricas abaixo.

# Realmed ↔ Omnvye — entrega para revisão

Revisão: 26/11/2026 · Contrato 1.4.0. Todas as chamadas partem do consumidor para as APIs Realmed. Não há integração de saída ou webhook obrigatório com Omnvye. Publicação registrada em deploy/README.md; disponibilizar as APIs não executa o software do parceiro.

Atualização de unidades: usuário pediu Matriz, Hauer e Tatuquara também para avaliações, substituindo o limite histórico à Matriz. `/evaluations/catalogs` retorna `locations` das agendas selecionadas e `placeIds` dos planos. Escolher a unidade antes do horário; enviar `placeId` em `/availability` e `/details`. `/quote` e `/book` ficam restritos a essa unidade, com seu próprio endereço. Sem uma escolha válida entre múltiplas unidades, `BOOKING_LOCATION_REQUIRED`; plano incompatível, `BOOKING_LOCATION_INSURANCE_INVALID`. Endereço não preenchido bloqueia a proposta com `BOOKING_LOCATION_PENDING`. Os três endereços fornecidos foram configurados e confirmados em chamadas reais em 26/11/2026, com as agendas existentes compatíveis com Avaliação Inicial. A disponibilidade é consultada por data e unidade; habilitação não representa vaga garantida.

Arquivos do pacote:

- `backend/integration-docs/fluxo-whatsapp-realmed.drawio`: fluxo editável, com um cartão de endpoints/dados ao lado de cada etapa, incluindo decisões, loops e encaminhamento humano.
- `backend/integration-docs/integracao-whatsapp.html`: guia navegável com login, requisições, respostas, campos e erros.
- `backend/integration-docs/realmed-whatsapp.postman_collection.json`: exemplos de chamadas, sem credenciais reais.
- `backend/integration-docs/whatsapp-realmed-openapi.yaml`: OpenAPI 3.1 com autenticação, parâmetros, corpos, respostas e erros.
- Este documento: decisões, respostas às perguntas, exemplos e textos para aprovação.

## 1. Endpoints e acesso

Esta é uma integração separada da ConectaMed. Não usar o endereço nem a credencial da ConectaMed.

Destino de publicação da API Realmed: `https://realmedapi.qyvia.com.br`.

Login: `POST /api/auth/login` com username/password de conta LOCAL do tipo API. O administrador cria a conta em Configurações → Usuários e seleciona endpoints. Base das rotinas: `/api/integrations/whatsapp/v1`; `Authorization: Bearer <TOKEN_DO_LOGIN_API>`. Token de duas horas, status/permissões revalidados por chamada; troca de senha invalida tokens anteriores. Sem concessão automática ou acesso interno.

Verificação inicial:

```http
GET /api/integrations/whatsapp/v1/health
GET /api/integrations/whatsapp/v1/capabilities
GET /api/integrations/whatsapp/v1/settings
GET /api/integrations/whatsapp/v1/locations
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
```

As rotas `/api/whatsapp/*` são administrativas, com JWT de usuário Realmed e permissões atuais. Não fornecer esse JWT ao chatbot. A avaliação do parceiro usa `/evaluations/*` nesta mesma base autenticada; os passos com dados pessoais também exigem o contexto efêmero `X-Booking-Context`. O portal público separado não é usado pela Omnvye.

Após publicação, o OpenAPI e o draw.io poderão ser servidos pelo frontend em `/docs/whatsapp-realmed-openapi.yaml` e `/docs/fluxo-whatsapp-realmed.drawio`. Ainda é preciso confirmar a publicação antes de entregar esses links como versão de homologação.

## 2. Confirmação de sessões e avaliações

**Unidades e endereços.** As três unidades são locais das agendas na mesma unidade autenticada Stenci (`branch_id`). O HAR confirmou:

| Local | ID Stenci |
|---|---|
| Realmed Matriz | `6aa1a18511ac148252e35947` |
| Realmed Tatuquara | `6aa1a18f8f88e01de312c96f` |
| Realmed Hauer | `6aa1a197569dc4933af222f0` |

O agendamento retorna `location: {placeId, name, address}`, `locationConfigured` e `locationAmbiguous`. O endereço é cadastrado em Configurações → Atendimento WhatsApp, porque os HARs de locais/agendas não o trouxeram. Se houver vários locais incompatíveis ou faltar endereço, não deduzir o local pelo nome do profissional nem disparar texto com endereço presumido. Encaminhar a inconsistência à equipe.

**Modalidades e situações.** Abrange fisioterapia, Pilates e avaliação. `GET /appointments/scheduled?days=2` retorna somente `scheduled`, hoje e amanhã (D0 e D+1, não D+2). `modality` informa `PHYSIOTHERAPY`, `PILATES`, `EVALUATION` ou `OTHER`; a agenda precisa de mapeamento explícito (`modalityConfigured=true`) para envios específicos por modalidade. Esse mapeamento existe em Atendimento WhatsApp. Cancelados, faltas, finalizados e iniciados não entram nesta lista.

**Lembrete.** `GET /appointments/confirmed?from=AAAA-MM-DD&days=1` retorna os confirmados na data. A Omnvye envia somente para horário ainda futuro e deduplica por agendamento/horário/finalidade. Os horários de disparo da confirmação e do lembrete ainda aguardam definição operacional; não existe horário padrão aprovado no código.

**Sem resposta.** Decisão de Jader em 26/11: não tem prazo de expiração para confirmação. Enquanto não responder, fica pendente/sem resposta. Na Realmed/Stenci permanece `scheduled`; não há contrato para gravar um status Stenci fictício chamado “sem resposta”. Se o paciente responder depois, gravar `confirmed`, desde que o atendimento continue ativo. Não confirmar algo já faltado, cancelado ou finalizado. A Omnvye mantém o estado da conversa e o registro dos envios.

**Respostas.** Confirmar e cancelar usam a mesma operação de situação:

```http
POST /api/integrations/whatsapp/v1/appointments/{appointmentId}/status
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
Idempotency-Key: realmed-confirmacao-<evento-unico>
Content-Type: application/json

{"date":"2026-12-01","scheduleId":"<ID_STENCI>","status":"confirmed"}
```

No pedido de remarcação à IA ou na resposta à confirmação/lembrete, a Omnvye conduz a escolha e o aceite do destino no final da série. Então chama `POST /appointments/{appointmentId}/replacements` com `sourceStatus: rescheduled` e `confirmed: true`. A própria Realmed altera a origem ainda agendada/confirmada para reagendado e replica a reposição na mesma chamada; não exige alteração manual ou comando de status anterior. O horário original fica preservado. Só informar o resultado reconciliado. Falta de vaga/dados ou limites documentados encaminham à recepção. Cancelamento sem reposição usa `status: patient_canceled`. `/reschedule` muda o horário do registro existente e não substitui Replicar no final da série. Na retomada após três faltas, `/response` registra CONTINUE_TREATMENT e `/book` replica as três após o aceite, preservando as faltas como missed.

## 3. Faltantes, retomada e desistência

**Público.** Consultar diariamente depois que a coleta do dia estiver completa:

1. `POST /absence-batches` sem corpo ou com `{}` para hoje em America/Sao_Paulo. Opcionalmente `{"date":"2026-11-17"}` para dia anterior.
2. `GET /absence-batches/{id}/items`.

A quantidade de faltas é salva em Configurações → Atendimento WhatsApp → Faltas e retomada (padrão inicial 3, ajustável de 1 a 30). O critério exige falta na data de referência e ao menos a quantidade configurada de faltas consecutivas incluindo a do dia. Comparecimento e status pendente interrompem a sequência; cancelamentos e remarcações não contam como faltas. Início do histórico definido pela Realmed a partir da coleta disponível; não enviar `historyStart`, `minimumMisses` ou `rule` pela API. O lote é repetível para a mesma regra/data e retorna apenas contatos com telefone; totais informam excluídos por falta de telefone. Lotes já criados preservam parâmetros, respostas e histórico; novos lotes usam a configuração vigente e registram sua revisão. Falta de cobertura retorna 409, não uma falsa ausência de pacientes.

Cada caso retorna `caseToken`, `patientId` (código Stenci), `patientName`, `phone`, escolha/resposta, contagem de faltas, histórico, agendas e locais. O `caseToken` identifica o caso para respostas; não usar o telefone como identidade única do paciente. A mesma pessoa pode reaparecer em lotes de dias posteriores: a Omnvye deve evitar contatos duplicados enquanto a conversa anterior estiver ativa.

**Envio e relatório sem resposta.** Depois de realmente enviar o contato de faltas, registrar:

```http
POST /api/integrations/whatsapp/v1/absence-cases/{caseToken}/contact
Content-Type: application/json
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>

{"externalEventId":"omnvye-envio-123","sentAt":"2026-11-26T10:00:00-03:00"}
```

`GET /absence-followups?page=1&pageSize=100` lista os casos `PENDING`/`NO_RESPONSE` cujo primeiro envio registrado atingiu o prazo salvo em Configurações → Atendimento WhatsApp (padrão inicial 48 horas, ajustável de 1 a 720). Não enviar waitingHours na query; a resposta informa waitingHours e settingsRevision. Este prazo é do contato de faltas e não se aplica à confirmação da agenda, que não expira. Alterar o parâmetro não reinicia a contagem nem cancela sessões automaticamente. A ausência de registro de envio não prova que uma mensagem foi enviada e não entra no cálculo do prazo.

Respostas usam `POST /absence-cases/{caseToken}/response`, com `choice` e `externalEventId`. O painel Atendimento WhatsApp → Respostas de faltas exibe os casos e respostas; o relatório adicional é consultado por endpoint. Não há envio de relatório por e-mail nesta entrega.

**Retomada.** Registrar `CONTINUE_TREATMENT`, consultar `/resumption`, consultar `/availability`, apresentar faltas concretizadas e agendamentos futuros, revisar a proposta e chamar `/book` com uma reposição por falta. Não apagar as faltas nem substituir agendamentos futuros silenciosamente. Em falha durante várias reposições, consultar cada chave de operação antes de repetir: os resultados anteriores podem ter sido confirmados.

**Desistência e cancelamento de futuros.** Não há cancelamento automático por silêncio. Registrar `STOP_TREATMENT` somente após a escolha do paciente. `GET /absence-cases/{caseToken}/future-appointments` reconsulta o Stenci; depois da revisão/consentimento, `POST /absence-cases/{caseToken}/cancel-future` recebe:

```json
{
  "confirmed": true,
  "appointments": [
    {"appointmentId":"<ID_STENCI>","date":"2026-12-01","scheduleId":"<ID_STENCI>"}
  ]
}
```

Usar `Idempotency-Key` com até 90 caracteres para deixar espaço para o sufixo de cada operação. A API revalida paciente, data, agenda e situação antes de gravar `patient_canceled`; não apaga agendamentos. Pode retornar `PARTIAL` com `results`, `failedAppointmentId` e `errorCode`. Parar o fluxo, conferir operações e encaminhar a exceção ao atendente. Repetir com a mesma chave e corpo recupera os cancelamentos já concluídos, sem executá-los novamente.

## 4. Pesquisa de satisfação e conversão

**Perguntas propostas, compatíveis com os campos já implementados:**

| Campo | Pergunta | Resposta |
|---|---|---|
| `structureRating` | Como você avalia a estrutura da clínica? | Inteiro de 1 a 5 |
| `serviceRating` | Como você avalia o atendimento recebido? | Inteiro de 1 a 5 |
| `professionalsRating` | Como você avalia os profissionais que atenderam você? | Inteiro de 1 a 5 |
| `overallRating` | Qual sua avaliação geral da Realmed? | Inteiro de 1 a 5 |
| `wouldRecommend` | De 1 a 10, quanto você recomendaria a Realmed? | Inteiro de 1 a 10 |
| `comment` | Gostaria de deixar um comentário? | Opcional, até 2.000 caracteres |

A redação precisa de aprovação da Realmed. Sugerir rótulos 1=muito insatisfeito, 2=insatisfeito, 3=neutro, 4=satisfeito e 5=muito satisfeito. A escala aceita no backend já é 1–5; rótulos são texto da conversa.

**Concluiu ontem.** POST `/completion-batches` sem corpo ou com `{}` usa D-1 em America/Sao_Paulo pelo relógio do servidor. Date é opcional para consultar outro dia, sem data futura/inválida. Entra apenas agendamento `finished`, `is_session=true`, `bundle.current=bundle.total` e total >=10, com coleta completa daquela data. Não somar sessões soltas para inferir alta clínica. A consulta não declara alta médica nem identifica sozinha todos os tipos de conclusão de Pilates sem contador explícito no Stenci.

Ler os pacientes em `GET /completion-batches/{id}/items`; gravar em `POST /completion-cases/{caseToken}/response`, com as quatro notas de 1 a 5, recomendação inteira de 1 a 10, comentário e `externalEventId`. A escala de recomendação é a solicitada pela clínica; respostas novas não aceitam true/false. Respostas históricas booleanas permanecem sem conversão e não são sobrescritas; repetição exata do seu evento anterior recupera o resultado. O mesmo evento não deve ser reutilizado com respostas diferentes. O lote impede repetir o mesmo agendamento final em outra execução; a Omnvye também deve deduplicar o transporte.

**Avaliou e não começou.** Configurações → Atendimento WhatsApp define habilitação, número mínimo de dias depois da avaliação e janela de avaliações consideradas. A regra começa desabilitada até o administrador salvar/ativar. `GET /conversion-candidates` usa os valores salvos; o chatbot não pode substituí-los na query.

Critério implementado para revisão: paciente com avaliação Stenci explicitamente finalizada; considerar a mais recente na janela; aguardar o prazo configurado em dias civis; excluir quem tem sessão posterior agendada, confirmada, em espera, em atendimento ou finalizada, inclusive sessão futura já marcada. Exigir cobertura completa da janela histórica. Esse cuidado evita oferecer início a quem já tem tratamento marcado. Não inferir presença, término ou abandono de dados ausentes. A resposta traz o ID da avaliação para deduplicação por paciente+avaliação.

## 5. Feriados e campanhas

`GET /holiday-notifications` retorna diretamente os pacientes a avisar. Aceita somente `date` (dia do aviso, omitido=hoje em São Paulo) e `placeId` (código do local Stenci, omitido=todas as unidades). Em Atendimento WhatsApp → Eventos, cadastrar Feriado/Recesso/Férias coletivas, início/fim, unidades afetadas e antecedência. Fechamento de 20–22/12 com dez dias aparece na consulta de 10/12. A antecedência pertence ao cadastro; não é parâmetro do parceiro.

A Realmed cruza os tratamentos por série/unidade: recebe quem estará em tratamento no período, mesmo sem sessão no feriado exato. Termina antes ou começa depois: excluído. Não juntar séries distintas. Paciente deduplicado por ID, avisos por unidade/fechamento e chave `notificationKey` para deduplicação de envio. HTTP 202 pede repetir o mesmo endpoint após Retry-After; 409/503 ou cobertura incompleta exigem conferência, sem envio parcial. `/holidays` preserva apenas a consulta legada de metadados. Não é necessário cruzar listas de agenda na Omnvye. O evento não cancela sessões nem bloqueia agenda. Detalhes em FERIADOS_WHATSAPP.md.

Campanhas são consultadas pelo consumidor: `GET /campaigns?page=1&pageSize=100` lista revisões aprovadas dentro do período de envio e informa `recipientsEndpoint`. Percorrer páginas e consultar público congelado com revisão explícita. Sem webhook obrigatório, segredo HMAC ou chamada Realmed → Omnvye. Deduplicar por campanha + revisão + patientToken; envio/entrega/leitura/falhas ficam no parceiro.

## 6. Textos para revisão e canal

Os textos abaixo são propostas, não templates Meta aprovados. Variáveis só recebem campos explícitos da API.

| Uso | Texto proposto |
|---|---|
| Confirmação | Olá, {{nome}}! Aqui é a Realmed. Seu atendimento de {{modalidade}} está agendado para {{data}}, às {{hora}}, na {{unidade}}, {{endereco}}. Você confirma sua presença? [Confirmar] [Cancelar] [Pedir remarcação] |
| Lembrete | Olá, {{nome}}! Lembramos do seu atendimento confirmado de hoje, às {{hora}}, na {{unidade}}, {{endereco}}. Até já! Se precisar de ajuda, responda esta mensagem. |
| Faltante | Olá, {{nome}}! Aqui é a equipe Realmed. Gostaríamos de conversar sobre a continuidade dos seus atendimentos. Você deseja retomar o tratamento ou prefere falar com a recepção? [Quero retomar] [Não vou continuar] [Falar com a recepção] |
| Pesquisa | Olá, {{nome}}! Gostaríamos de saber como foi sua experiência na Realmed. Você pode responder uma breve pesquisa sobre nosso atendimento? |
| Conversão | Olá, {{nome}}! Aqui é a Realmed. Gostaria de ajuda da nossa recepção para dar continuidade ao atendimento após sua avaliação? [Quero ajuda] [Já estou em atendimento] [Agora não] |
| Feriado | Olá, {{nome}}! A Realmed informa que haverá alteração no funcionamento em {{data_feriado}} por {{feriado}}. Seu atendimento está relacionado à {{unidade}}. Fale com nossa recepção para conferir a orientação sobre seu horário. |

O texto de feriado deve ser ajustado à situação real de funcionamento; não afirmar fechamento/cancelamento sem essa decisão. Uma campanha não substitui uma ação de agenda.

**Número de WhatsApp:** a Omnvye precisa saber qual número a Realmed autoriza usar como remetente, para configurar o canal e a fila humana. Não é uma credencial Stenci nem um novo endpoint. Número e fila ainda aguardam confirmação.

**Quem cria/aprova templates:** proposta de divisão a confirmar: Realmed aprova conteúdo, Omnvye configura/submete no ambiente Meta utilizado por ela e informa os identificadores/variáveis finais. Não há contrato da API Meta implementado na Realmed nem envio duplicado por ela.

**Pedido para não receber mensagens:** opt-out é o registro de “não quero mais mensagens”. Omnvye é quem recebe o pedido e filtra os envios. Falta escolher se ele vale somente para a marca mencionada ou para as duas empresas. Esta revisão não presume que um pedido à ConectaMed bloqueia automaticamente a Realmed. A regra deve ser identificada por marca/canal no sistema da Omnvye.

## 7. Tratamento de erros e limites

- Todas as respostas com dados operacionais usam `Cache-Control: no-store`.
- Consultas operacionais vêm da coleta; observar `coverage`, `collectedAt` e `serverTime`. Completo significa cobertura das datas, não uma nova leitura ao vivo de cada agendamento. Deduplicação de transporte é responsabilidade da Omnvye.
- Escritas Stenci reconsultam e reconciliam. `SUCCEEDED` é confirmação conhecida; `PENDING`/`AMBIGUOUS` não autorizam afirmar sucesso nem repetir com chave nova.
- `GET /operations/{operationKey}` recupera o resultado durável. Em cancelamento de futuros a chave por item é `<chave-base>:cancel:<appointmentId>`; reposição usa `<chave-base>:replacement:<posição>`.
- Erros 409 exigem tratar conflito/cobertura e consultar novamente; 429 exige respeitar `Retry-After`. Contexto público expirado retorna 410. Indisponibilidade não é lista vazia nem vaga livre.
- As listas de agenda aceitam de um a sete dias. Relatórios de conversão e pendências têm paginação de até 200 itens. Datas/horas operacionais usam São Paulo; `sentAt` precisa de fuso explícito.
- As credenciais e URLs Stenci nunca são entregues à Omnvye. APIs da Realmed e ConectaMed permanecem separadas.

## 8. O que falta para concluir a entrega

1. Publicar esta revisão sem alterar outras aplicações; o administrador cria a conta API e seleciona os endpoints dos testes.
2. Preencher os endereços dos três locais, ativar/configurar o lembrete de conversão e conferir os mapeamentos de modalidade.
3. Definir horários de confirmação/lembrete, prazo do contato de faltas sem resposta, número/canal, fila da recepção, responsáveis pelos templates e alcance do opt-out.
4. Aprovar textos e critério de conversão no draw.io.
5. Executar a nova jornada `/evaluations/*` com a Omnvye no servidor disponibilizado, com paciente novo/existente, repetição da mesma chave e concorrência. O contrato e os testes locais desses cenários estão validados. O HAR existente basta para conferir o formato de cadastro, preços e gravação: não é solicitado outro HAR nem alteração da agenda para essa análise. O teste integrado deve respeitar as agendas existentes e a regra de avaliação de 20 minutos; uma grade incompatível encaminha à recepção. Evidências e limites em `STENCI_AVALIACAO_CONTRATOS.md`.

Os fluxos de confirmação/cancelamento, faltas, pesquisa, feriados e consultas de conversão continuam separados. A confirmação do portal público segue a API própria do paciente e usa o mesmo conector de avaliações.

## 9. Agendamento de avaliação e vínculo com o novo draw.io

`AVALIACAO_WHATSAPP_API.md` explica cada chamada, corpos, respostas e caminhos de recuperação. A jornada sem correções utiliza seis chamadas para paciente novo e sete para existente, pois o existente também valida nascimento. Consultas de horário e mensagens de conversa não reservam vaga. Não anunciar sucesso antes da reconciliação.

O draw.io foi reconstruído com etapas numeradas, decisões, loops, recusa, silêncio, novas opções, retenção e atendimento humano. As letras abaixo ligam o fluxo às APIs; conversas e decisões sem operação Realmed permanecem na Omnvye.

| Jornada / passos | APIs utilizadas |
|---|---|
| A03, A07, A12, A14, A17, A18, A24–26, A28 | `/evaluations/catalogs`, `/availability`, `/identify`, `/birth-date`, `/details`, `/quote`, `/book`; `/operations/{operationKey}`. |
| C02 / C25 | GET `/appointments/scheduled` e `/appointments/confirmed`. |
| C07 / C26 | GET `/appointments/{appointmentId}?date=...&scheduleId=...`: consulta atual no Stenci, sem depender apenas da coleta. |
| C12 / C16 / C20 | Confirmar/cancelar sem reposição: POST `/appointments/{id}/status`. Remarcação para o final da série: POST `/appointments/{id}/replacements` com `sourceStatus=rescheduled`; a API altera a origem e replica após escolha/aceite conduzidos pela IA. |
| F02 | POST `/absence-batches`; GET `/absence-batches/{id}/items`. |
| F08 / F09 | POST `/absence-cases/{token}/contact` e `/response`. Somente envio real inicia o acompanhamento de faltas. |
| F10 / F13 / F19 | GET `/absence-cases/{token}/resumption`; POST `/availability`, `/book`. |
| F22 / F25 / F30 | GET `/absence-cases/{token}/future-appointments`; POST `/cancel-future`; GET `/absence-followups`. |
| P02 / P18 | POST `/completion-batches`; GET `/completion-batches/{id}/items`; POST `/completion-cases/{token}/response`. Perguntas, validação de nota e comentário opcional são conversa. |
| V02 / V05 | GET `/settings`; GET `/conversion-candidates`. Respostas e retenção desse contato ficam na conversa Omnvye; não há endpoint de criação automática de tratamento. |
| B05 / B06 | GET `/schedule-block-plans`; GET `/schedule-block-plans/{id}/patients`. |
| B10–B20 | POST `/schedule-block-plans/{id}/patients/{token}/response`, `/options`, `/reschedule`, `/resolve`. |
| B23–B27 / B30 | POST `/schedule-block-plans/{id}/finalize`; DELETE `/schedule-blocks/{appointmentId}`. |
| G02 / G05 | GET `/holiday-notifications`, com `date` e `placeId` opcionais; público calculado pela Realmed. |
| G11–G16 | GET `/campaigns` paginado; GET `/campaigns/{id}/recipients?revision=N`. Consulta pelo consumidor, revisão congelada e prazo final; sem webhook. |
| G17–G31 | Consentimento, envio, entrega/leitura, recusa e fila humana pertencem à Omnvye/Meta. Não há POST fictício Realmed para cada mensagem. |
| R02 / R14 | GET `/health`, `/capabilities`, `/operations/{operationKey}`. Recuperação não repete uma escrita incerta com nova chave. |

Os passos A, C, F, P, V, B, G e R identificam jornadas da Realmed; a referência visual recebida não foi usada para importar regras de outro sistema.

## 10. Verificação técnica concluída nesta revisão

A conferência do HAR usou as mesmas validações do escritor de avaliações e aprovou a resposta real de criação e preço. A reconciliação recusou os dois agendamentos sobrepostos registrados na captura. Passaram os 273 testes do backend, os testes específicos da integração e o teste HTTP com banco temporário local. As 47 operações do OpenAPI possuem referências válidas e as rotas implementadas estão documentadas. O fluxo editável tem oito páginas, 232 etapas e 59 decisões com ramificações, incluindo loops, silêncio, retomada e atendimento humano.

Nesta revisão não foi encontrada necessidade de outro endpoint para representar as decisões já acordadas. Conversa, entrega/leitura da mensagem, templates, opt-out e encaminhamento humano permanecem sob responsabilidade da Omnvye conforme o fluxo. Os pontos da seção 8 são de publicação, configuração, decisão operacional e teste integrado; não devem ser apresentados como concluídos pelo teste local. Nenhuma agenda foi alterada nesta revisão.
