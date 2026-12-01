## Integração WhatsApp 1.8.0 — publicada em 27/11/2026

Release `20261127-103214`, rollback de código `20261126-174625`. Publicados histórico espontâneo protegido por CPF/nascimento, opções de reposição pela série completa/padrão/cauda, retomada com pré-validação de destinos, reposição de bloqueio com o mesmo fisioterapeuta e conferência de futuros para pesquisa. Configurações → Atendimento WhatsApp lista todas as agendas Stenci com modalidade explícita por select e salvamento com revisão. Nenhuma classificação ou nova permissão foi concedida automaticamente.

Guia fixo protegido em `/docs`, menu lateral, OpenAPI/Postman com 54 operações; fluxo separado com 12 páginas, 299 etapas, 92 decisões e 403 setas completas. Atualizado `C:/Users/jader/Desktop/Realmed.drawio` com backup. Hash do arquivo `a35cd25141c7f08a5908cfe902376df2d47c89cf7ce70a45dccedcae8350e740`.

308 testes backend locais no pacote isolado e no servidor; integração HTTP/MySQL descartável; UI em desktop/tablet/celular com conflito de salvamento e rascunho preservado; documentos com login/sidebar/download/CSP. HAR de replicação confirmou três reposições 10→13; HAR de duas abas continua demonstrando colisão do Stenci corretamente recusada pela reconciliação. Não alegar exclusividade atômica do fornecedor nem teste integrado do transporte WhatsApp.

HTTPS: API/site saudáveis, contrato 1.8.0, capacidades, validação, contexto obrigatório, revogação imediata e seis downloads autenticados 200 com hashes idênticos. Conta temporária encerrada bloqueada com senha nova e zero concessões. Configurações preservadas: faltas 3/48h, conversão 7 dias, três unidades com endereço, três agendas de avaliação, uma conta API real ativa com 47 concessões, zero modalidades preenchidas automaticamente. Sem mensagens ou escritas clínicas nesses testes.

Pacote gerado a partir da versão publicada e allowlist desta integração: auditoria do outro chat e suas migrations excluídas, preservando seu arquivo de trabalho. Sem migrations novas ou mudança no Nginx. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`; preservar esse destino. Log `shared/publication-20261127-103214.log`.

A integração dos contatos com a auditoria de faltas e a ação de pausa/faturamento foram adiadas explicitamente. Transferência para outro fisio preservando série, reposição como encaixe e replicação com despesas continuam bloqueadas até HAR específico, com limites expressos na documentação e nas capacidades. Não substituí-las por cópia avulsa.

Esta revisão prevalece sobre descrições históricas abaixo.

# Contrato funcional Realmed ↔ Omnvye

> Revisão de feriados, contrato 1.5.0: `docs/FERIADOS_WHATSAPP.md` substitui o público antigo por horizonte global. Cadastro define intervalo, locais e antecedência; GET `/holiday-notifications` com data/unidade opcionais retorna diretamente os pacientes em tratamento no fechamento. A consulta `/holidays` permanece apenas por compatibilidade. Os limites de encerramento automático por 48 h e pesquisa continuam pendentes; não foram alterados nesta revisão. Publicação efetiva registrada em deploy/README.md.

> Reposições publicadas em 26/11/2026: release `20261126-163418`, contrato 1.4.1. HAR recebido e contrato de série documentado em `docs/STENCI_REPLICACAO_DE_SERIES.md`. A retomada usa Replicar, preservando a série; a API pontual é `/appointments/{appointmentId}/replacements`. Documentação fixa com menu lateral, independente do fluxograma. Smoke de produção validou login/permissões/validações; não executou escrita Stenci. As regras funcionais mais recentes de 48 h, público de feriados e pesquisa continuam na revisão e aparecem como não habilitadas nas capacidades publicadas.

> Revisão de 26/11/2026: `docs/ENTREGA_OMNVYE_REALMED.md` consolida as respostas à equipe e os ajustes do draw.io/OpenAPI. Confirmação fica sem resposta até o retorno, sem expiração. Prazo de conversão vem de Configurações; número do canal, horários de disparo e escopo do opt-out entre marcas ainda precisam de decisão. Guia HTML: backend/integration-docs/integracao-whatsapp.html. Publicação registrada em deploy/README.md.

## Finalidade

A Omnvye opera o chatbot e a API oficial da Meta. A Realmed fornece públicos, regras, agenda, comandos Stenci e persistência das respostas que impactam o processo interno. Este documento não reutiliza jornadas de outros produtos.

Contrato técnico publicável: `backend/integration-docs/whatsapp-realmed-openapi.yaml`  
Fluxograma editável com APIs por etapa: `backend/integration-docs/fluxo-whatsapp-realmed.drawio`

## Responsabilidades

### Realmed

- fixa a unidade Stenci pelo servidor e isola toda consulta por `branch_id`;
- lista agendamentos `scheduled` e `confirmed`, com cobertura da coleta;
- registra confirmação/cancelamento e executa remarcações idempotentes;
- forma lotes de faltas e conclusões, fornece os casos e grava as respostas;
- consulta vagas e grava reposições confirmadas;
- congela campanhas aprovadas e fornece lista, texto e destinatários por APIs consultadas pelo consumidor;
- planeja bloqueios, congela os pacientes afetados e só cria o bloqueio técnico depois que o período estiver livre;
- mantém auditoria e resultado durável das escritas Stenci.

### Omnvye

- controla a conversa, templates, botões e interpretação de intenção;
- usa seu próprio controle de envio, entrega, leitura, repetição técnica e fila humana;
- não trata uma lista com cobertura incompleta como público completo;
- usa `externalEventId` nas respostas e `Idempotency-Key` nas escritas;
- consulta uma operação existente depois de timeout, sem repetir cegamente;
- não afirma confirmação, remarcação ou reposição antes do retorno reconciliado da Realmed;
- deduplica confirmações e lembretes no transporte, pois as listas da Realmed são snapshots operacionais e podem retornar o mesmo agendamento em chamadas posteriores.

## Jornadas validadas

### Confirmação e lembrete

1. Omnvye chama `GET /appointments/scheduled?days=2`.
2. Se `coverage.complete` for falso, interrompe o lote e sinaliza falha operacional.
3. Envia a confirmação e guarda o identificador lógico da mensagem no próprio sistema.
4. Quando o paciente confirma, chama `POST /appointments/:id/status` com `status=confirmed`.
5. Se pedir reagendamento, transfere à fila humana da Omnvye. Após a escolha explícita, pode chamar `POST /appointments/:id/reschedule`.
6. Para lembretes, chama `GET /appointments/confirmed?days=2` e envia somente o que ainda estiver futuro e não enviado pela regra da Omnvye.

O mapeamento explícito da agenda define `EVALUATION`, `PHYSIOTHERAPY`, `PILATES` ou `OTHER`. O retorno informa `modalityConfigured`; a Omnvye não deve inferir Pilates pelo nome.

### Faltas e retomada

1. Omnvye cria ou recupera o lote com `POST /absence-batches`, sem corpo ou com `{}` para hoje. Somente `date` é opcional para dia anterior. A quantidade vem de Configurações → Atendimento WhatsApp (padrão inicial 3); histórico e regra são definidos pela Realmed. O prazo do relatório `/absence-followups` também vem da configuração (padrão inicial 48 h), sem waitingHours na query.
2. Lê os casos em `GET /absence-batches/:id/items`.
3. Registra a resposta em `POST /absence-cases/:caseToken/response`.
4. Para `CONTINUE_TREATMENT`, consulta contexto e vagas.
5. Após confirmação do paciente, envia exatamente uma reposição para cada falta válida em `POST /absence-cases/:caseToken/book`.

### Conclusão e pesquisa

1. Omnvye cria ou recupera o lote diário em `POST /completion-batches`.
2. Envia a pesquisa aos casos retornados em `/items`.
3. Grava uma única resposta idempotente em `POST /completion-cases/:caseToken/response`.

### Campanhas

1. A Realmed forma prévia e congela a revisão aprovada.
2. O consumidor consulta `GET /campaigns` e percorre todas as páginas de campanhas aprovadas dentro do período de envio.
3. O consumidor busca o público pela `recipientsEndpoint` recebida na lista, com revisão explícita.
4. Texto e destinatários vêm da revisão congelada; a Omnvye não reescreve o conteúdo em massa.

### Avaliação

O parceiro usa `/evaluations/*` na base autenticada WhatsApp. Convênio/data e horários podem ser consultados antes do CPF; dados existentes só aparecem após conferir nascimento. Preparar dados, obter proposta de três minutos e confirmar com chave única. Contrato passo a passo em `docs/AVALIACAO_WHATSAPP_API.md`. A confirmação no portal público é um fluxo próprio do paciente.

## Decisões confirmadas e lacunas restantes

### 1. Planejamento de bloqueio com pacientes — entregue

O pedido do fisioterapeuta cria primeiro um planejamento local. A Realmed consulta o período e congela os pacientes impactados. A Omnvye consulta essa lista, conversa individualmente e registra se o paciente aceita outro profissional, prefere manter o profissional atual ou precisa de atendimento humano. Remarcação e transferência usam os contratos Stenci já validados e só marcam o caso como resolvido depois da reconciliação.

Rotas entregues:

- `GET /api/integrations/whatsapp/v1/schedule-block-plans`
- `GET /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients`
- `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/response`
- `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/options`
- `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/reschedule`
- `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/patients/:caseToken/resolve`
- `POST /api/integrations/whatsapp/v1/schedule-block-plans/:id/finalize`

A rota `options` consulta apenas agendas explicitamente vinculadas, profissionais ativos, vagas reais e compatibilidade com o plano do paciente. Quando houver mais de dez agendas possíveis, primeiro devolve a lista para a Omnvye selecionar até dez. A finalização reconsulta o período inteiro e recusa o bloqueio enquanto restar paciente. Se o período já estiver livre, o pedido administrativo bloqueia na mesma operação. Transferência cria o novo horário e só então cancela o original como `professional_canceled`; remarcação na mesma agenda altera o próprio agendamento.

### 2. Desbloqueio — entregue com o HAR de 24/11/2026

O Stenci remove o bloqueio por `DELETE /v1/appointments/:id` e confirma `acknowledged: true` e `deletedCount: 1`. A Realmed expõe `DELETE /api/integrations/whatsapp/v1/schedule-blocks/:appointmentId` e a ação administrativa Desbloquear. A operação é idempotente e a agenda é reconsultada antes de confirmar a liberação.

### 3. Criação da avaliação — contrato capturado e escritor do parceiro implementado localmente

“Criar a avaliação” significa criar o primeiro agendamento, não o formulário clínico. O HAR de 26/11 comprovou cadastro novo integrado ao POST de agendamento e preço vindo de `/v1/professionals/{id}/expense-prices`. A API consulta o preço específico e aceita zero somente se retornado explicitamente. O teste também demonstrou dois agendamentos aceitos na mesma posição: não existe exclusividade atômica comprovada. A implementação local usa trava, reconsulta e reconciliação, encaminhando incertezas à recepção. Grade fragmentada em minutos não é convertida em reservas de 20 minutos. O contrato de dados e os testes locais estão validados; não é necessário alterar a agenda de teste nem coletar novo HAR apenas para reconhecer o formato. A disponibilização das APIs não executa o software do parceiro; evidências e limites em `docs/STENCI_AVALIACAO_CONTRATOS.md`.

### 4. Consentimento e opt-out — responsabilidade da Omnvye

Opt-out é o pedido “não quero mais receber mensagens”. A lista de supressão é apenas a lista de contatos que fizeram esse pedido. Como a Omnvye envia as mensagens e recebe as respostas do WhatsApp, ela mantém essa lista e filtra qualquer público devolvido pela Realmed. O alcance entre Realmed e ConectaMed ainda aguarda decisão; não aplicar bloqueio cruzado por suposição.

### 5. Resultado de entrega das campanhas — permanece na Omnvye

“Enviado”, “entregue”, “lido”, “bloqueado” e “falhou” são confirmações técnicas do WhatsApp para cada mensagem. Elas não são necessárias para montar o público nem iniciar a campanha. Nesta versão, esses números ficam no painel da Omnvye. A Realmed registra somente que a Omnvye aceitou o evento da campanha.

### 6. Gatilhos das rotinas diárias — consulta diária pela Omnvye

Todas as rotinas, inclusive campanhas, são chamadas do consumidor às APIs Realmed. Não há integração de saída ou webhook obrigatório com Omnvye. Cada método/caminho exige concessão explícita ao usuário API; consultas devolvem cobertura/data e não autorizam envio com coleta incompleta.
