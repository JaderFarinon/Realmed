# Alterações de 23/11/2026

## Fluxogramas WhatsApp da Realmed — revisão de 24/11/2026

- Removidos o contrato, a migration, as rotas e os artefatos criados indevidamente a partir das etapas funcionais de outro sistema. As APIs WhatsApp válidas da Realmed foram preservadas.
- Refeito `frontend/public/docs/fluxos-whatsapp-realmed.html` usando a referência externa somente como linguagem visual. O conteúdo agora representa exclusivamente avaliação, confirmação/lembrete, faltas/retomada, bloqueios, conclusão/pesquisa, campanhas e feriados da Realmed.
- O fluxograma diferencia rotas entregues, bloqueios dependentes do Stenci e desenvolvimento local pendente. As principais lacunas são criação da avaliação, desbloqueio e jornada individual dos pacientes afetados por bloqueio de agenda.
- Testes unitários e MySQL descartável do WhatsApp permaneceram aprovados após a remoção.

## Portal do fornecedor

- Configurações → Usuários permite criar conta local do tipo Fornecedor e exige o fornecedor ativo associado. O tipo é imutável e não usa matriz de permissões, setor ou vínculo de fisioterapeuta.
- O fornecedor vê somente os próprios pedidos já enviados, com filtros de pendentes, aguardando empresa, aprovados e histórico. Menu e API ficam restritos ao portal e à própria conta.
- Pedidos internos ganharam fornecedor e envio explícito. O fornecedor registra disponibilidade por item, falta de estoque, substituição, previsão, preparação, rastreio, envio e entrega.
- A empresa aceita/recusa substituições, aprova ou devolve para nova resposta e fecha somente pedidos entregues. Revisões evitam sobrescrita e todos os eventos mantêm autor e situação.
- O fluxo não movimenta saldo nem recebe mercadoria; Nota Fiscal continua sendo a entrada física. Migration aditiva `20261123000006_supplier_purchase_portal` preserva registros existentes.

## Restrição configurável de evolução

- Configurações → Modo fisioterapeuta permite escolher Apenas do horário atual, Horário atual e os colados nele, Do dia ou Sem restrição.
- O padrão permanece Apenas do horário atual. Sessões coladas são somente as imediatamente anterior/posterior, sem intervalo e na mesma agenda.
- Do dia usa o relógio do servidor em São Paulo; Sem restrição remove apenas data/horário e preserva usuário, fisioterapeuta e agendas vinculadas.
- A API revalida a regra ao abrir, consultar, preparar e finalizar a evolução. Configuração admin-only, revisionada e auditada; visualização administrativa continua somente leitura.

## Pedidos de compra do estoque

- O botão Novo pedido de compra passou a oferecer **Gerar automaticamente**, como opção recomendada, e **Montar manualmente**, para exceções.
- A escolha é exibida diretamente em um menu suspenso compacto no botão **+**, sem modal intermediário ou cards.
- A geração automática mostra uma prévia e considera produtos ativos com saldo igual ou menor que o estoque mínimo, inclusive saldo inexistente e mínimo zero. A quantidade sugerida continua sendo `max(1, mínimo - saldo)` e o resultado permanece um rascunho editável, sem movimentar estoque.
- A lista ganhou a ação **Imprimir / salvar PDF** para o pedido selecionado. O relatório A4 contém os dados do pedido, itens, quantidades, saldos e mínimos de referência, totais e paginação.
- A API do PDF respeita a permissão de visualização de pedidos e o acesso ao setor. O relatório foi validado visualmente em três páginas e por teste automatizado de estrutura A4.

## Auditoria de tratamentos

- Criada a tela Tratamentos → Auditoria e a aba Auditoria no Dashboard de Tratamentos.
- Alertas cobrem avaliação recente/futura do Stenci fora da Gestão, Central acima de dois dias, liberação não encaminhada após um dia, prazos recomendado/máximo do convênio, atendimento finalizado ligado a um único ciclo aberto não liberado, falta/remarcação sem novo agendamento comprovado no histórico, confirmação da véspera com coleta atual e retorno após 30 dias sem nova avaliação.
- O cadastro de procedimentos do convênio aceita prazos de liberação recomendado e máximo, entre 1 e 365 dias corridos, sem inventar atraso quando ausentes.
- Indicadores apresentam alertas abertos por semana, tipo e etapa, com gráficos separados por usuário responsável identificado no evento Stenci e por agenda de referência. A regra completa avaliação + blocos de 10 permanece aguardando vínculo inequívoco entre atendimento, guia e série.
- A auditoria é somente leitura e não cria comandos Stenci nem altera tratamento, agenda, prontuário ou liberação.
- O HAR confirmou que `GET /v1/appointments/:id` fornece eventos com status, data e usuário. O Realmed conserva somente esses eventos normalizados em cache, sem paciente, contato, observação ou conteúdo clínico.
- Atendimentos finalizados usam o autor de `finished`; falta/remarcação/agendamento não confirmado mostram o autor do evento de origem e deixam explícito que a omissão posterior não possui evento próprio. Sem evento compatível, o responsável fica Não identificado.
- Falta e remarcação passaram a usar o histórico completo do paciente e os horários `createdAt`/`updatedAt`, em vez de considerar qualquer atendimento futuro ou depender do contador x/10. Um agendamento que já existia antes do evento não corrige a pendência; cada registro novo e compatível corrige somente uma ocorrência. A aba Corrigidos mostra criação, atendimento, agenda e profissional, e a pendência reabre se a reposição deixar de ser ativa.
- A correção assistida de remarcação consulta o mesmo histórico Stenci, sugere a próxima data recorrente e mostra vagas normais do mesmo profissional. Quando ele está lotado, oferece encaixe somente no minuto habitual já presente na agenda. Ambas as criações exigem confirmação, revalidação, idempotência e reconciliação; a criação da reposição de falta permanece manual.
- Adicionada a aba Agenda e Encaixes. O alerta Encaixe realizado exige a marcação explícita `isSlot + isTemp` confirmada no HAR; Horário com mais de 6 pacientes reutiliza os limites reais das sessões do modo fisioterapeuta e conta a lista completa de atendimentos. Cancelados/remarcados não entram na capacidade, e um encaixe isolado não divide a sessão.

## Publicação

- Release `20261123-173317`: publicada a restrição configurável de evolução em Configurações → Modo fisioterapeuta, com as opções horário atual, horário atual e sessões imediatamente coladas, dia atual e sem restrição temporal. O padrão permaneceu no horário atual; autenticação, vínculo profissional, agendas autorizadas e visualização administrativa somente leitura continuam obrigatórios.
- Migration aditiva `20261123000005_physio_evolution_access_policy` aplicada após backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T20-34-34-559Z.sql`. Build/TypeScript, integrações e 255 testes backend passaram localmente e no servidor; os testes de navegador local/publicado validaram as quatro políticas, relógio do servidor, URL direta, ausência de horário, passagem da meia-noite, encaixes e responsividade. Site/API 200, rota administrativa anônima 401 e somente `realmed-api` reiniciado. Rollback de código: `20261123-171943`.
- Release `20261123-171943`: removido o modal intermediário de Novo pedido de compra. O botão **+** agora abre um menu suspenso compacto com Gerar automaticamente e Montar manualmente. Build/TypeScript, teste visual local/publicado e 252 testes backend passaram; sem migration, site/API 200 e somente `realmed-api` reiniciado. Rollback: `20261123-151704`.
- Release `20261123-151704`: Pedido de Compra passou a oferecer geração automática recomendada com prévia e montagem manual excepcional; o pedido selecionado agora pode ser impresso ou salvo em PDF A4 paginado. Build/TypeScript, integração de estoque em banco descartável, teste visual local/publicado e 252 testes backend passaram. Sem migration pendente ou alteração de saldos/pedidos reais; site/API 200, PDF anônimo 401 e somente `realmed-api` reiniciado. Rollback: `20261123-144717`.
- Release `20261123-144717`: adicionada a aba Agenda e Encaixes com alertas de encaixe explicitamente marcado pelo Stenci e de sessão com mais de seis pacientes. A delimitação usa as posições reais da agenda e a contagem usa todos os atendimentos; cancelados/remarcados são desconsiderados e encaixes isolados não quebram a sessão.
- Migration `20261123000004_treatment_audit_schedule_capacity` aplicada após backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T17-48-39-738Z.sql`. A conferência agregada do dia encontrou coleta completa de 17 agendas/369 atendimentos e 17 referências de capacidade. Dos oito registros explícitos de encaixe, cinco permaneceram como alerta após excluir cancelados/remarcados; três sessões geraram alerta por mais de seis pacientes. Build/TypeScript, teste de navegador local/publicado e 250 testes backend passaram. Site/API 200, rota privada anônima 401; somente `realmed-api` foi reiniciado. Rollback de código: `20261123-143320`.
- Release final `20261123-143320` (base `20261123-142222`): falta e remarcação passaram a ser reconciliadas pelo histórico completo de agendamentos do paciente no Stenci. A criação da reposição deve ser posterior ao evento, compatível com serviço/agenda/profissional e cada novo horário corrige somente uma ocorrência. Agendamentos preexistentes não eliminam alertas. Itens corrigidos posteriormente saem de Em Atendimento e entram em Corrigidos; se a reposição deixar de estar ativa, voltam a ficar abertos. Blocos de 30 pacientes priorizam sempre os históricos ainda não consultados, e a tela informa a cobertura pendente.
- A nova aba mostra ocorrência original, criação do novo horário, data do atendimento, agenda e profissional. O filtro de período continua usando a data da ocorrência original, e o Dashboard continua contando somente pendências abertas.
- Build/TypeScript, teste visual local/publicado com APIs sintéticas e 248 testes backend passaram localmente e no servidor. A conferência real agregada, sem expor pacientes, confirmou o avanço de 30 para 60 históricos no segundo bloco e separou 116 pendências abertas e 29 corrigidas. Backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T17-24-20-873Z.sql`; migration retomável `20261123000003_treatment_audit_appointment_history` conferida com quatro colunas e os índices esperados. Site/API 200, rota privada anônima 401 e asset `TreatmentAudit-Cw6aCv00.js` ativo. Somente `realmed-api` foi reiniciado; rollback de código `20261123-142222`.
- Release de detalhamento clicável `20261123-132124`: cards de total/críticos/cobertura e títulos/classificações dos cinco gráficos abrem uma lista das pendências correspondentes, usando os mesmos alertas do resumo. A janela mostra gravidade, etapa, paciente, pendência, responsável, agenda e data, com atalho que preserva o período ao abrir a Auditoria completa.
- O backend passou a devolver `key` estável nos agrupamentos para que rótulos traduzidos não sejam usados como filtro. Build/TypeScript, navegador local/publicado e 245 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/API 200, rota anônima 401 e apenas `realmed-api` reiniciado. Rollback: `20261123-131126`.
- Release de autoria Stenci `20261123-131126`: adicionadas colunas Usuário responsável e Agenda de referência, autoria/fundamento no modal Corrigir e gráficos separados no Dashboard. Migration `20261123000002_stenci_appointment_audit_cache` aplicada após backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T16-12-44-472Z.sql`.
- Build/TypeScript, navegador com dados sintéticos e 245 testes backend passaram localmente e no servidor. Assets ativos `TreatmentAudit-DdLF_Dvd.js` e `Dashboard-Bura5_3Y.js` conferidos; frontend/API 200, rota anônima 401 e nenhuma migration pendente.
- Somente `realmed-api` foi reiniciado. Demais aplicações permaneceram online; dependências idênticas continuam vinculadas à release `20261109-153438`, que deve ser preservada. Rollback de código: `20261123-122223`; o cache compatível pode permanecer.

- Release de período `20261123-122223`: lista, contadores das abas e indicadores compartilham Data inicial/Data final pela data do alerta/evidência. O padrão é o dia atual do servidor em São Paulo, com período inclusivo de até 366 dias; o Dashboard preserva as datas ao abrir a lista.
- Agenda usa a data local do agendamento; alertas de prazo usam a data em que o limite venceu; confirmação da véspera usa a data da conferência. Não filtra pela criação do paciente ou pelo relógio do computador.
- Build/TypeScript, navegador local e publicado com dados sintéticos e 243 testes backend locais/no servidor aprovados. Frontend e saúde 200, rota anônima 401, nenhuma migration pendente e apenas `realmed-api` reiniciado.
- Release de correção assistida `20261123-120800`: removidos os indicadores da tela Auditoria, preservados somente no Dashboard; adicionadas as abas Aguardando Avaliação, Aguardando Central de Guias, Pendente de Liberação, Encaminhados ao Convênio e Em Atendimento, com lista filtrada pela etapa selecionada.
- Ação Corrigir exige seleção e abre o plano correspondente. O Realmed pode direcionar a Novo Tratamento, Central de Guias ou Liberação; criação/conclusão/status continuam confirmados pelo usuário. Faltas, reposições, remarcações, confirmações e nova avaliação permanecem manuais no Stenci até haver contrato autorizado de escrita.
- A release passou em build/TypeScript, navegador local e publicado com dados sintéticos e 242 testes backend locais/no servidor. Frontend e saúde responderam 200, a API privada respondeu 401 sem login, nenhuma migration estava pendente e somente `realmed-api` foi reiniciado.
- Primeira release `20261123-114741`: backup concluído e migration `20261123000001_treatment_audit` aplicada.
- A conferência agregada identificou falsos positivos históricos em atendimentos sem ciclo Realmed comprovado. A entrega foi restringida antes da liberação para teste.
- Release final `20261123-115322`: 240 testes backend, build/TypeScript, frontend/API 200, rota privada anônima 401, zero migration pendente e cálculo agregado real aprovado.
- Resultado agregado final: 426 alertas abertos em 54 dias coletados; 238 faltas sem reposição comprovada, 96 atendimentos ligados a um único ciclo aberto não liberado, 49 remarcações sem novo horário, 22 Centrais atrasadas, nove liberações não encaminhadas, oito avaliações fora da Gestão e quatro retornos após 30 dias.
- Backup anterior à migration: `/qyvia/realmed/shared/backups/realmed-2026-11-23T14-49-16-012Z.sql`.
- Somente o processo `realmed-api` foi reiniciado. As demais aplicações compartilhadas permaneceram online e sem reinício provocado pela publicação.
