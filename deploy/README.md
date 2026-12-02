## Configuração para múltiplos repasses no mesmo mês — 02/12/2026

Release `20261202-160700` sobre `20261202-160100`. **Configurações → Repasses** tem a caixa **Permitir gerar mais de um repasse no mesmo mês**, marcada por padrão e compartilhada pela V1 e pela V2. Ao desmarcar e salvar, novas gerações ficam limitadas a um fechamento por versão e mês. Repasses históricos continuam disponíveis para edição e recálculo. A V1 revalida a configuração ao gravar o fechamento. A migração `20261202000007_financial_transfer_month_policy` confirmou o padrão ativo e preservou os registros anteriores. Backup em `shared/backups/realmed-2026-12-02T19-06-34-136Z.sql`. Passaram os 344 testes do backend, a integração em MySQL descartável e o teste de navegador com dados fictícios pela URL pública. Índice HTTPS conferido e API saudável. Log em `shared/publication-20261202-160700.log`.

## Vários repasses no mesmo mês e recálculo — 02/12/2026

Release `20261202-160100` sobre `20261202-154800`. A V1 e a V2 permitem gerar outro fechamento após o aviso de mês repetido. A identificação aparece na lista, no detalhe, nas transferências e nos relatórios. **Editar repasse** recupera a seleção gravada e **Recalcular repasse** atualiza o mesmo registro com controle de revisão. Os ajustes nas linhas mantidas, as exclusões e as transferências manuais são preservados. A migração `20261202000006_multiple_financial_transfers` foi aplicada após backup em `shared/backups/realmed-2026-12-02T18-59-55-608Z.sql`. Os 344 testes do backend passaram. A integração com MySQL descartável cobriu gravação simultânea, duplicidade, recálculo, edição manual, transferência no mesmo mês e reutilização das linhas liberadas. A interface foi validada em três resoluções e pela URL pública com dados fictícios. API saudável e índice HTTPS conferido. Log em `shared/publication-20261202-160100.log`.

## Catálogo de profissionais do Stenci no repasse V1 — 02/12/2026

Release `20261202-154800` sobre `20261202-152000` com a atualização estática `20261202-153500`. A V1 consulta o catálogo ativo do Stenci ao abrir a geração e revalida o ID que o fluxo n8n usa no demonstrativo por conta. O fechamento aceita profissionais de todas as unidades disponíveis na organização Realmed, inclusive sem vínculo local. A migração `20261202000005_financial_transfer_v1_professionals` preservou as identidades e a leitura dos repasses já gravados. Backup anterior à migração em `shared/backups/realmed-2026-12-02T18-45-46-227Z.sql`. O pacote isolado foi conferido contra a versão anterior. Os 344 testes do backend passaram, além dos testes de persistência em MySQL descartável, captação simulada e exportação de PDF e Excel. Duas respostas capturadas do catálogo contabilizaram 13 profissionais ativos. A interface foi testada em três resoluções e pela URL pública com dados fictícios. Índice HTTPS conferido, API saudável e catálogo exige autenticação. Log em `shared/publication-20261202-154800.log`.

## Moeda na regra fixa do repasse V1 — 02/12/2026

Publicação estática `20261202-153500` sobre `20261202-152000`. O cálculo do atendimento exibe a regra de valor fixo com o padrão monetário brasileiro, inclusive quando o demonstrativo envia o símbolo depois do valor. O teste de navegador confere a exibição e a abertura do campo para edição em 1280, 1024 e 390 px. Índice e assets conferidos por HTTPS. API saudável no mesmo PID `28131`. Backup em `shared/repasses-currency-20261202-153500/original` e log em `shared/publication-20261202-153500.log`.

## PDF de repasses em nova aba — 02/12/2026

Publicação estática `20261202-153000` sobre `20261202-152000`. O ícone de PDF abre o visualizador nativo em uma nova aba na V1 e V2, com download de contingência se o navegador bloquear a aba. A requisição segue autenticada e o Excel continua baixando a planilha. Build e navegador validados em 1280, 1024 e 390 px com dados fictícios. Índice e assets conferidos por HTTPS. API saudável no mesmo PID `28131`. Backup em `shared/repasses-pdf-tab-20261202-153000/original` e log em `shared/publication-20261202-153000.log`.

## Download de PDF no detalhe do repasse — 02/12/2026

Release `20261202-152000` sobre `20261202-151000` com a atualização estática `20261202-151500`. A impressão é feita pelo PDF baixado. Na V1, o ícone de PDF baixa o relatório do profissional. Na V2, baixa o relatório mensal de todos os profissionais, com logo, totais, cobertura, pendências e ajustes.

Publicação isolada em sete arquivos de origem, além do build. TypeScript, 344 testes de backend, integração MySQL descartável e navegador com dados fictícios passaram. A amostra de duas páginas do PDF mensal foi renderizada e conferida. Build publicado por HTTPS, API saudável e download anônimo protegido. Nenhuma migração pendente. Rollback de código `20261202-151000`. Log `shared/publication-20261202-152000.log`.

## Ícones de exportação do repasse V1 — 02/12/2026

Publicação estática `20261202-151500` sobre `20261202-151000`. Os downloads por profissional usam ícones de PDF e Excel no padrão da barra de ações, com títulos e nomes acessíveis. TypeScript e os dois downloads com dados fictícios passaram em 1280, 1024 e 390 px. Índice e arquivos publicados conferidos por HTTPS. API saudável no mesmo PID `26792`. Backup em `shared/repasses-icons-20261202-151500/original`. Log `shared/publication-20261202-151500.log`.

## Edição no cálculo do atendimento — 02/12/2026

Release `20261202-151000` sobre `20261202-142000`. Em V1 e V2, o cálculo do atendimento permite editar os campos financeiros e recalcula a linha no servidor. A janela, a lista, os totais e as próximas exportações refletem o valor salvo. A trilha mantém os valores originais e registra os campos alterados, seus valores antes e depois, o autor e a data.

Publicação isolada em dez arquivos de origem, além do build. A migração aditiva `20261202000004_financial_transfer_calculation_history.js` foi aplicada após o backup `shared/backups/realmed-2026-12-02T18-10-07-368Z.sql`. TypeScript, 344 testes no servidor, integração com MySQL descartável, conferência de planilha e navegador com dados fictícios passaram. Listagem e histórico V1 conferidos em produção por consultas somente leitura. API saudável, histórico protegido e nenhuma migração pendente. Rollback de código `20261202-142000`. Log `shared/publication-20261202-151000.log`.

## Detalhe compacto dos repasses V1 e V2 — 02/12/2026

Release `20261202-142000` sobre `20261202-133000` com a atualização estática `20261202-140600`. O detalhe mostra quatro profissionais por página, seleção pela linha, edição do valor na célula por duplo clique, cálculo pelo duplo clique na linha e ícone de informação em valores com histórico. A caixa no cabeçalho seleciona os atendimentos da página atual. A ordenação usa toda a lista antes da paginação. Em telas estreitas, a rolagem lateral fica restrita à tabela e o valor permanece visível.

Publicação isolada em sete arquivos de origem, além do build. TypeScript, 344 testes no servidor e integração com MySQL descartável passaram. Ordenação e histórico da V1 conferidos em produção por consulta somente leitura. Navegador testado em 1280, 1024 e 390 px com dados fictícios, incluindo seleção entre páginas, transferência, exclusão e impressão. Nenhuma migração pendente. API saudável e consulta anônima protegida. Rollback de código em `20261202-133000`. Log em `shared/publication-20261202-142000.log`.

## Configuração de repasses no menu Configurações — 02/12/2026

Publicação estática `20261202-140600` sobre `20261202-133000`. **Financeiro** mostra apenas **Repasses**. Os períodos por convênio continuam acessíveis em **Configurações → Repasses**. Build e TypeScript aprovados, com a navegação conferida por HTTPS em 1280 e 390 px com autenticação simulada. API saudável no mesmo PID `21306`. Backup do fonte e do índice em `shared/repasses-menu-20261202-140600/original`. Log `shared/publication-20261202-140600.log`.

## Logo oficial da Realmed — 02/12/2026

Release `20261202-133000` sobre `20261202-132000`. O PNG oficial é compartilhado entre as telas próprias da Realmed e a geração de relatórios. A marca aparece no acesso e no menu, no modo Fisioterapeuta, no aplicativo do paciente, no agendamento público e no convite da confraternização. Está também nas impressões de repasses, faturamento, estoque e análise crítica, nos PDFs de avaliação fisioterapêutica e pedidos de compra e nas exportações PDF e Excel da V1.

Publicação isolada em 20 arquivos de origem, além do build. TypeScript e 344 testes de backend passaram. A cópia publicada do PNG foi conferida por SHA-256 e a amostra de repasse confirmou a imagem no PDF e nas cinco abas do Excel. API saudável e nenhuma migração pendente. Código anterior em `20261202-132000` para rollback. Log em `shared/publication-20261202-133000.log`.

## Repasses mensais V1 e V2 — 02/12/2026

Release `20261202-132000` sobre `20261202-123000`. **Financeiro → Repasses** abre na V1 durante a conferência do fluxo atual. A V1 usa o demonstrativo por conta do Stenci, a regra de acerto do n8n e o mapeamento verificado dos 74 planos de 27 convênios. A V2 mantém a apuração por atendimento. Cada versão salva um registro por mês, com profissionais e convênios escolhidos, períodos próprios por convênio, edição de valores com histórico, exclusão e transferência em lote entre meses da mesma versão e impressão. A V1 também exporta PDF e Excel de conferência por profissional.

Publicação isolada em 29 arquivos de origem, além do build. As migrações aditivas `20261202000002_monthly_financial_transfers.js` e `20261202000003_version_financial_transfers.js` foram aplicadas após o backup `shared/backups/realmed-2026-12-02T16-12-38-617Z.sql`. O exportador V1 usa o ambiente Python isolado `shared/transfer-v1-runtime`. Passaram 344 testes de backend no servidor, testes locais de integração e de paridade com nove planilhas legadas, e testes de navegador em 1280 e 390 px na interface publicada com APIs simuladas. A API está saudável, ambas as versões retornam 401 sem autenticação e o índice e assets foram conferidos por SHA-256 via HTTPS. Somente `realmed-api` reiniciou (1 → 2), com 23 processos preservados. A primeira geração autenticada no Stenci fica para a conferência operacional. Rollback de código em `20261202-123000`. Log em `shared/publication-20261202-132000.log`.

## Gestão de Agendas — 02/12/2026

Release `20261202-123000` sobre `20261201-115310`. **Administração → Gestão de Agendas** centraliza as solicitações de ajuste dos fisioterapeutas. Administradores podem autorizar ou negar na tela e no sino. A negativa é auditada e aparece em **Minhas solicitações**.

Publicação isolada em 12 arquivos de origem, com build e TypeScript sobre o frontend da release ativa. A migração aditiva `20261202000001_physio_schedule_request_rejections.js` foi aplicada após o backup `shared/backups/realmed-2026-12-02T15-23-35-322Z.sql`. Passaram 344 testes de backend no servidor, consulta da listagem em transação somente leitura e navegador sobre a interface publicada com APIs simuladas. Página e asset `ScheduleRequests-DtX3nJZ6.js` conferidos por HTTPS e SHA-256, API saudável e listagem anônima em 401. Só `realmed-api` reiniciou e os outros 23 processos foram preservados. Rollback de código em `20261201-115310`. Log em `shared/publication-20261202-123000.log`.

## Faltas consecutivas na Correção automática — 01/12/2026

Release `20261201-115310`, após `20261201-115000`. Ao atingir o limite configurado de faltas consecutivas, todas as séries do paciente saem da aba **Correção automática**. O backend revalida o histórico do Stenci antes de preparar e antes de aplicar correções automáticas. A política invalida propostas preparadas com a regra anterior.

Foram aprovados 344 testes no servidor e a integração com banco descartável e Stenci simulado. Página e API conferidas por HTTPS. A publicação aguardou a ausência de correções em andamento, reiniciou somente `realmed-api` e preservou o ambiente e o build de frontend. Nenhuma migration pendente. Logs em `shared/publication-20261201-115000.log` e `shared/publication-20261201-115310.log`.

## Ícone de Novo evento — 01/12/2026

Publicação estática `20261201-113500` sobre `20261201-112500`. **Atendimento WhatsApp → Eventos e campanhas** usa o ícone **+** na ação **Novo evento**. Build e TypeScript aprovados, asset `WhatsAppAutomation-BgTEsDg7.js` conferido por HTTPS e API saudável no mesmo PID `15036`. Backup do fonte e do índice em `shared/whatsapp-event-icon-20261201-113500/original`. Log `shared/publication-20261201-113500.log`.

## Fechamentos da clínica no sorteio — 01/12/2026

Release `20261201-112500` sobre `20261201-111700`. O sorteio pula feriados, recessos e férias coletivas ativos da Realmed Matriz cadastrados em **Atendimento WhatsApp → Eventos**. A data final é inclusiva. O cálculo mantém os dias habituais e o total de sessões. A confirmação valida as datas contra o cadastro vigente. A avaliação oferece atalho ao cadastro para usuários com acesso a Atendimento WhatsApp.

Publicação isolada em sete arquivos de origem, além do build. TypeScript, 344 testes no servidor e integração MySQL descartável aprovados. A configuração em produção confirmou uma única unidade do rodízio, cadastrada para eventos. Assets `GuideDetail-BVN54Nju.js` e `WhatsAppAutomation-CGnbXB5T.js`. API saudável, nenhuma migration pendente e nenhuma correção de agenda ativa na troca. Apenas `realmed-api` reiniciou (2 → 3), com 23 processos preservados. Rollback de código `20261201-111700`. Log `shared/publication-20261201-112500.log`.

## Procedimento de consulta nas continuações e próxima data no sorteio — 01/12/2026

Release `20261201-111700` sobre `20261201-110000`. A Central de Guias dispensa também o procedimento de consulta/avaliação nas continuações vinculadas e legadas. As validações da API, Liberação e Faturamento usam a mesma regra. No sorteio, quando a data informada não comporta a série, a primeira data em que uma única agenda atende todas as sessões aparece como sugestão. **Usar esta data** preenche **Início previsto** no rascunho da avaliação.

Publicação isolada em 13 arquivos de origem, além do build. TypeScript, 342 testes de backend no servidor e integração MySQL descartável passaram. Asset `GuideDetail-D5UHs9lE.js` verificado. API saudável, nenhuma migration pendente e nenhuma correção de agenda ativa na troca. Apenas `realmed-api` reiniciou (1 → 2), com 23 processos preservados. Rollback de código `20261201-110000`. Log `shared/publication-20261201-111700.log`.

## Guia de consulta dispensada na continuação — 01/12/2026

Release `20261201-110000` sobre `20261130-182800`. A Central de Guias dispensa a guia de consulta nos ciclos de continuação, inclusive legados, independentemente da exigência do convênio. Liberação e Faturamento excluem a consulta desse ciclo e exibem em leitura cobranças de consulta já registradas.

Publicação isolada em 13 arquivos de origem, além do build. TypeScript, 339 testes de backend no servidor, integração MySQL descartável e navegador aprovados. A migration `20261201000001_waive_consultation_in_treatment_continuations` recalculou a documentação dos ciclos ativos elegíveis após backup do banco Realmed. Sem correções de agenda em execução na troca. Apenas `realmed-api` reiniciou (0 → 1), com 23 processos preservados. Rollback de código `20261130-182800`. Log `shared/publication-20261201-110000.log`.

## Anexos do Novo Tratamento — 30/11/2026

Release `20261130-182800` sobre `20261130-181500`. **Novo Tratamento → Anexos** aceita PDF, JPG e PNG, até 20 arquivos e 10 MB no total. O Realmed salva os originais junto com o tratamento e permite abri-los em **Recepção → Anexos do cadastro**. O envio ao Stenci aguarda o HAR de upload.

Publicação isolada em sete arquivos de origem, além do build. TypeScript, 339 testes do backend em produção e testes de upload, download e rollback em MySQL descartável aprovados. Novo Tratamento publicado conferido com APIs simuladas em 390 e 1280 px, e abertura pela Recepção validada no navegador. Assets `NewTreatment-BOE_6IwJ.js` e `GuideDetail-CP1f2UJJ.js` conferidos por HTTPS e SHA-256. API saudável e formulário anônimo retorna 401. Sem migrations nem correções de agenda em execução na troca. Somente `realmed-api` reiniciou (58 → 59), com 23 processos preservados. Rollback de código `20261130-181500`. Log `shared/publication-20261130-182800.log`.

## Gestão de eventos e checkbox de indicação — 30/11/2026

Release `20261130-181500` sobre `20261130-173000`. **Eventos → Gestão de eventos** abre com o seletor vazio. Ao escolher um evento do catálogo, aparecem seus dados, totais e confirmações. O checkbox **Tratamento por indicação** mede 20 × 20 px em **Novo Tratamento** e na aba **Recepção**.

Publicação isolada em oito arquivos de origem, além do build. TypeScript, 339 testes de backend no servidor e integração MySQL descartável aprovados. Interface publicada conferida com dados simulados e assets `EventManagement-7BkEe92K.js`, `NewTreatment-DGUf34lx.js` e `GuideDetail-DKWEb_sO.js` verificados por HTTPS e SHA-256. API saudável, catálogo anônimo retorna 401 e nenhuma migration pendente. Sem correção de agenda em execução na troca. Apenas `realmed-api` reiniciou (57 → 58), com 23 processos preservados. Rollback de código `20261130-173000`. Log `shared/publication-20261130-181500.log`.

## Exclusão de procedimentos por convênio — 30/11/2026

Release `20261130-173000` sobre `20261130-172000`. A aba **Procedimentos** de **Cadastros → Convênios** tem lixeira e confirmação para excluir o vínculo selecionado. A operação exige permissão de exclusão em Procedimentos, desativa as substituições desse vínculo e conserva o procedimento no catálogo geral. Quando há valores de repasse cadastrados, a API preserva o vínculo financeiro e orienta desativar o procedimento.

Build e TypeScript aprovados, 339 testes do backend no servidor e teste de integração MySQL descartável com escopo por convênio, permissões e proteção dos repasses. Interface publicada validada em 390 e 1280 px com exclusão simulada. Asset `CatalogView-lt-pPtkK.js` verificado por HTTPS, API saudável e rota anônima 401 com identificadores inválidos. Sem migrações e sem correção de agenda em execução na troca. Só `realmed-api` reiniciou (56 → 57), outros 23 processos preservados. Rollback de código `20261130-172000`. Log `shared/publication-20261130-173000.log`.

## Confirmação de novo tratamento com ciclo em aberto — 30/11/2026

Release `20261130-172000` sobre `20261130-171000`. Ao salvar um novo tratamento para paciente com ciclo aguardando ou em andamento, a tela pergunta **Tem certeza?**. **Sim, criar novo tratamento** cria um ciclo independente. **Não, abrir tratamento existente** abre o ciclo em aberto de maior ID. A API serializa a criação por paciente e confirma o mesmo ID antes de gravar. Tratamentos concluídos, faturados, entregues ou arquivados ficam fora da verificação. A regra de continuidade anterior ao Realmed permanece aplicável.

Build e TypeScript aprovados, 339 testes do backend no servidor, integração em MySQL descartável para concorrência e confirmação desatualizada, e ambos os caminhos na interface publicada em 390 e 1280 px com chamadas simuladas. Asset `NewTreatment-D23JcAVY.js` conferido por HTTPS. Sem migrações, somente `realmed-api` reiniciou (55 → 56), outros 23 processos preservados e nenhuma correção de agenda em execução na troca. Rollback de código `20261130-171000`. Log `shared/publication-20261130-172000.log`.

## Indicação no Novo Tratamento — 30/11/2026

Release `20261130-171000` sobre `20261130-163000`. **Novo Tratamento** permite marcar **Tratamento por indicação** e selecionar um fisioterapeuta ativo. A API persiste e audita a indicação na criação, e o valor fica acessível na Recepção e nas continuações. A lista de profissionais exige acesso de criação em Gestão de Tratamentos.

Build e TypeScript aprovados. A integração com MySQL descartável verificou criação, validação, histórico e herança. O formulário publicado passou em 390 e 1280 px com APIs simuladas. Asset `NewTreatment-C1Ln5YHp.js` conferido por HTTPS. Site e API saudáveis, rota anônima 401 e nenhuma migração pendente. Só `realmed-api` reiniciou (54 → 55), com 23 outros processos preservados e nenhuma correção de agenda em execução na troca. Rollback de código `20261130-163000`. Log `shared/publication-20261130-171000.log`.

## Repasses aos fisioterapeutas — 30/11/2026

Release `20261130-163000` sobre `20261130-153100`, que já incorporava a paginação estática da Auditoria. Inclui valores por procedimento e vigência nos convênios, indicação na Recepção com herança na continuação, e relatório em **Financeiro → Repasses**. O principal vai para quem atendeu e o **Adicional Indicação** para quem indicou. Origem inicial **Atendimento**. Regras em `docs/REPASSES_FISIOTERAPEUTAS.md`.

Build/TypeScript, 339 testes de backend no servidor e interface publicada conferida em duas larguras com dados simulados. Consulta do relatório em produção validada em transação somente leitura. Site e API saudáveis por HTTPS, asset `FinancialTransfers-C_ZJ1fKG.js` conferido e novas rotas retornaram 401 sem autenticação. Nenhum valor de convênio havia sido cadastrado no momento da conferência.

Migration aditiva `20261130000002_financial_transfers` aplicada após o backup `shared/backups/realmed-2026-11-30T19-27-00-880Z.sql`. Sem correção de agenda em andamento na troca. Somente `realmed-api` reiniciou (53 → 54), com os outros 23 processos preservados. Rollback de código em `20261130-153100` com o esquema aditivo preservado. Dependências em `shared/backend-dependencies/ec06ae471657ce1ff56a69a3a1da2a52bd74a556af1c1ce4745c79649f6c19ba/node_modules`. Log em `shared/publication-20261130-163000.log`.

## Paginação da Auditoria da Agenda — 30/11/2026

Publicação estática `20261130-154500` sobre `20261130-153100`. A Auditoria mede as linhas ao alternar de aba e reaproveita a capacidade calculada nas consultas paginadas. A versão inclui três arquivos de interface e um teste de regressão, além do build. Build, TypeScript e testes de paginação da Auditoria e da Gestão de Tratamentos aprovados. Asset `AgendaAudit-D1dNS_4R.js` conferido por HTTPS, API saudável com o PID `43936` preservado. Backup do índice e dos quatro arquivos em `shared/reception-pagination-20261130-154500/original`. Log em `shared/publication-20261130-154500.log`.

## Retomada da correção automática interrompida — 30/11/2026

Release `20261130-153100` sobre `20261130-151100`. O resumo consulta a tentativa anterior em modo leitura. **Corrigir** reconcilia a tentativa com a série e o calendário vigentes, preserva os agendamentos já confirmados e aplica apenas o saldo que ainda cabe em vagas normais. Divergências aparecem com o motivo. Os encaixes continuam como alerta.

Publicação isolada em 12 arquivos de origem, além do build. Aprovados 339 testes no servidor, cobertura de retomada em MySQL descartável com Stenci simulado e navegador em 390 e 1280 px. API saudável, asset `AgendaAudit-BaL2uGj3.js` conferido por HTTPS e consulta anônima ao lote com retorno 401. Nenhum clique em **Corrigir** nem gravação de agenda na validação de produção. Ambiente e limite de 640 MiB preservados, sem migrations ou correções ativas na troca. Só `realmed-api` reiniciou (51 → 52), com outros 23 processos preservados. Rollback `20261130-151100`, dependências em `20261109-153438/backend/node_modules` e log `shared/publication-20261130-153100.log`.

## Botões Corrigir da Auditoria — 30/11/2026

Release `20261130-151100` sobre `20261130-145300`. Os botões **Corrigir** da lista e do rodapé do resumo acionam a mesma validação ao vivo. O resultado informa o motivo de eventual bloqueio. Fechar o resumo mantém a seleção enquanto a série estiver na fila.

Publicação isolada em cinco arquivos de origem, além do build. Validados 338 testes no servidor, MySQL descartável com Stenci simulado e navegador em 390 e 1280 px. Asset `AgendaAudit-DkdoQfJA.js` conferido por HTTPS e consulta anônima ao lote com retorno 401. Nenhuma reposição real durante a verificação. Ambiente e limite de 640 MiB preservados, sem migrations, sem correção ativa no momento da troca e com os outros 23 processos preservados. Rollback `20261130-145300`, dependências em `20261109-153438/backend/node_modules` e log `shared/publication-20261130-151100.log`.

## Recibos da correção automática e limite de memória — 30/11/2026

Release `20261130-145300` sobre `20261130-131342`. A Auditoria distingue vagas planejadas dos agendamentos confirmados pelo Stenci. Se a API reiniciar durante um lote, o resultado preserva os recibos já gravados e indica os horários ainda pendentes de conferência. A consulta do resultado não dispara nova gravação.

O PM2 reiniciou a API Realmed por memória às 14h16min54s, um segundo após o início da segunda reposição em um lote de duas. O limite `max_memory_restart` passou de 384 MiB para 640 MiB somente em `realmed-api`. Antes da mudança, o contêiner usava cerca de 4,4 GiB de seu limite de 10 GiB, com aproximadamente 60 MiB de heap JavaScript ocupado na API no instante medido.

Build e TypeScript da versão isolada, 338 testes no servidor, integração com MySQL descartável e Stenci simulado e navegador em 390 e 1280 px. HTTPS saudável, asset `AgendaAudit-C3Q4JStB.js` conferido e consulta anônima ao lote retorna 401. A leitura em produção confirmou o lote interrompido com uma reposição confirmada e uma pendente. Nenhuma correção real foi disparada na homologação. Sem migrations, mudanças no Nginx ou no ambiente compartilhado. A troca planejada reiniciou somente `realmed-api` (48 → 49), com os outros 23 processos preservados. Rollback `20261130-131342`, dependências em `20261109-153438/backend/node_modules` e log `shared/publication-20261130-145300.log`.

Após a troca, sete amostras em três minutos confirmaram o mesmo processo ativo, HTTPS saudável e zero reinícios adicionais. O pico da API foi de 396 MiB, com 386 MiB na leitura final. O contador de falhas de memória do contêiner permaneceu em zero.

## Pendências de atendimentos finalizados — 30/11/2026

Release `20261130-131342` sobre a base ativa `20261130-125542`. Somente os 12 arquivos do ajuste de Recepção e seus assets foram sobrepostos. A aba **Finalizados com pendências** compara os códigos registrados com os vínculos ativos em **Cadastros → Convênios → Procedimentos** e separa procedimento ausente, código fora do cadastro, cobertura incompleta e evolução sem vínculo confirmado. A correção automática usa a réplica nativa com procedimentos e confere a independência financeira do novo agendamento. Encaixes seguem como alerta.

Build/TypeScript, 338 testes no servidor, integração com MySQL descartável e Stenci simulado, testes de navegador em 390 e 1280 px. HTTP saudável, asset `AgendaAudit-CRD4F1gJ.js` conferido e nova consulta anônima 401. Sem migrations nem mudanças de configuração. Somente `realmed-api` reiniciada (32 → 33); outros 23 processos preservados. Nenhum agendamento real foi criado ou alterado durante a verificação. Rollback `20261130-125542`, dependências em `20261109-153438/backend/node_modules` e log `shared/publication-20261130-131342.log`.

Após atualizar a coleta de 30/11, a leitura agregada em transação somente leitura confirmou a lista de procedimentos disponível para os 92 finalizados do recorte, 28 convênios com códigos ativos e 69 atendimentos com pendências. Foram observados 39 com código fora do cadastro, 51 com evolução sem vínculo confirmado e 2 sem procedimentos. As categorias podem se sobrepor.

## Correção automática da Recepção — 30/11/2026

Release `20261130-125022`, isolada sobre `20261130-122918` com o ajuste estático `20261130-124147` incorporado. A correção automática usa apenas a regra da agenda Stenci para a meta de dez sessões. A existência, o estado e a quantidade autorizada da guia ficam na conferência manual. Propostas automáticas geradas pela regra anterior precisam ser refeitas. Encaixes continuam somente como alerta.

Confirmados os nove arquivos de origem do ajuste, build/TypeScript, 336 testes no servidor e testes locais com MySQL descartável, Stenci simulado e navegador em 390 e 1280 px. Site e API saudáveis por HTTPS, asset `AgendaAudit-Ba0a3U54.js` verificado e revisão anônima 401. Nenhuma correção foi executada na homologação de produção. Ambiente preservado, sem migrations. Somente `realmed-api` reiniciado (16 → 17), com outros 23 processos inalterados. Rollback `20261130-122918`, incluindo o ajuste estático, dependências em `20261109-153438/backend/node_modules` e log em `shared/publication-20261130-125022.log`.

Ajuste estático `20261130-124147` sobre `20261130-122918`. **Corrigir** em uma série bloqueada abre o resumo com o motivo. Quando existe vínculo de guia para conferir, o resumo oferece um atalho para o formulário existente em Conferir séries e guias. Clique direto em uma série elegível continua disparando a correção. Build/TypeScript, testes simulados em 390 e 1280 px, asset `AgendaAudit-DY2jrL2w.js` e saúde HTTPS conferidos. PID da API preservado durante a troca estática. Backup do índice e dos dois arquivos de frontend em `shared/reception-feedback-20261130-124147/original`.

Release `20261130-122918`, isolada sobre `20261130-103732`. A linha apenas seleciona e o olho abre o resumo com o plano e a conferência ao vivo. **Corrigir** e **Corrigir todos** validam e aplicam diretamente séries com vagas normais para todo o saldo. Possíveis encaixes aparecem somente como alerta para conferência. Regras em `docs/AUDITORIA_TRATAMENTOS.md`.

Conferidos os 12 arquivos de origem do ajuste, TypeScript/build e 336 testes no servidor. Interface validada localmente em celular e desktop, com MySQL descartável e Stenci simulado. Em produção, HTTPS e API saudáveis, revisão anônima 401 e asset `AgendaAudit-yjW3lCSb.js` idêntico ao build isolado. Nenhuma correção foi disparada na validação. Sem migrations ou mudanças de ambiente/Nginx. Somente `realmed-api` reiniciado (8 → 9), com outros 23 processos preservados. Rollback `20261130-103732`, dependências preservadas em `20261109-153438/backend/node_modules` e log em `shared/publication-20261130-122918.log`.

## Continuação de tratamento anterior ao Realmed — 27/11/2026

Release `20261127-152052`, baseada em `20261127-151659`. **Novo Tratamento** oferece o checkbox **Continuação de tratamento anterior ao uso do Realmed** para o caso em que o ciclo anterior não foi cadastrado no sistema. Marcado, o registro nasce como raiz de continuidade legada: Avaliação verde, acessível e somente leitura, mostrando a data anterior disponível e informando que não há ficha digital no Realmed. Nenhuma avaliação clínica vazia é criada.

Se o paciente já possui tratamento ativo no Realmed, a API recusa o atalho e orienta abrir o ciclo mais recente e usar **Gerar Continuação**. Esse fluxo já publicado continua preservando a sequência e o snapshot imutável da primeira avaliação. Recepção permanece a primeira etapa operacional; os três procedimentos e as guias configuradas para o convênio continuam obrigatórios. Não houve concessão automática, escrita clínica, criação de tratamento real ou alteração de agenda na validação/publicação.

Validação local e no servidor: 328 testes backend; build/TypeScript; teste HTTP/MySQL descartável das duas formas de continuidade; testes headless da tela e auditoria pós-publicação. Migration aditiva `20261127000006_legacy_treatment_continuation`, com zero registros marcados no momento da publicação e nenhuma migration pendente. Site/API 200; somente `realmed-api` reiniciado (30→31), outros 23 processos inalterados no intervalo; configuração preservada. Rollback de código `20261127-151659`; log em `shared/publication-20261127-152052.log`.

## Contatos de faltas e aviso de interrupção — publicados em 27/11/2026

Release `20261127-113250`, contrato 1.9.0; rollback de código `20261127-104100`. Retomada autorizada da integração com Recepção → Auditoria: retorno de envio/entrega/leitura/falha/resposta, linha do tempo e aba Contatos persistente mesmo sem horários futuros. Proposta CANCEL mostra texto e aceite do aviso; apenas cancelamento integral reconciliado habilita mensagem final, preservando histórico. Correção parcial/incerta e demais ações não enviam aviso de interrupção concluída.

Novos endpoints API: POST `/absence-cases/{caseToken}/contact-events` e POST `/patient-notifications/{eventId}/status`, com permissão independente e sem concessão automática. Endpoints antigos /contact e /response mantidos. Configurações → Atendimento WhatsApp possui URL/ativação/chave do webhook. Segredo cifrado, assinatura HMAC sobre timestamp/corpo bruto, HTTPS público com DNS fixado e sem redirects. Fila durável com identificação única por proposta, até oito tentativas progressivas, nova tentativa manual confirmada e revalidação de contexto. HTTP 2xx=recebido pela Omnvye; envio/entrega/leitura exigem recibos explícitos. URL/chave ainda serão fornecidas; configuração segue desativada e nenhuma mensagem real foi enviada.

Guia HTML, OpenAPI 3.1 (incluindo contrato webhooks) e Postman atualizados com 56 operações de API. Fluxograma separado: 13 páginas editáveis, 328 etapas, 101 decisões, 441 setas reais até o destino; geometria/XML/contrato conferidos, sem setas soltas ou cartões ausentes. Arquivo protegido e cópia da Área de Trabalho com SHA-256 `cf8b8b06cea991bb6b9047dba5267bb652b6b388927a15eae2a9cb75b8b8a9a1`, backup da versão anterior preservado.

318 testes backend no pacote isolado e servidor; integração MySQL descartável com Stenci/webhook simulados: eventos idempotentes/isolados, configuração com revisão, histórico após cancelamento, ausência de webhook, timeout com corpo/ID estáveis, recebimento versus entrega/leitura fora de ordem, resposta posterior e cancelamento parcial sem mensagem. Build/TypeScript, UI em desktop/tablet/celular, guard de rascunho, fluxo anterior da auditoria e central com sidebar/CSP aprovados. Nada escrito no Stenci nesta homologação.

Produção: contrato 1.9.0, callbacks desconhecidos 404 sem inserir dados, permissões/revogação imediatas, seis downloads autenticados 200 e hashes iguais ao fonte; anônimo redirecionado ao login. Conta temporária bloqueada com senha nova e zero concessões. Relatório da auditoria disponível, 520 pacientes no recorte observado, zero contatos fictícios ou avisos inseridos. Webhook desativado; aplicação das correções permaneceu ativada conforme publicação autorizada do outro chat. Ambiente inteiro e menu preservados. Somente realmed-api reiniciado (7→8); outros 23 processos com status/início/reinícios idênticos, todos online.

Migration aditiva `20261127000003_whatsapp_absence_contact_events.js`, quatro tabelas operacionais, aplicada após backup `shared/backups/realmed-2026-11-27T14-37-35-727Z.sql`. Rollback preserva recibos/configurações e não apaga histórico. Dependências idênticas vinculadas a `20261109-153438/backend/node_modules`, destino preservado. Log `shared/publication-20261127-113250.log`. Primeira tentativa parou numa trava herdada do script anterior, antes de criar release/migration; pacote corrigido a partir de deploy/release.sh canônico. Ao preparar nova publicação isolada, usar o script canônico e uma única trava da base atual, sem acumular travas fixas de releases anteriores.

Ler `docs/CONTATOS_FALTAS_E_AVISO_INTERRUPCAO.md`. Essa entrega não implementa liberação de faturamento/alta pelo aviso nem os contratos Stenci de transferência de série, encaixe ou despesas que continuam aguardando HAR.

## Integração WhatsApp 1.8.0 — publicada em 27/11/2026

Release `20261127-103214`, rollback de código `20261126-174625`. Publicados histórico espontâneo protegido por CPF/nascimento, opções de reposição pela série completa/padrão/cauda, retomada com pré-validação de destinos, reposição de bloqueio com o mesmo fisioterapeuta e conferência de futuros para pesquisa. Configurações → Atendimento WhatsApp lista todas as agendas Stenci com modalidade explícita por select e salvamento com revisão. Nenhuma classificação ou nova permissão foi concedida automaticamente.

Guia fixo protegido em `/docs`, menu lateral, OpenAPI/Postman com 54 operações; fluxo separado com 12 páginas, 299 etapas, 92 decisões e 403 setas completas. Atualizado `C:/Users/jader/Desktop/Realmed.drawio` com backup. Hash do arquivo `a35cd25141c7f08a5908cfe902376df2d47c89cf7ce70a45dccedcae8350e740`.

308 testes backend locais no pacote isolado e no servidor; integração HTTP/MySQL descartável; UI em desktop/tablet/celular com conflito de salvamento e rascunho preservado; documentos com login/sidebar/download/CSP. HAR de replicação confirmou três reposições 10→13; HAR de duas abas continua demonstrando colisão do Stenci corretamente recusada pela reconciliação. Não alegar exclusividade atômica do fornecedor nem teste integrado do transporte WhatsApp.

HTTPS: API/site saudáveis, contrato 1.8.0, capacidades, validação, contexto obrigatório, revogação imediata e seis downloads autenticados 200 com hashes idênticos. Conta temporária encerrada bloqueada com senha nova e zero concessões. Configurações preservadas: faltas 3/48h, conversão 7 dias, três unidades com endereço, três agendas de avaliação, uma conta API real ativa com 47 concessões, zero modalidades preenchidas automaticamente. Sem mensagens ou escritas clínicas nesses testes.

Pacote gerado a partir da versão publicada e allowlist desta integração: auditoria do outro chat e suas migrations excluídas, preservando seu arquivo de trabalho. Conferência final: somente realmed-api reiniciado; outros 23 processos mantiveram status, início e contagem de reinícios, todos online. Consulta real Stenci retornou 17 agendas em três locais, sem alteração da grade. Sem migrations novas ou mudança no Nginx. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`; preservar esse destino. Log `shared/publication-20261127-103214.log`.

A integração dos contatos com a auditoria de faltas e a ação de pausa/faturamento foram adiadas explicitamente. Transferência para outro fisio preservando série, reposição como encaixe e replicação com despesas continuam bloqueadas até HAR específico, com limites expressos na documentação e nas capacidades. Não substituí-las por cópia avulsa.

# Implantação Realmed

## Auditoria da Recepção em conferência — 27/11/2026

Release `20261127-120300`: filtros **Data inicial / Data final**, restauração do período padrão e aba **Atendimentos** com os status coletados no intervalo, inclusive de pacientes sem agenda ativa. Datas históricas ainda sem coleta podem ser enfileiradas pela barra de ações. Build, 321 testes no servidor, MySQL descartável e navegador simulado passaram. A consulta somente leitura de 24 a 26/11 confirmou cobertura 3/3, 1.009 atendimentos e paginação dentro das datas, com zero operações de correção. HTTPS saudável, histórico exige login, sem migrations, ambiente preservado e somente `realmed-api` reiniciada (10 → 11). Rollback `20261127-115300`.

Release `20261127-115300`: a Auditoria contabiliza como faltas horários de data anterior ainda agendados ou confirmados e sem chegada registrada, sem gravar esse status automaticamente no Stenci. O modal de saldo mostra o histórico, aceita proposta em lote para ajustar status e permite propor reposições com saldo recalculado. Reposição de origem provisória preserva o status original. A conferência financeira das séries com despesas foi preservada. Build, 320 testes no servidor, MySQL descartável e navegador simulado passaram. Leitura de produção confirmou cobertura completa, 421 horários passados contabilizados como faltas, 125 alertas de saldo com essa classificação, zero propostas e zero operações. HTTPS saudável, novo histórico exige login, ambiente preservado e sem migrations; só `realmed-api` reiniciada (9 → 10). Rollback `20261127-114200`.

Release `20261127-114200`: em Faltas consecutivas, séries identificadas podem ser canceladas pela recepção sem confirmação prévia do paciente, com motivo, aviso **Tem certeza?** e aceite explícito. Uma resposta de continuidade continua bloqueando esse cancelamento. A decisão manual fora dos critérios de contato não gera aviso automático. Build, 318 testes backend, MySQL descartável e navegador simulado aprovados. Leitura de produção encontrou 17 casos com a opção liberada sem envio registrado, zero propostas e zero operações. Nenhum cancelamento ou envio foi executado para verificar. HTTPS e API saudáveis, sem migrations, configuração preservada e somente `realmed-api` reiniciada (8 → 9). Rollback de código `20261127-113250`.

Ativação autorizada `20261127-112100` sobre a release `20261127-104100`: configurado somente `STENCI_RECEPTION_AUDIT_APPLY_ENABLED=true`, disponibilizando **Aceitar e aplicar** para usuários com edição após a revisão da proposta. Reiniciada apenas `realmed-api` (6 → 7), demais processos preservados. Sem publicação de arquivos paralelos. Verificação por leitura do serviço confirmou cobertura completa do recorte, flag ativa, 520 pacientes, zero propostas e zero operações. Nenhum comando de correção foi enviado ao Stenci. Backup privado e dados de verificação em `shared/reception-enable-20261127-112100`.

Menu `20261127-111300`: Atendimento WhatsApp movido para Recepção, com expansão do grupo ao acessar diretamente `/atendimento-whatsapp`. Endereço, permissões e rotinas preservados. Build/TypeScript e navegação simulada entre Auditoria e Atendimento WhatsApp conferidos. Publicação estática na release `20261127-104100`, asset `index-DqdpIsaJ.js`, API mantida no mesmo processo. Backup em `shared/reception-menu-20261127-111300`.

Ajuste visual `20261127-104600` sobre a release `20261127-104100`: removido apenas o aviso de correções desabilitadas no cabeçalho, com bloqueio de aceite preservado. Build/TypeScript aprovados. Publicação estática por troca atômica do índice, asset `AgendaAudit-DVgbkRqg.js`, sem reiniciar a API, alterar agendamentos ou interromper a coleta. Backup de índice e fonte em `shared/reception-ui-20261127-104600`.

Release `20261127-104100`, asset `AgendaAudit-D_RGyQMN.js`. Publicação isolada sobre os arquivos exatos da release `20261127-103214` com a nova tela Recepção → Auditoria, permissões independentes, coletor diário, leitura da agenda do Stenci e prévias de correção. A aplicação fica bloqueada na API e desabilitada na tela por padrão. A variável `STENCI_RECEPTION_AUDIT_APPLY_ENABLED` não foi configurada. A verificação é exclusivamente de leitura e não chama a prévia ou o aceite em produção.

315 testes aprovados na release. A única migration pendente, `20261127000002_reception_agenda_audit.js`, foi aplicada após o backup `shared/backups/realmed-2026-11-27T13-41-46-655Z.sql`. HTTPS da tela e do asset 200, API saudável e consulta anônima à auditoria 401. Ambiente e Nginx do Realmed preservados, apenas `realmed-api` reiniciado (4 → 5), os demais 23 processos mantiveram estado/início/reinícios. Dependências resolvidas em `20261109-153438/backend/node_modules`. Rollback de código para `20261127-103214`, mantendo a migration aditiva e os snapshots. Log `shared/publication-20261127-104100.log`.

Verificação pelo serviço do relatório em transação somente leitura, `node deploy/verify-reception-agenda-production.cjs` na release ativa. A cobertura avançou de 6/90 para 11/90 datas futuras e de 5/121 para 10/121 de histórico (ambas incluem hoje), sem falhas na coleta observada. Na segunda leitura, 3.709 agendamentos, 512 pacientes ativos, 5 alertas de faltas, 13 de saldo e 183 de horários passados. Zero propostas e zero operações de correção. A coleta continua automaticamente. Nenhum agendamento ou status no Stenci foi alterado. Em teste local do handler publicado, o aceite confirmou 409 antes de acessar o banco ou Stenci com a opção de aplicação desligada.

## Fluxograma com linhas contínuas até o destino — 27/11/2026

Pedido atual substitui os círculos de retorno da revisão anterior. `deploy/route-continuous-flow.cjs` preserva posições, textos, regras, endpoints e decisões do modelo aprovado, e substitui os 71 retornos locais por setas completas. As 374 transições agora têm conexão real entre origem/destino, sem círculo de referência ou seta sem destino. Subfluxos entre abas usam processo predefinido com nome e link, em lugar de círculo com código. Formas convencionais e cartões API/dados preservados.

Roteamento ortogonal evita formas/cartões e compara três alternativas por página para reduzir cruzamentos e distância; novos retornos sem trechos colineares sobrepostos. Cruzamentos restantes usam salto de linha no arquivo nativo e separação visual nas prévias. Não se afirma ausência de todos os cruzamentos. Verificação XML de todas as conexões, decisões e cartões, comparação de posições/conteúdo com a revisão anterior e prévias visuais aprovadas. Sem alteração de lógica, dados, endpoints ou documentação fixa da API.

Gerar com `node deploy/route-continuous-flow.cjs`; conferir com `python deploy/verify-standard-drawio.py deliverables/whatsapp/linhas-continuas-2026-11-27`. A entrada é a geometria da revisão anterior em `deliverables/whatsapp/padrao-2026-11-26/modelo-completo.json`. Artefatos/prévias em `deliverables/whatsapp/linhas-continuas-2026-11-27`. Cópia final em `backend/integration-docs/fluxo-whatsapp-realmed.drawio` e na Área de Trabalho, com backup da versão anterior. SHA-256 `bb83424e5eeb752639c8526d33c21be653c8056935c1cc3e00a9c48c5913ca65`.

Publicado após o usuário desbloquear a chave no Pageant: somente o arquivo protegido da release `20261126-174625`, com troca atômica, SHA-256 idêntico ao local e backup em `shared/fluxo-whatsapp-before-continuous-20261127-122154.drawio`. Download sem sessão continua redirecionando 303 ao login; API saudável. Todos os 24 processos mantiveram situação, contador de reinícios e horário de início antes/depois. Nenhum build, migration, configuração, dado clínico ou reinício de aplicação nesta atualização.

## Fluxograma com formas convencionais e revisão de cenários — 26/11/2026

O download protegido `backend/integration-docs/fluxo-whatsapp-realmed.drawio` usa agora o modelo `deploy/whatsapp-standard-model.cjs`: índice + onze rotinas, 283 etapas, 85 decisões e 374 transições. ConectaMed forneceu somente a referência visual. Decisões são losangos nativos, conversas são paralelogramos, início/fim são cápsulas, ações são azuis, recepção é coral e retornos têm círculos pareados com código. Os cartões de endpoint/dados ficam ao lado das etapas. Rotinas percorrem todos os itens; respostas assíncronas têm entrada própria; silêncio, recusa, nova preferência, conflito, revisão humana e recuperação têm destinos explícitos.

Revisão incorpora data opcional/padrão nas faltas, pesquisa e feriados, parâmetros salvos de faltas/prazo, recomendação 1–10, mudança de status na própria reposição e distinção de capacidades ainda indisponíveis. Padrão/cauda automáticos, encerramento por silêncio, conferência completa de futuros e transferência preservando série continuam identificados como pendências; o desenho não os habilita.

Gerar pelo `node deploy/render-standard-flow.cjs`; validar com `node deploy/verify-standard-flow.cjs` e `python deploy/verify-standard-drawio.py`. Artefatos e prévias ficam em `deliverables/whatsapp/padrao-2026-11-26`. Não substituir essa revisão pelos geradores históricos de cartões. Verificações: todas as transições representadas, nenhuma seta solta, nenhuma etapa inacessível, endpoints conferidos no catálogo/router e ausência de colisões entre unidades/setas/formas/cartões; prévias inspecionadas visualmente. Original da Área de Trabalho preservado em backup antes da substituição de `Realmed.drawio`.

Atualização somente do arquivo no diretório privado da release `20261126-174625`, com backup, troca atômica e conferência SHA-256 `95ae729312e18974dc1309bc95837236d355a48751673f17e2c1446aec569858`. Nenhum build, migration, configuração, dado clínico ou reinício de aplicação. Proteção do download e saúde da API conferidas; serviços comparados antes/depois da troca.

## Central /docs com acesso API no padrão de referência — 26/11/2026

Release `20261126-174625`, contrato de APIs 1.7.0 preservado, frontend `index-a3iS4Auz.js`. Referência ConectaMed consultada somente em leitura no projeto indicado pelo usuário; nenhuma alteração ou publicação naquele projeto. Realmed oferece https://realmed.qyvia.com.br/docs/ com login próprio de conta API ativa, catálogo de materiais, guia com menu lateral e retorno à central, OpenAPI/Postman e fluxogramas em material separado. Conteúdo/contas/endpoints continuam exclusivos da Realmed. URLs anteriores dos documentos preservadas, agora protegidas.

Materiais movidos de frontend/public/docs para backend/integration-docs; build sem dist/docs, allowlist de seis arquivos e nenhum bypass estático. Sessão de uma hora em cookie HttpOnly/Secure/SameSite=Lax, token opaco guardado somente por hash no servidor, sem JWT/credencial em localStorage. Revalidação de tipo/status/perfil/senha em cada leitura/download; limite de tentativas compartilhado com login API, Origin protegido, no-store/noindex e CSP com hashes. Acesso à documentação não concede endpoints nem módulos internos. APIs e regras de negócio não foram alteradas. Geradores/verificadores atualizados ao diretório privado; guia atualiza o índice automaticamente. Ver docs/PORTAL_DOCUMENTACAO.md.

Validação: build/TypeScript, 301 testes backend locais/no servidor; testes de sessão, downloads, origem, traversal, redirecionamento, troca de senha, bloqueio, TTL, saída e orçamento compartilhado de tentativas. Conferência visual isolada em desktop/celular com login, catálogo, sidebar, download e saída, sem violações de CSP; capturas em .deployment/docs-center-1366.png e docs-center-390.png.

Produção HTTPS: /docs 308; documentos anônimos 303 para login; login API 303 e todos os seis materiais autenticados 200 com hashes idênticos ao fonte. Saída e bloqueio invalidaram sessão, origem externa recusada 403, aliases públicos não expuseram os guias. Conta de teste sem concessões operacionais leu documentos e permaneceu 403 ao chamar endpoint API sem grant; encerrada bloqueada, senha nova e zero concessões. Sem escrita clínica, mensagem externa ou alteração de contas reais. Site/API saudáveis, zero migrations pendentes e nenhum ajuste de dados/configurações clínicas.

Somente realmed-api reiniciado (11→12); outros 23 processos online com contadores/inícios idênticos antes/depois. Alterado apenas /etc/nginx/sites-available/realmed na aplicação para encaminhar /docs ao backend; configuração Nginx validada e recarregada, sem alteração de blocos de outros sistemas ou do proxy externo. Backup em shared/application.nginx.before-20261126-174625; release.sh guarda/valida configuração e faz rollback de código/configuração em falha. Rollback anterior de código 20261126-173135: considerar o pareamento com o encaminhamento /docs, pois a versão anterior não possui o router protegido. Dependências idênticas preservadas em 20261109-153438/backend/node_modules. Sem migration nova; backup de banco anterior preservado. Log em shared/publication-20261126-174625.log.

## Pesquisa: data opcional D-1 e recomendação 1–10 — 26/11/2026

Release `20261126-173135`, contrato 1.7.0, frontend `index-a3iS4Auz.js`, tela `WhatsAppAutomation-BBMINwOV.js`. POST `/completion-batches` sem corpo/{} usa ontem em America/Sao_Paulo, calculado pelo servidor; date continua opcional para outro dia não futuro. Datas inválidas/futuras e campos adicionais são recusados explicitamente. A consulta enfileira a data necessária e mantém cobertura/critério de conclusão existentes; não habilita nova inferência de alta nem o refinamento pendente de todos os atendimentos futuros.

`wouldRecommend` de respostas novas é inteiro 1–10, conforme a escala solicitada pelo usuário; as demais quatro notas permanecem 1–5. Não aceita booleano, string, fração, zero ou valores fora da escala. JSONs antigos booleanos permanecem intactos; tela exibe Sim/Não como resposta anterior e notas novas como 9/10 etc. Pesquisa concluída não é sobrescrita. Repetição exata de um evento legado pode recuperar o resultado anterior, sem permitir booleanos em novas respostas. Não houve migration/conversão de pesquisas históricas nem concessão adicional a usuários.

Validação: 298 testes backend locais/no servidor, build/TypeScript, HTTP/MySQL descartável com corpo omitido/vazio, D-1 na virada de mês/ano e meia-noite de São Paulo, data explícita/invalidade/cobertura, notas 1/10, rejeição de booleanos, idempotência/conflito, preservação de respostas antigas e isolamento por conta. Teste visual isolado confirmou nota /10 e resposta antiga identificada. Documentação HTML/OpenAPI/Postman e cópias/ZIP da pasta autorizada atualizados; cartões/questão de pesquisa do fluxo ajustados apenas no texto, preservando decisões/geometria. Quatro downloads públicos responderam 200 e hashes iguais ao fonte; site/API saudáveis.

Produção: conta API temporária conferiu contractVersion 1.7.0, datas/corpo inválidos 422 e revogação 403; validador do código implantado confirmou nota 10 e recusa de booleano. Nenhum lote ou pesquisa real foi criado para o smoke; respostas positivas e D-1 foram verificados na integração descartável, sem fabricar conclusão em produção. Conta encerrada bloqueada, senha nova e zero concessões. Nenhuma escrita clínica ou mensagem externa. Zero migrations pendentes, backup anterior preservado em `shared/backups/realmed-2026-11-26T20-22-50-716Z.sql`.

Somente realmed-api reiniciado (10→11); demais 23 processos online com contadores/inícios idênticos antes/depois. Dependências idênticas preservadas em `20261109-153438/backend/node_modules`; rollback de código `20261126-172147`. Log em `shared/publication-20261126-173135.log`.

## Quantidade de faltas e prazo sem resposta nas Configurações — 26/11/2026

Release `20261126-172147`, contrato 1.6.0, frontend `index-B-GKQ_ae.js`, configuração `WhatsAppSettings-D_rfjOfX.js`. Configurações → Atendimento WhatsApp → Faltas e retomada oferece quantidade consecutiva (1–30, inicial 3) e prazo do relatório sem resposta (1–720 horas, inicial 48). Salvamento administrativo mantém conversão/endereços, revisão/transação/auditoria e rascunho/guard existentes. Clientes administrativos anteriores que omitam os campos novos preservam seus valores. Nenhuma concessão de endpoint nova ou alteração de contas reais.

POST `/absence-batches` recebe somente date opcional: sem corpo ou `{}` usa hoje no relógio do servidor/São Paulo; aceita dia anterior e recusa data inválida/futura. Histórico definido pela Realmed a partir da coleta disponível, com cobertura completa obrigatória. Quantidade vem da configuração; minimumMisses/historyStart/rule externos retornam 422. GET `/absence-followups` usa prazo salvo desde o primeiro envio real, recebe somente paginação e recusa waitingHours externo. Confirmação de agenda permanece sem expiração; não habilita cancelamento automático por silêncio. Lotes/decisões antigos preservados, lote novo guarda settings_revision e revalida configuração sob lock antes de criar. Ver docs/FALTAS_WHATSAPP_CONFIGURACOES.md.

Validação: TypeScript/build, 297 testes backend locais/no servidor, integração HTTP/MySQL descartável com mínimo configurado alterando elegibilidade, corpo omitido/vazio, data anterior, conflitos/rollback de parâmetros inválidos, preservação de lotes, limite exato de horas, resposta removendo pendência e isolamento por conta. Interface isolada salvou/reabriu os campos novos e conferiu endereço, guard de saída e larguras tablet/celular. Guia HTML/OpenAPI/Postman e cópias/ZIP da Área de Trabalho atualizados. No fluxograma publicado, somente os textos dos cartões F02/F30 foram ajustados para usar parâmetros Realmed; todos os nós, decisões, ligações e geometrias foram preservados. Correção estática conferida por hash antes da troca atômica, sem novo reinício.

Smoke HTTPS de produção com conta API temporária: GET settings 200 com 3/48, followups usando prazo/revisão salvos, datas inválidas/futuras 422, parâmetros externos 422 e concessão revogada 403. Zero migrations pendentes, configuração real inalterada, nenhum lote real criado para o teste, nenhuma escrita clínica ou mensagem externa. Conta encerrada bloqueada, senha nova aleatória e zero concessões. Cenários positivos de criação/data padrão vieram do banco descartável, sem fabricar elegibilidade em produção. Quatro arquivos públicos 200 e hashes iguais ao fonte; site/API saudáveis.

Migration aditiva `20261126000004_whatsapp_absence_settings`, backup anterior `shared/backups/realmed-2026-11-26T20-22-50-716Z.sql`. Rollback de código `20261126-171147`, preservando novos campos/dados. Destino de dependências `20261109-153438/backend/node_modules` preservado com manifests idênticos. Somente realmed-api reiniciado (9→10 no par de snapshots desta publicação); outros 23 processos online, contadores/inícios idênticos antes/depois. Log em `shared/publication-20261126-172147.log`.

## Remarcação conduzida pela IA: esclarecimento do comando — 26/11/2026

Release `20261126-171147`, contrato 1.5.0 mantido. Corrigidos guia HTML, OpenAPI/Postman e documentação funcional: pedido à IA ou resposta à confirmação/lembrete aceita origem ainda scheduled/confirmed; uma chamada a `/appointments/{appointmentId}/replacements` com `sourceStatus=rescheduled`, destino aceito e `confirmed=true` faz a própria Realmed alterar o status e replicar no final da série. Não exigir alteração manual ou POST `/status` prévio. Exemplo do guia agora inclui sourceStatus. Na retomada após três faltas, `/response` registra CONTINUE_TREATMENT e `/book` repõe cada falta preservando missed. Diferenciado `/reschedule`, que muda o próprio registro e não equivale a Replicar. Recepção atende impossibilidades/limites reais, não toda intenção de remarcação obrigatoriamente.

Nenhum comportamento de execução, permissão ou capacidade nova foi habilitado; a transição já estava implementada. Seis testes existentes do conector confirmaram alteração de origem ativa, preservação de histórico, 10→13, reconciliação e recusas. Build/TypeScript e 297 testes backend passaram na publicação; nenhuma migration pendente. Documentos publicados e fluxo separado conferidos por hash/HTTP 200; site/API saudáveis. Cópias HTML/YAML/Postman e ZIP da pasta autorizada da Área de Trabalho atualizadas. Fluxograma não foi regenerado nesta revisão textual.

Somente realmed-api reiniciado (7→8); outros 23 processos online, com contadores/inícios idênticos antes/depois. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback de código `20261126-170542`. Sem paciente/agendamento alterado e sem envio de mensagens nos testes desta publicação. Log em `shared/publication-20261126-171147.log`.

## Feriados por período, unidade e dia do aviso — 26/11/2026

Release `20261126-170542`, contrato 1.5.0, frontend `index-BzrDD4sG.js`, tela `WhatsAppAutomation-wA0xKDQl.js`. Atendimento WhatsApp → Eventos oferece Feriado, Recesso e Férias coletivas com início/fim inclusivos, locais Stenci selecionados e antecedência. GET `/holiday-notifications` recebe somente `date` e `placeId` opcionais (dia do aviso de hoje/todas as unidades) e entrega diretamente pacientes/avisos. A data devida é início menos antecedência; não é janela de disparos repetidos. Critério por série/unidade explícita que abrange o fechamento, sem exigir sessão no dia exato; exclui fim anterior, início posterior e intervalo entre séries diferentes. Nenhuma mensagem ou escrita Stenci foi executada por esta funcionalidade.

Processamento de público pela coleta protegida e serializada, com cobertura de agenda e conferência do histórico/detalhes existentes. Preparação 202 com Retry-After; dados ambíguos/incompletos retornam 409/503, sem falsa lista vazia. Alterar revisão/situação invalida o público anterior. Nova permissão exata do endpoint, sem concessão a contas reais. GET `/holidays` legado preservado para metadados. Cadastros antigos não são ampliados automaticamente a todas as unidades. Detalhes em docs/FERIADOS_WHATSAPP.md.

Validação: TypeScript/build; 297 testes backend locais e no servidor; integração HTTP/MySQL descartável com seleção de unidades, sobreposição de séries, datas padrão, revisão/pausa, concorrência, ausência de contato, histórico incompleto e revogação; formulário isolado em tablet/celular com erro preservando preenchimento e edição posterior. Guia público com navegação lateral conferido no navegador interno. HTML/OpenAPI/Postman e fluxo separado retornaram 200 e hashes idênticos ao fonte; documentação e ZIP da API atualizados na pasta de testes autorizada da Área de Trabalho. O fluxograma não foi regenerado nesta correção de cadastro/API/documentação.

Smoke HTTPS de produção com conta API temporária: contractVersion 1.5.0, capacidade habilitada, consulta padrão 200/READY/zero avisos devidos no dia, data inválida 400, unidade desconhecida 404, parâmetro não aceito 400 e concessão revogada 403. Conta encerrada bloqueada, senha trocada e zero concessões. Nenhum público elegível de produção foi fabricado para demonstrar retorno positivo: os cenários positivos vieram da integração isolada. Zero migrations pendentes. As limitações anteriores de 48 horas, padrão semanal automático e pesquisa não foram alteradas.

Migration aditiva `20261126000003_whatsapp_holiday_audiences`, com backup anterior `shared/backups/realmed-2026-11-26T20-06-27-644Z.sql`. Rollback de código `20261126-163418`, preservando esquema/dados novos. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`; destino preservado. Somente `realmed-api` reiniciado (6→7); outros 23 processos online com contadores e inícios idênticos antes/depois. Site/API saudáveis; primeira tentativa do health check durante a inicialização recusou conexão e a seguinte confirmou saúde. Log em `shared/publication-20261126-170542.log`.

## Replicação da série e guia fixo da API — 26/11/2026

Release `20261126-163418`, contrato 1.4.1, frontend `index-KuHNbRMt.js`. Publicados POST `/appointments/{appointmentId}/replacements`, vínculo nativo via `/v1/multiple-appointments`, reconciliação de série/contador/origem e proteção transacional por ocorrência, incluindo recibos legados de cópia. A retomada utiliza a mesma replicação. Origem é revalidada imediatamente antes da escrita; configuração financeira não comprovada, transferência e encaixe seguem para recepção. Nada foi escrito no Stenci nesta publicação: o contrato positivo 10→13 vem do HAR e dos testes com provedor simulado, não de uma nova homologação positiva em produção.

Confirmados assumem somente hoje quando `days` é omitido; agendados mantêm hoje/amanhã. Estética (`AESTHETICS`) disponível para classificação explícita de agenda, sem alterar configurações reais. GET `/health` retorna contractVersion 1.4.1. GET `/capabilities` explicita os limites ainda não habilitados: padrão semanal automático, encerramento por 48 horas, conferência completa de futuros para pesquisa e notificações por local/data de fechamento.

Documentação fixa com menu lateral em `/docs/integracao-whatsapp.html`, separada do fluxograma; OpenAPI e Postman atualizados. O download `/docs/fluxo-whatsapp-realmed.drawio` contém o redesenho visual da versão fornecida pelo usuário: mapa geral + oito rotinas, 232 etapas e 293 transições preservadas, sem sobreposição de cartões/linhas. Foi uma alteração visual, não uma aprovação das regras futuras.

Validação: TypeScript/build, 284 testes backend locais e no servidor, integração HTTP/MySQL descartável de WhatsApp, proteção de permissão e contra reposição duplicada. Quatro arquivos públicos HTTP 200 e SHA-256 idênticos ao fonte; site/API saudáveis. Guia publicado conferido no navegador interno, incluindo navegação lateral para Reposição. Login HTTPS com conta API temporária confirmou versão, capacidades, períodos padrão, validações 422 e revogação 403; conta encerrada bloqueada, senha trocada e zero concessões. Sem mensagem externa nem alteração de pacientes/agenda no smoke test.

Somente `realmed-api` reiniciado (contador 5→6). Os outros 23 processos permaneceram online, sem mudança de contador ou horário de início na comparação antes/depois. Dependências idênticas reutilizadas de `20261109-153438/backend/node_modules`, destino preservado. Nenhuma migration nova nesta versão. Rollback de código preparado em `20261126-152352`, registrado em `shared/previous-release`; preservar endereços/configurações e histórico existentes. Publicação em `shared/publication-20261126-163418.log`. A primeira tentativa do health check ocorreu durante a inicialização e a seguinte confirmou a saúde, sem rollback.

## Homologação real e avaliação por unidade — 26/11/2026

Release final `20261126-152352`; anteriores desta rodada `20261126-150413` (três unidades) e `20261126-151247` (proposta/posição integral). Site/API e quatro downloads conferidos com hash idêntico ao fonte; 278 testes backend passaram no servidor e localmente, com integrações MySQL descartáveis de coleta/WhatsApp/avaliação e interfaces aprovadas. Zero migrations pendentes. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback imediato de código `20261126-151247`. Não reverter as configurações/endereços de unidade fornecidos pelo usuário no rollback de código. Sem novas migrations nesta rodada, backup anterior existente em `shared/backups/realmed-2026-11-26T17-30-24-623Z.sql`.

175 chamadas HTTPS reais cobriram os 46 endpoints de integração e login. Uma criação retornou BOOKING_PRICE_CHANGED inesperadamente; corrigida comparação para campos materiais da proposta e confirmado sucesso na repetição completa. Paciente fictício `6b0877163e471d3a0c417122`, avaliação `6b0877163e471d3a0c417114`, criados em 27/11 11:40–12:00 na agenda Avaliação/Matriz. Mesma chave recuperou os mesmos IDs, depois confirmou, retornou a scheduled, remarcou para 14:10–14:30 e cancelou. GET final confirmou patient_canceled. Nascimento incorreto foi recusado; nome confirmado após normalização de maiúsculas do Stenci. O cadastro fictício e o histórico cancelado foram preservados; não houve conclusão clínica/billing artificial.

Usuário forneceu os três endereços e autorizou explicitamente vaga real de avaliação com paciente fictício/cancelamento após teste. As três unidades foram configuradas e validadas no catálogo ao vivo com agendas existentes compatíveis com o serviço, sem mudar grade no Stenci: Avaliação/Matriz, Realmed - Hauer (Avaliação), Mariane Fernanda da Silva/Tatuquara. API exige placeId quando há múltiplas unidades e mantém a gravação no local escolhido.

Rotina D-1 encontrou falta de coleta futura: worker agora prepara hoje/amanhã, prioriza ambos e renova snapshots; consultas das listas enfileiram datas adicionais. Conferência final: 27/11 COMPLETE, 250 scheduled, endereços completos; uma lista vazia sem cobertura não é tratada como ausência de pacientes. GET atual do agendamento busca telefone no Stenci, conferido no paciente fictício, sem colocar nome/telefone nos recibos de escrita persistidos. Telefones locais ausentes devem ser supridos pela leitura atual, antes do envio.

Contas API temporárias 25–34 bloqueadas com senha nova aleatória e zero concessões; nenhuma conta real recebeu permissão. Os 23 processos externos estão online. Este deploy reiniciou exclusivamente realmed-api; ConectaMed backend/frontend tiveram reinícios independentes após a comparação de base, sem intervenção deste trabalho. Log Realmed 3150→4726 bytes, somente avisos de inicialização TensorFlow/depreciação; sem exceção nova. Configuração de evolução preservada CURRENT_SESSION/revisão 0.

Relatório local `.deployment/homologacao-whatsapp-realmed-2026-11-26.html`, resultados sem credenciais `.deployment/whatsapp-production-report.json`, cópias na pasta autorizada da Área de Trabalho. Não declarar homologação integral de faltas/pesquisa/bloqueio com pacientes/campanhas/conversão: faltam casos fictícios elegíveis e parametrizações, e os retornos 404/422 não substituem teste positivo. Mapeamento explícito de modalidades está sem configuração; revisar antes de envios específicos. Realmed não tem transporte WhatsApp de saída: envio/entrega/leitura não foram testados nem registrados ficticiamente.

Testes HTTPS reais na API de produção, sem mocks: login API, leituras/identificação/proposta, confirmação/retorno a scheduled/cancelamento/recusa de confirmação cancelada, remarcação 08:00→08:02 e restauração, conflito 08:20, bloqueio livre 08:04 e desbloqueio reconciliado, repetição de chave e conflito de corpo; revogação, troca de senha e bloqueio de conta de teste. Agendamento fictício `6b0852d03e471d3a0c326ff3` da agenda de teste `69f4e1a292dc34f25c973b65` restaurado ao estado e horário originais. Bloqueio temporário removido. Contas API exclusivas de teste encerradas com status blocked, senha aleatória nova e zero concessões. Relatório protegido no servidor, sem credenciais, em `shared/whatsapp-production-test-20261126/report.json`; o arquivo private-state não deve ser publicado/copied para o material público.

Endereço Matriz fornecido explicitamente pelo usuário salvo com revisão e auditoria, preservando outras configurações; catálogo confirmou endereço presente. Primeira combinação de preço consultada retornou BOOKING_PRICE_REVIEW. Não houve criação de paciente novo/agendamento de avaliação ou envio externo nesta etapa. Os fluxos com faltas, conclusão/pesquisa e campanhas sem registros de teste elegíveis receberam apenas consultas/erros protegidos — isso não comprova suas jornadas positivas em produção. Nenhum histórico clínico sintético foi inserido no cache para fabricar elegibilidade.

Preparação do contrato 1.4.0: Matriz/Hauer/Tatuquara, escolha placeId em availability/details, agendas/plano/endereço limitados à unidade escolhida e confirmação pública preservada como indisponível. Testes locais: 276 backend, HTTP/MySQL descartável de avaliação e WhatsApp, build e UI em desktop/celular. Publicação desta ampliação e configuração das demais unidades devem ser registradas quando efetivadas; endereços e seleção de agenda de teste/posição real de 20 minutos estão sendo esclarecidos com o usuário.

## APIs WhatsApp e contas API — publicadas em 26/11/2026

Release final `20261126-143622`, base `20261126-142942`. Publicação normal concluída com 273 testes no servidor; frontend/API e os quatro downloads públicos responderam 200, com hashes idênticos aos arquivos revisados. Interface publicada de usuários API e configuração de evolução testada em navegador isolado com respostas fictícias, sem criar contas/concessões ou alterar parâmetros reais. Migrations pendentes: zero; novas tabelas API confirmadas, com zero contas API e zero concessões iniciais. A configuração real de evolução permaneceu `CURRENT_SESSION`, revisão 0: o administrador pode habilitar a nova opção explicitamente.

O último ajuste trata paciente incluído durante a liberação do período: `/finalize` retorna 409, acrescenta casos novos e reabre origens ainda ocupadas para ajuda humana, preservando as evidências anteriores; `/patients` permite retomar o ciclo sem bloquear pacientes. Cenário aprovado no MySQL descartável, incluindo ausência de bloqueio, ausência de duplicação de caso e conclusão após conferência da remoção.

Backup anterior às migrations: `/qyvia/realmed/shared/backups/realmed-2026-11-26T17-30-24-623Z.sql`. Rollback imediato de código: `20261126-142942`; anterior a esta entrega: `20261123-173317`. Preservar migrations, configurações, permissões e destino de dependências `20261109-153438/backend/node_modules`. O deploy executou reinício exclusivamente de `realmed-api`; as 23 outras aplicações estão online. A comparação com o início observou reinícios independentes de `conectamed-frontend` às 17:20:53 e 17:36:00 UTC, fora das operações deste deploy (reinícios Realmed às 17:30:30 e 17:36:54 UTC); não afirmar que todos os contadores permaneceram iguais. Nenhuma intervenção foi feita nesse processo. Log de erro Realmed passou de 786 a 2362 bytes apenas com inicialização TensorFlow e avisos de depreciação de dependências; sem exceção operacional nova.

Entrega pública: `/docs/integracao-whatsapp.html`, `/docs/fluxo-whatsapp-realmed.drawio`, `/docs/whatsapp-realmed-openapi.yaml` e `/docs/realmed-whatsapp.postman_collection.json`. ZIP revisado também salvo na pasta de testes autorizada da Área de Trabalho, sem HAR ou credenciais. Nenhum agendamento Stenci foi alterado nesta publicação/homologação.

Tentativa `20261126-142201` interrompida nos testes, antes de migrations/troca de versão: dois testes HTTP de sessões Stenci herdavam ambiente/banco da instalação. Corrigidos com `.env` temporário e consulta de papel simulada explícita, sem mudar os bloqueios reais. A versão `20261123-173317` permaneceu saudável e ativa; nenhuma migration dessa tentativa foi aplicada.

Tentativa `20261126-142627` também parou antes de migrations/ativação. O carregador Knex ainda ignorava `DOTENV_CONFIG_PATH` ao executar a partir de backend e trocava a chave fictícia após carregar o middleware. Knex agora respeita o mesmo arquivo explícito de db.js; caminho padrão de produção preservado. A suíte completa executada de backend passou com 273 testes, e o teste HTTP verifica explicitamente o banco fictício `unused` para impedir consulta à instalação.

Contrato 1.3.0: guia HTML em `/docs/integracao-whatsapp.html`, OpenAPI/Postman e draw.io com 232 etapas, 59 decisões e cartão de endpoints/dados em cada etapa. Todas as rotinas são consultadas pelo consumidor, inclusive campanhas; transporte de webhook de saída aposentado. Conta LOCAL do tipo API usa login normal, audiência JWT exclusiva e duas horas; concessão explícita por endpoint, revalidação em cada chamada, bloqueio/revogação imediatos e senha nova invalidando tokens. Sem acesso interno/fornecedor/fisio ou concessões a contas reais pela migration.

Inclui consulta de vagas para remarcação na agenda/profissional/plano da origem, guardas para origem ativa e colisão com encaixe de duração zero, além das alterações anteriores autorizadas: configurações de WhatsApp e evolução fora do horário, portal fornecedor e demais ajustes já presentes. Portal público de avaliação continua com confirmação bloqueada.

Preparação aprovada: build/TypeScript, 273 testes backend, MySQL descartável de usuários/API, WhatsApp, estoque/fornecedor e fisioterapeuta/evolução; interface API em desktop/celular, parâmetros WhatsApp, controle de evolução e padrão compartilhado de telas. As 47 operações do OpenAPI e os cartões do fluxo estão conferidos. HAR de avaliação validado offline, sem nova alteração de agenda. Publicação pelo fluxo normal com backup, migrations aditivas, reuso das dependências idênticas e reinício exclusivo de realmed-api. Destino de dependências preservado: `20261109-153438/backend/node_modules`. Versão anterior observada: `20261123-173317`.

## Restrição configurável de evolução — 23/11/2026

Release `20261123-173317`, assets `PhysioEvolutionSettings-Bo70l1Iz.js`, `PhysioEvolutionSettings-njD3PVhe.css`, `PhysioMode-CoBTYFKw.js`, `PhysioAppointment-C0SKOwFC.js`, `physioAgenda-BRm1oB54.js` e `SettingsView-mZgu6_f9.js`: Configurações → Modo fisioterapeuta permite escolher **Apenas do horário atual**, **Horário atual e os colados nele**, **Do dia** ou **Sem restrição**. O padrão anterior foi preservado; sessões coladas são somente as imediatamente anterior/posterior, sem intervalo e na mesma agenda. A regra é aplicada e revalidada no backend, preservando autenticação, vínculo do fisioterapeuta, agendas autorizadas e o modo administrativo somente leitura.

Build/TypeScript, testes de navegador local/publicado, integrações de acesso compartilhado/evolução e 255 testes backend locais/no servidor aprovados. Backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T20-34-34-559Z.sql`; migration aditiva `20261123000005_physio_evolution_access_policy` aplicada. Site/API 200 e rota administrativa anônima 401. Somente `realmed-api` foi reiniciado; as demais aplicações permaneceram online. Dependências continuam vinculadas a `20261109-153438/backend/node_modules`. Rollback de código imediato: `20261123-171943`; a configuração e sua auditoria podem ser preservadas.

## Menu suspenso no novo pedido de compra — 23/11/2026

Release `20261123-171943`, assets `StockOperations-BZicdZMp.js`, `StockOperations-C0rLZkBu.css`, `TableActionToolbar-DQ3hYBJ9.js` e `TableActionToolbar-CYRS3l3F.css`: removido o modal intermediário com cards. O botão **+** abre diretamente um menu suspenso compacto com **Gerar automaticamente** e **Montar manualmente**; somente a opção escolhida abre o formulário correspondente. Regras de estoque mínimo e geração do PDF foram preservadas.

Build/TypeScript, teste visual local/publicado e 252 testes backend no servidor aprovados. Sem migration pendente ou alteração de saldos/pedidos. Frontend e API responderam 200. Somente `realmed-api` foi reiniciado; as demais aplicações permaneceram online. Rollback imediato: `20261123-151704`.

## Pedido de compra automático e PDF — 23/11/2026

Release `20261123-151704`, assets `StockOperations-CefldrZ-.js` e `StockOperations-Cg7XO2fS.css`: Novo pedido de compra oferece **Gerar automaticamente** como opção recomendada, com prévia dos produtos ativos em saldo igual ou abaixo do mínimo, e **Montar manualmente** para exceções. A geração preserva a regra `max(1, mínimo - saldo)`, cria somente rascunho editável e não movimenta estoque. A lista permite **Imprimir / salvar PDF** do pedido selecionado, com identificação, setor, solicitante, origem, situação, itens, saldo/mínimo de referência, totais e paginação A4.

Build/TypeScript, integração MySQL descartável de estoque, teste visual local/publicado e 252 testes backend locais/no servidor aprovados. O PDF foi renderizado e inspecionado em três páginas A4; a rota respeita permissão e setor e respondeu 401 sem autenticação. Site e API pública responderam 200. Sem migration pendente e sem alteração de saldos ou pedidos reais. Somente `realmed-api` foi reiniciado; as demais aplicações permaneceram online. Dependências idênticas continuam vinculadas à instalação registrada e devem ser preservadas. Rollback de código imediato: `20261123-144717`.

## Agenda e Encaixes na Auditoria — 23/11/2026

Release `20261123-144717`, assets `index-SfmycQf6.js` e `TreatmentAudit-BQjM6LMJ.js`: adicionada a aba **Agenda e Encaixes** na Auditoria. **Encaixe realizado** exige a evidência explícita `isSlot: true` e `isTemp: true` do Stenci, sem inferir encaixe apenas por horários repetidos. **Horário com mais de 6 pacientes** reutiliza as posições reais de `/v1/calendar` para delimitar a sessão e a lista completa de `/v1/calendar/attendances` para contar os pacientes; cancelados e remarcados não entram e um encaixe isolado não divide nem encurta a sessão. Corrigir mostra o plano manual com agenda, data, intervalo, quantidade e limite, sem alterar a agenda automaticamente.

Build/TypeScript, navegador local/publicado com APIs sintéticas e 250 testes backend locais/no servidor aprovados. Backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T17-48-39-738Z.sql`; migration `20261123000004_treatment_audit_schedule_capacity` aplicada e conferida com a coluna `is_fit_in` e a tabela de posições por agenda/dia. A coleta real de 23/11 concluiu 17 agendas e 369 atendimentos, gravou 17 referências de capacidade e encontrou oito registros explícitos de encaixe; após excluir estados cancelado/remarcado, a Auditoria gerou cinco alertas de encaixe e três de sessão acima de seis pacientes. Frontend/API 200, rota anônima 401 e teste público da Auditoria aprovados. Somente `realmed-api` foi reiniciado; as demais aplicações permaneceram online e com seus processos preservados. Dependências continuam vinculadas a `20261109-153438/backend/node_modules`. Rollback de código imediato: `20261123-143320`; o schema/cache compatível pode ser preservado.

## Histórico Stenci e aba Corrigidos na Auditoria — 23/11/2026

Release final `20261123-143320`, asset `TreatmentAudit-Cw6aCv00.js` (base `20261123-142222`): os alertas **Falta sem novo agendamento** e **Remarcação sem novo agendamento** passaram a ser reconciliados pelo histórico completo de agendamentos do paciente no Stenci. Uma reposição só corrige a pendência quando é um agendamento compatível criado depois do evento de falta/remarcação; horários que já existiam antes não são aceitos e cada novo agendamento corrige somente uma ocorrência. Quando a reposição é lançada depois, o item sai de Em Atendimento e aparece em **Corrigidos**, com as datas da ocorrência, da criação e do novo atendimento, agenda e profissional. Se a reposição deixar de estar ativa, a pendência volta a ficar aberta. Leituras em blocos de 30 pacientes priorizam sempre históricos ainda ausentes, e a interface informa enquanto houver ocorrências aguardando conferência.

Build/TypeScript, navegador local/publicado com APIs sintéticas e 248 testes backend locais/no servidor aprovados nas duas ativações. A conferência real agregada, sem expor pacientes, confirmou o avanço do cache de 30 para 60 históricos no segundo bloco; foram separados 116 alertas abertos e 29 corrigidos entre 1.236 ocorrências candidatas de 30 dias, e as demais permaneceram não classificadas até sua leitura. Backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T17-24-20-873Z.sql`; migration retomável `20261123000003_treatment_audit_appointment_history` aplicada e conferida com quatro colunas e os índices `PRIMARY`/`st_patient_history_collected`. Frontend/API 200, rota anônima 401 e asset público conferido. Somente `realmed-api` foi reiniciado; demais aplicações mantiveram processos e uptimes. Dependências preservadas em `20261109-153438/backend/node_modules`. Rollback imediato: `20261123-142222`; rollback anterior à funcionalidade: `20261123-135600`; o cache de leitura é compatível e pode ser preservado.

## Referências explícitas da remarcação — 23/11/2026

Release `20261123-135600`, asset `TreatmentAudit-HBjUoCaY.js`: o plano de correção de **Remarcação sem novo agendamento** passou a mostrar separadamente a agenda efetiva do atendimento no Stenci, o profissional de referência, a data e horário do atendimento remarcado e a data e horário em que a remarcação foi lançada. Quando o evento de remarcação não estiver disponível na auditoria do Stenci, a interface informa que ele não foi identificável, sem substituir pela data do atendimento.

Build/TypeScript, navegador local/publicado com dados sintéticos e 247 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/API 200, rota anônima 401 e asset público conferido. Somente `realmed-api` foi reiniciado; demais aplicações mantiveram processos e uptimes. Dependências preservadas em `20261109-153438/backend/node_modules`. Rollback imediato: `20261123-135116`.

## Correção assistida da remarcação — 23/11/2026

Release `20261123-135116`, asset `TreatmentAudit-C1-4V65n.js`: Corrigir em **Remarcação sem novo agendamento** consulta o histórico atual do paciente, identifica os dias/horário recorrentes e sugere a próxima data depois do fim da sequência conhecida. Vagas normais do mesmo profissional são listadas primeiro; quando não existe vaga compatível, o sistema oferece encaixe no horário habitual, sempre com confirmação explícita. A criação preserva o agendamento remarcado, revalida paciente/agenda/profissional/plano, usa idempotência e reconcilia o novo ID no calendário. Falta com aumento x/10 → x/11 permanece manual.

Build/TypeScript, navegador local/publicado com dados sintéticos e 247 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/API 200 e novas rotas anônimas 401. Somente `realmed-api` foi reiniciado; demais aplicações mantiveram processos e uptimes. Dependências preservadas em `20261109-153438/backend/node_modules`. Rollback imediato: `20261123-132124`.

## Pendências clicáveis no Dashboard de Auditoria — 23/11/2026

Release `20261123-132124`, asset `Dashboard-D785L7zM.js`: cards e títulos/classificações dos gráficos da aba Auditoria abrem ListDetailDialog com as pendências correspondentes, reutilizando os alertas da mesma resposta do resumo. Total, críticos, semana, tipo, etapa, usuário e agenda foram validados; a lista apresenta gravidade, etapa, paciente, alerta, responsável, agenda e data e preserva o período ao abrir a Auditoria completa. Agrupamentos da API incluem chave estável separada do rótulo.

Build/TypeScript, navegador local/publicado com dados sintéticos e 245 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/API 200, rota anônima 401. Somente `realmed-api` foi reiniciado; demais processos permaneceram online. Dependências preservadas em `20261109-153438/backend/node_modules`. Rollback imediato: `20261123-131126`.

## Autoria Stenci na Auditoria — 23/11/2026

Release `20261123-131126`, assets `TreatmentAudit-DdLF_Dvd.js` e `Dashboard-Bura5_3Y.js`: lista e modal Corrigir mostram usuário identificado pelo evento individual do agendamento, fundamento/horário e agenda de referência em campos separados. Dashboard possui gráficos distintos Por usuário responsável e Por agenda de referência. O contrato validado `GET /v1/appointments/:id` é somente leitura; o backend descarta paciente/contato/observações/conteúdo clínico e mantém somente eventos normalizados em cache. Omissões sem evento próprio são rotuladas pelo evento de origem, sem culpa presumida.

Build/TypeScript, navegador sintético e 245 testes backend aprovados localmente e no servidor. Backup `/qyvia/realmed/shared/backups/realmed-2026-11-23T16-12-44-472Z.sql`; migration `20261123000002_stenci_appointment_audit_cache` aplicada e sem pendências. Frontend/API 200, rota anônima 401 e assets públicos conferidos. Somente `realmed-api` reiniciado; demais processos permaneceram online. Dependências preservadas em `20261109-153438/backend/node_modules`. Rollback de código imediato: `20261123-122223`; schema compatível e cache preservável.

## Período da Auditoria — 23/11/2026

Release `20261123-122223`, assets `TreatmentAudit-BJggFxrS.js` e `Dashboard-S-TkLqAR.js`: lista, contagens das abas e indicadores de auditoria compartilham filtro inclusivo pela data do alerta/evidência, iniciando no dia atual do servidor em America/Sao_Paulo e aceitando até 366 dias. O Dashboard preserva o período ao abrir a lista. Build/TypeScript, navegador local/publicado com dados sintéticos e 243 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/saúde 200 e rota anônima 401. Somente `realmed-api` foi reiniciado; demais processos preservados. Rollback imediato: `20261123-120800`.

## Auditoria por etapas e correção assistida — 23/11/2026

Release `20261123-120800`, asset `TreatmentAudit-P7L4z-vl.js`: a tela Tratamentos → Auditoria ficou somente com a lista, organizada nas cinco abas operacionais do fluxo e com alertas restritos à etapa selecionada. Selecionar uma linha habilita Corrigir e abre um plano de ação que distingue assistência do Realmed, contato com convênio e operação manual no Stenci; nenhuma alteração externa ou conclusão de etapa é simulada. Build/TypeScript, navegador local e publicado com dados sintéticos e 242 testes backend locais/no servidor aprovados. Sem migration pendente; frontend/saúde 200 e rota anônima 401. Somente `realmed-api` foi reiniciado; os demais processos permaneceram online. Rollback imediato: `20261123-115322`.

## Auditoria de tratamentos — 23/11/2026

Release final `20261123-115322`, tela `/central-de-guias/auditoria`, assets `TreatmentAudit-OFP069TW.js` e `index-BUAKfWrl.js`. A primeira ativação `20261123-114741` aplicou após backup a migration `20261123000001_treatment_audit`, adicionando prazos recomendado/máximo por procedimento do convênio; a final não tinha migrations pendentes e restringiu alertas a evidências operacionais seguras. Backup: `/qyvia/realmed/shared/backups/realmed-2026-11-23T14-49-16-012Z.sql`.

Build/TypeScript e 240 testes backend aprovados localmente e nas duas publicações. Verificação final somente de leitura confirmou frontend/API 200, rota anônima 401, cálculo agregado com 426 alertas abertos sobre 54 dias coletados e zero migration pendente. Atendimento sem liberação exige exatamente um ciclo Realmed aberto e não liberado; avaliações fora da Gestão usam janela recente/futura. O snapshot não comprova usuário Stenci, e blocos completos de avaliação + 10 aguardam vínculo seguro atendimento/guia/série. Somente `realmed-api` foi reiniciado; aplicações admin, Clinya, ConectaMed e demais processos permaneceram online com seus uptimes/restarts preservados. Rollback de código imediato: `20261123-114741`; rollback anterior à entrega: `20261119-192118`; schema compatível e preservado. Regras em `docs/AUDITORIA_TRATAMENTOS.md` e registro em `docs/ALTERACOES_2026-11-23.md`.

## Contatos de pacientes removidos do modo fisioterapeuta — 19/11/2026

Release `20261119-192118`, asset `index-Di9GnGii.js`: telefone, celular, e-mail, endereço, WhatsApp e outros meios de contato são descartados no backend antes das respostas da agenda/busca/detalhe do modo fisioterapeuta e da visualização administrativa; a interface também não renderiza esses campos. Nome, CPF, nascimento e dados assistenciais mínimos permanecem. Build/TypeScript, 235 testes backend locais/no servidor, integração MySQL descartável e navegador local/publicado aprovados com contatos sintéticos; nenhum paciente real foi consultado ou alterado. Sem migration pendente; saúde interna e pública confirmada. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback de código `20261119-184415`.

## Evolução assinada do fisioterapeuta no Stenci e app do paciente — 19/11/2026

Release `20261119-184415`, asset `index-DnI_m7XW.js`: o questionário por toque finaliza uma nova evolução no Stenci somente após revisão e assina o texto no servidor com nome, CREFITO e UF do fisioterapeuta individual vinculado ao usuário Realmed, sem atribuir a evolução à conta Stenci compartilhada. O registro `finished` fica imutável; o Realmed conserva apenas o vínculo operacional e um snapshot final cifrado para consulta interna e no app individual do paciente. Rascunhos permanecem somente em memória. Build/TypeScript, 235 testes backend locais/no servidor e testes de navegador do fisio, app do paciente, agenda e visão administrativa aprovados, sem gravações em pacientes reais. Backup concluído antes da migration `20261119000001_physio_evolutions`, aplicada sem pendências; site e API 200. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback de código `20261119-145504`, preservando o schema e os snapshots finais já gravados. Registro em `docs/ALTERACOES_2026-11-19.md`.

## Agenda do fisio com pacientes além das posições-base — 19/11/2026

Release `20261119-145504`, asset `index-Bfab0pwm.js`: `/v1/calendar` permanece como fonte exclusiva dos limites das sessões e `/v1/calendar/attendances` completa todos os pacientes dentro da janela, inclusive encaixes e quantidade acima de seis, sem alterar os intervalos. Build/TypeScript, 233 testes backend locais/no servidor e interface local/publicada com APIs sintéticas aprovados. Site/API 200 e hashes ativos conferidos. A correção não criou migration; a publicação aplicou após backup a migration anterior pendente `20261117000001_whatsapp_automation`. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback de código `20261116-170823`, preservando o schema aplicado. Registro em `docs/ALTERACOES_2026-11-19.md`.

## Permissões e cascata confirmada — 16/11/2026

Release `20261116-170823`, asset `index-D6Ctopm8.js`: consultas auxiliares de Tratamentos/Modelos autorizadas pelo próprio módulo, 403 preserva tela/rascunho, matriz propõe dependências com consentimento para incluir/remover e API rejeita combinações incompletas. Nenhuma concessão silenciosa ou mudança de perfil real. Build/TypeScript, 226 testes backend locais/no servidor, integrações MySQL descartáveis de usuários/estoque, navegador com login real e 25 telas User, padrão compartilhado e interface publicada com APIs sintéticas aprovados. Sem migrations pendentes; hashes ativos e site/API saudáveis conferidos. Dependências continuam em `20261109-153438/backend/node_modules` com manifests idênticos, destino preservado; rollback `20261116-112111`. Evidências em `deploy/test-permissions-e2e.cjs` e log consolidado em `docs/ALTERACOES_2026-11-16.md`.

## Reserva de edição e relógio do PC — 16/11/2026

Release `20261116-112111`, asset `index-Dj6VBQ-K.js`: prazo da reserva calculado somente por horários do servidor, conferência após reconexão/visibilidade e botão Conferir edição enquanto a própria reserva está incerta. Preserva recuperação exclusiva da mesma conta e rascunhos em memória. Build/TypeScript, 226 testes backend locais/no servidor, integração MySQL descartável e regressões de reconexão/relógio/rascunho automático aprovados. Interface publicada com APIs simuladas, hash da rota ativa e site/API 200 conferidos; nenhuma migration. Dependências em `20261109-153438/backend/node_modules`, manifests idênticos, destino preservado; rollback `20261116-094955`. Registro em docs/ALTERACOES_2026-11-16.md.

## Texto original do aviso no convite — 16/11/2026

Release `20261116-094955`, asset `index-Co1VXYL8.js`: restaurados texto e ordem originais do aviso de acompanhante, mantendo card amarelo/dourado e maior legibilidade. Build/TypeScript, 226 testes backend e convite publicado em celular/desktop aprovados; confirmações de teste simuladas. Sem migrations, site/API 200. Dependências em `20261109-153438/backend/node_modules` preservadas; rollback `20261116-090850`. Resultado consolidado em docs/ALTERACOES_2026-11-16.md.


## Aviso de acompanhante no convite — 16/11/2026

Release `20261116-090850`, asset `index-BHLc6Eu9.js`: aviso do custo do acompanhante destacado em bloco âmbar, título maior/negrito e informação da participação custeada pela Realmed. Build/TypeScript, 226 testes backend no servidor e convite público conferido em 320/390 px e desktop com confirmações simuladas. Sem migrations ou registros fictícios; frontend/API 200. Dependências em `20261109-153438/backend/node_modules`, destino preservado; rollback `20261116-090329`. Registro em docs/ALTERACOES_2026-11-16.md.


## Visão administrativa do fisioterapeuta — 16/11/2026

Release final `20261116-090329`, asset `index-B36LR2X_.js`: Cadastros → Profissionais abre o app do tablet em nova aba, autenticado pela conta administrativa e sem limite de horário para consulta. Preserva login normal, escopo de agendas, token do administrador e bloqueio de gravações clínicas pendentes. Inicial `20261116-090125` aplicou a migration de auditoria após backup; final sem pendências. Build/TypeScript, 226 testes backend locais/no servidor, MySQL descartável, padrão compartilhado, regressão do horário normal e interface publicada com APIs sintéticas aprovados. Site/API 200, rota anônima 401, tabela/vínculo e hash ativo conferidos por leitura. Dependências em `20261109-153438/backend/node_modules`, manifests idênticos; preservar o destino. Rollback imediato `20261116-090125`, anterior à entrega `20261113-121311`; auditoria preservada. Log em docs/ALTERACOES_2026-11-16.md.


## Agendamento: agenda Avaliação e layout desktop — 13/11/2026

Release `20261113-121311`, asset `index-apI0ahvB.js`: formulário ampliado no desktop, celular preservado e prévia administrativa da grade salva. 225 testes backend, build/TypeScript, MySQL temporário, padrão compartilhado e interface aprovados; nenhuma migration nova. Configuração auditada revisão 1 ativou somente a agenda Avaliação da Matriz (`64df712e7859670b029747fb`), serviço Avaliação Inicial (Ambulatorial), 75 planos vinculados e conexão institucional. Consultas reais confirmaram 36 posições/dia e vagas em 18, 19 e 23/11 para MedSênior, sem gravações Stenci. Confirmação segue bloqueada. Site/API saudáveis e página publicada conferida em 360/390/1280/1920 px; prévia privada anônima retorna 401. Dependências preservadas em `20261109-153438/backend/node_modules`, manifests idênticos; rollback anterior `20261113-103318`. Configuração de leitura persiste em rollback; nenhuma reserva existente foi alterada. Detalhes em docs/ALTERACOES_2026-11-13.md e docs/AGENDAMENTO_ONLINE_AVALIACAO.md.

## Rodapé fixo do paciente — 13/11/2026

Release `20261113-103318`, asset `index-CeBlbjgx.js`: barra fixa de 28 px, área segura e espaço reservado para o conteúdo do app do paciente. Build/TypeScript, padrão compartilhado e 225 testes backend aprovados, nenhuma migration pendente. Conteúdo curto/longo/erro conferido em celular e desktop; build ativo e saúde confirmados. Nenhuma alteração de vínculo, link ou dado clínico. Dependências preservadas em `20261109-153438/backend/node_modules`; rollback anterior `20261113-100348`. Registro em docs/ALTERACOES_2026-11-13.md.

## App público do paciente e QR individual — 13/11/2026

Release final `20261113-100348`, asset `index-SVsBgmp0.js`: mesmo app sem login pelo QR da Avaliação, card e olho da Gestão; removido o atalho de agendamento online. Link aleatório estável por paciente, com envelope/hash e emissão transacional; não alterar vínculo existente ou regenerar o acesso ao mudar de guia. Backup e migration `20261113000002_patient_portal` aplicados na inicial `20261113-100201`; final sem pendências. Build/TypeScript e 225 testes aprovados; MySQL descartável, padrão compartilhado e versão publicada em celular/desktop aprovados. Site/API 200, código inválido 404/no-store, emissão anônima 401. Sem dados fictícios ou consulta de pacientes reais em produção. Dependências em `20261109-153438/backend/node_modules`, manifests idênticos; rollback anterior à entrega `20261113-093952`. Preservar tabela e chave PATIENT_PORTAL_KEY ou JWT_SECRET utilizada pelos envelopes, inclusive em rollback/rotação. Detalhes em docs/VISAO_DO_PACIENTE.md e docs/ALTERACOES_2026-11-13.md.

## Visão interna do paciente — 13/11/2026

Release `20261113-093952`, asset `index-AVnbHUDj.js`: prévia autenticada pela Gestão de Tratamentos, avaliação concluída e agenda já coletada, com atalho separado para o agendamento público. Build/TypeScript e 222 testes aprovados localmente e no servidor; nenhuma migration nova. MySQL descartável, padrão compartilhado, interface celular/desktop e versão publicada com APIs sintéticas aprovados. Site/API 200 e prévia anônima 401. Dependências preservadas em `20261109-153438/backend/node_modules`, manifests idênticos; rollback anterior `20261113-091126`. Prévia não concede acesso público ao paciente; evoluções/relatório final pendentes. Agendamento mantém configuração e confirmação bloqueada até contratos validados. Detalhes em docs/VISAO_DO_PACIENTE.md e docs/ALTERACOES_2026-11-13.md.

## Agendamento online de avaliações — 13/11/2026

Release `20261113-091126`, asset `index-DRfYKFNN.js`: página pública /agendar-avaliacao, consultas restritas e configuração administrativa. Build/TypeScript e 220 testes aprovados; backup antes da migration `20261113000001_evaluation_booking`. MySQL descartável, padrão compartilhado, interface celular/desktop e versão publicada com APIs sintéticas aprovados. Site/API 200; configuração privada sem login 401. Configuração inicial desabilitada/sem agendas; confirmação sempre bloqueada até os contratos de gravação/reconciliação/conflito do Stenci. Dependências preservadas em `20261109-153438/backend/node_modules`, manifests idênticos; rollback anterior `20261112-180930`. Detalhes em docs/AGENDAMENTO_ONLINE_AVALIACAO.md e docs/ALTERACOES_2026-11-13.md.

## Prévia de evolução e avaliação no tablet — 12/11/2026

Release `20261112-180930`: contador Stenci, questionário diário/final, prévia identificada e consulta da avaliação local concluída. Iniciar/salvar/finalizar continuam pendentes da captura de reabertura do registro; nenhum prontuário escrito. Build/TypeScript e 212 testes backend aprovados, sem migrations novas; MySQL isolado, QA tablet/celular, padrão compartilhado e interface publicada verificados. Site/API 200, rotas anônimas 401. Dependências preservadas em `20261109-153438/backend/node_modules`, manifests idênticos; rollback anterior `20261112-173036`. Detalhes em docs/EVOLUCAO_FISIOTERAPEUTICA.md.

Sessões do fisio com encaixes isolados corrigidas na release `20261112-173036`: build/TypeScript e 208 testes backend aprovados, nenhuma migration pendente. Testes MySQL/API temporários e interface publicada confirmaram que o encaixe 16:33 não corta o bloco 16:15–17:00 nem bloqueia os pacientes às 16:40; expiração e próxima sessão preservadas. Hash do serviço ativo coincide com o validado, saúde confirmada e cenário sintético executado sem acessar dados/agenda Stenci. Dependências preservadas em `20261109-153438/backend/node_modules`. Registro em `docs/ALTERACOES_2026-11-12.md` e regra em `docs/MODO_FISIOTERAPEUTA.md`.

Indicadores → Painéis e Análise crítica publicados na release `20261112-172024`, asset `index-B5yDugqu.js`. Build/TypeScript e 204 testes backend aprovados; migration `20261112000003_indicators` aplicada após backup na publicação inicial `20261112-171324`, sem pendências na versão final. MySQL temporário, padrão compartilhado, interface pública com APIs sintéticas e quatro painéis reais por consulta somente de leitura aprovados. API saudável e rotas privadas autenticadas; nenhum registro fictício em produção. Dependências preservadas em `20261109-153438/backend/node_modules`, com manifests idênticos. Registro funcional e limitações de cobertura em `docs/INDICADORES_E_ANALISE_CRITICA.md` e `docs/ALTERACOES_2026-11-12.md`.

Eventos → Confraternização 2026 publicado na release `20261112-104853`, asset `index-DM0B8JOH.js`. Build/TypeScript, 197 testes backend, integração MySQL temporária e padrão de telas aprovados; backup antes da migration `20261112000002_events`. Interface publicada validada com APIs sintéticas, catálogo/contagens existentes conferidos somente por leitura, API saudável e lista privada retornando 401 sem login. Permissão independente `events/view`, sem concessões automáticas; revisão geral de permissões adiada por solicitação do usuário. Dependências preservadas em `20261109-153438/backend/node_modules`. Registro em `docs/ALTERACOES_2026-11-12.md`.

Máximo de um acompanhante e aviso de custos junto à seleção publicados na release `20261112-103448`, asset `index-Cx8d45RS.js`. Build/TypeScript e 197 testes aprovados, sem migrations pendentes. API pública rejeita dois acompanhantes; layout/fluxo público e saúde confirmados, sem confirmações fictícias em produção. Dependências preservadas em `20261109-153438/backend/node_modules`. Registro em `docs/ALTERACOES_2026-11-12.md`.

Aviso sobre custos dos acompanhantes publicado na release `20261112-102730`, em `/confraternizacao`. Build/TypeScript e 197 testes aprovados, sem migrations pendentes, texto público e saúde confirmados. Dependências preservadas em `20261109-153438/backend/node_modules`. Registro em `docs/ALTERACOES_2026-11-12.md`.

Confirmação pública da confraternização publicada na release `20261112-090800`, rota `/confraternizacao`, asset `index-rPpnNtGZ.js`. Build/TypeScript e 197 testes aprovados; backup automático antes de aplicar `20261112000001_event_confirmations`. API saudável e interface/API sem login conferidas. Dependências seguem vinculadas a `20261109-153438/backend/node_modules`; preservar o destino. Detalhes em `docs/ALTERACOES_2026-11-12.md`.

Horários recolhidos da agenda publicados na release `20261111-182721`: build/TypeScript e 195 testes aprovados, nenhuma migration pendente, asset `index-CCu7dMaa.js` e API saudável. Expansão por toque/teclado, responsividade e bloqueio por horário conferidos na interface pública com dados fictícios. Dependências continuam em `20261109-153438/backend/node_modules`; preservar o destino. Registro em `docs/ALTERACOES_2026-11-11.md`.

Atendimento restrito à sessão atual publicado na release `20261111-181708`: 195 testes aprovados, nenhuma migration pendente, asset `index-qHFO5M3K.js` e API saudável. Interface pública conferida com relógio controlado/APIs sintéticas; autorização por horário validada também em MySQL/API temporários. Dependências continuam em `20261109-153438/backend/node_modules`; preservar esse destino. Registro funcional em `docs/ALTERACOES_2026-11-11.md`.

Densidade compacta do fisio publicada na release `20261111-180308`: build/TypeScript e 193 testes aprovados, sem migrations pendentes. Asset público `index-V-wcU6oi.js`, saúde da API, medidas responsivas e formulário/modal conferidos. Somente ajuste visual; dependências seguem em `20261109-153438/backend/node_modules`, que deve ser preservado. Registro em `docs/ALTERACOES_2026-11-11.md`.

Configurações do fisioterapeuta publicadas na release `20261111-175243`, com 193 testes aprovados, nenhuma migration pendente, asset `index-DqwTtLGA.js` e saúde confirmada. Tela pública validada com APIs sintéticas; envio de ajustes de agenda aguarda HAR, sem novas gravações Stenci. Dependências continuam vinculadas a `20261109-153438/backend/node_modules`; preservar esse destino. Detalhes em `docs/ALTERACOES_2026-11-11.md`.

Preservação de secrets — 11/11/2026: `enable-permissions.cjs` altera exclusivamente a linha PERMISSIONS_ENABLED e verifica que os demais valores dotenv continuam idênticos. Não reserializar o ambiente inteiro com JSON.stringify: as aspas escapadas por JSON mudam senhas quando interpretadas pelo dotenv. Preservar comentários/aspas/valores originais, gravar atomicamente com modo 600. Regressão coberta em `backend/test/deploy-env-preservation.test.js`.

Fisio local e notificações publicados na release `20261111-155354`, com 190 testes aprovados e migration de notificações aplicada após backup. Dependências resolvidas em `20261109-153438/backend/node_modules`, preservar esse destino. Asset `index-BiZSj6qx.js`, saúde e conexão compartilhada Stenci com consulta/logoff confirmados na versão ativa. Secrets privados configurados, bypass desativado. Log funcional em `docs/ALTERACOES_2026-11-11.md`.

Publicações seguintes: release.sh reutiliza por link a instalação resolvida de node_modules da versão ativa somente quando package.json e package-lock.json forem idênticos. Registra o destino em dependency-source.txt; preservar esse destino na limpeza. Se mudar qualquer manifesto, instalar normalmente. Testes completos, migrations, saúde e rollback continuam obrigatórios. publish.ps1 grava o log/status no servidor e acompanha a execução pela mesma sessão; a publicação continua caso a conexão caia, permitindo retomar a consulta ao log sem refazer a instalação.

## Limitação de disco na publicação — 09/11/2026

A tentativa `20261109-154430` encontrou processos de instalação/cópia em espera no limitador de I/O do contêiner (`iolimit_virtinfo`), embora houvesse espaço livre. A retomada verifica igualdade exata de package.json/package-lock.json antes de reutilizar dependências da release `20261109-153438`, mantém a suíte completa, migrations e health check/rollback. A operação de cópia interrompida deve estar encerrada antes de substituir o destino por um link.

Se `20261109-154430/backend/node_modules` estiver vinculado à release `20261109-153438`, preservar essa release enquanto o vínculo for utilizado. Antes de qualquer limpeza futura, resolver os links de node_modules das versões mantidas e preservar todos os destinos referenciados. Não apagar nem modificar as dependências em uso; uma nova instalação independente elimina essa dependência entre releases. Logs desta retomada ficam em `/qyvia/realmed/shared/publication-20261109-154430-link.log` e `.status`.

## Servidores

- Gateway SSH: `gate.paas.saveincloud.net.br:3022`.
- Proxy: usuário `235529-2628`, IP privado `10.100.39.155`, IP público observado `191.243.196.16`.
- Aplicação: usuário `225881-2628`, IP privado `10.100.67.92`.
- Autenticação: chave local carregada no Pageant. Não adicionar chave ou frase-senha ao repositório.
- Domínios: `realmed.qyvia.com.br` e `realmedapi.qyvia.com.br`.
- Certbot: e-mail `jadergfarinon@gmail.com`.

Alterar apenas recursos do Realmed. Nunca executar reinício global do PM2 nem modificar blocos Nginx de outros sistemas.

## Estrutura preparada

- `/qyvia/realmed/releases/initial`: primeira versão transferida.
- `/qyvia/realmed/shared/backend.env`: configuração privada, permissão 600; segredo JWT novo. Utiliza as credenciais existentes indicadas pelo usuário. Não alterar usuários ou estrutura do banco fora de migrations sem nova necessidade autorizada.
- `/qyvia/realmed/shared/storage`: documentos persistentes, ligados à versão.
- `/qyvia/realmed/logs`: logs exclusivos.
- Backend: porta 3013 no IP privado. Frontend compilado: Nginx na porta 5185.
- PM2 proposto: `realmed-api`, uma instância por causa das sessões em memória.
- Arquivo exclusivo no proxy: `/etc/nginx/sites-available/realmed`, ligado em `sites-enabled/realmed`.
- Desafio ACME: `/var/www/realmed-acme`.

## Estado em 14/10/2026

Build e TypeScript do frontend passaram. Os 62 testes de backend passaram no servidor.
Aplicação iniciada como `realmed-api` no PM2, com inicialização automática já disponível no servidor. Frontend compilado servido por bloco exclusivo no Nginx.

Banco e DNS confirmados pelo usuário:

1. O banco `realmed` é o mesmo utilizado no desenvolvimento. As 14 migrations já estavam aplicadas; nenhuma pendente. Nenhum dado ou schema alterado durante a implantação.
2. Registros A corrigidos para `191.243.196.16`. Resolvedores públicos confirmaram a mudança, mas caches locais podem levar mais tempo.
3. Certificado emitido para os dois domínios, validade inicial até 12/01/2027. Certbot timer ativo e hook exclusivo de recarga Nginx após renovação do certificado Realmed.
4. HTTPS do frontend respondeu 200; HTTPS da API respondeu `{"status":"ok"}`, com validação TLS.
5. Publicação automatizada validada com a versão `20261014-150244`; versão anterior `initial` preservada. Backend passou novamente nos 62 testes. Banco continua com os mesmos 2 pacientes, 3 tratamentos e 1 usuário; não há documentos ou templates cadastrados.
6. Estoque e permissões publicados em `20261014-153728`. Backup anterior à migration: `/qyvia/realmed/shared/backups/realmed-2026-10-14T18-37-44-546Z.sql`. A migration `20261014000001_create_inventory.js` adicionou o módulo sem alterar pacientes, tratamentos ou usuários. Total de migrations aplicadas: 15. Permissões habilitadas e administrador existente preservado. Os 69 testes e a verificação MySQL isolada passaram; leituras das novas rotas em produção retornaram 200 e logs de erro ficaram vazios.
7. Versão atual `20261014-154125`, incluindo acabamento responsivo dos formulários. Nenhuma migration adicional pendente. Links de estoque e permissões respondem 200 no proxy correto, e a API de estoque sem token responde 401. O resolvedor local do proxy ainda guarda o IP DNS antigo; verificação HTTPS foi realizada no IP correto com SNI e validação do certificado. Resolvedor público já confirma `191.243.196.16`.

## Publicação e rollback

Geração SADT integrada publicada em `20261019-122239`: atalho na Gestão de Tratamentos, modelos padrão de consulta/fisioterapia/eletroestimulação, preenchimento pelo `pdf-lib` existente, área de logo no topo esquerdo e assets opcionais. Originais e versões preservados; bloqueio por tratamento serializa gerações. Build/TypeScript, 82 testes e verificação visual aprovados. Verificação em produção confirmou HTTP 200 das opções com três modelos, validação controlada das pendências e PDF fictício de uma página em memória, sem criar documentos de pacientes. Nenhuma migration nova. Detalhes em `docs/GUIA_SADT_HTML.md`.

Correção do botão duplicado publicada em `20261019-092746`: apenas um controle de três pontos, funcional no desktop e no celular, com acesso ao botão mesmo quando o painel móvel está aberto. Medição inicial das tabelas feita na montagem, sem depender do primeiro frame de pintura. Build/TypeScript, verificação do botão único e QA completo das telas aprovados; 74 testes aprovados no servidor. Sem novas migrations.

Grupos do menu recolhíveis publicados em `20261014-165450`: Central de Guias, Estoque, Cadastros, Configurações e Integrações, com preferência independente por grupo. Verificação de teclado/celular/persistência e QA das listagens aprovados; build/TypeScript e 74 testes do backend aprovados na publicação. Nenhuma migration nova.

Menu recolhível publicado em `20261014-164756`: botão de três pontos verticais, preferência persistida no desktop e abertura/fechamento no celular. Build/TypeScript, 74 testes de backend, verificação do menu e QA das listagens aprovados. API saudável, logs exclusivos vazios e nenhuma migration nova.

Sessões Stenci temporárias publicadas em `20261014-164115`: logoff após validação do login e após consultas, reautenticação da mesma conta solicitada na interface, sem persistir senha/token externo. 74 testes aprovados no servidor; build/TypeScript e teste visual de reautenticação aprovados. Nenhuma migration nova, API saudável e logs de erro exclusivos vazios. A confirmação do efeito no contador de licenças Stenci depende de login real pelo usuário; o HAR não incluía contexto autenticado. Regras em `docs/STENCI_SESSOES_TEMPORARIAS.md`.

Padronização das telas publicada em `20261014-162132`, conforme `docs/PADRAO_DE_TELAS.md` e referência obrigatória no `AGENTS.md`. Build e TypeScript aprovados; 69 testes de backend aprovados; QA visual das 17 listagens em quatro resoluções, seleção, paginação, modais e permissões aprovado com dados fictícios. Nenhuma migration nova. HTTPS frontend 200, API saudável e logs de erro exclusivos vazios após publicação.

Executar `deploy/publish.ps1` com a chave desbloqueada no Pageant. O script compila frontend com a URL pública da API, empacota sem arquivos `.env`, transfere uma nova versão e executa `release.sh`. No servidor: instala dependências, executa testes, verifica migrations e só aplica pendências após backup exclusivo do banco Realmed. Versões antigas e storage são preservados.

A publicação troca atomicamente o link `current` e reinicia apenas `realmed-api`. Se o health check falhar, restaura o link anterior e reinicia apenas esse processo. Rollback é do código; migrations não são revertidas automaticamente. Novas migrations devem ser compatíveis com a versão anterior.

Última versão anterior registrada em `/qyvia/realmed/shared/previous-release`. Para rollback manual, verificar esse caminho e a compatibilidade do schema, trocar atomicamente o link `current`, executar `pm2 startOrRestart /qyvia/realmed/current/deploy/ecosystem.config.cjs --only realmed-api --update-env` e verificar `/api/health`.

## Pendências funcionais preservadas

1. Edição progressiva dos dados administrativos do tratamento.
2. Integração entre avaliação, ficha gerada e checklist documental.
3. Preservação dos estados de autorização ao alterar documentação.
4. Invalidação de acesso local após logout.
5. Reabertura de avaliação concluída com histórico.
6. Salvamento de convênio sem plano quando aplicável.
7. Correção dos campos clínicos e textos longos no PDF.
8. Proteção contra versões documentais duplicadas em geração simultânea.
9. Centralização das pendências de encaminhamento no backend.
10. Validação completa do fluxo clínico e mapeamento dos documentos em `docs/`.

## Operação após ativação

Atualização de 19/10/2026 — consultas Stenci automáticas: credenciais cifradas apenas em memória, limitadas à validade do JWT Realmed, excluídas no logout/expiração/reinício. Reinício exige novo login para criar o envelope. Cache ausente passa a autenticar/consultar/encerrar automaticamente, com fila por sessão. Recuperação manual apenas quando falta credencial válida. Sem migration ou secret novo no ambiente. Fluxo e criptografia em `docs/STENCI_SESSOES_TEMPORARIAS.md`. Validação: 101 testes backend, build/type-check, testes visuais de consultas automáticas e recuperação, e padrão das 18 listagens.

Publicado na release `20261019-131325`, com 101 testes aprovados no servidor e sem migrations pendentes. Reiniciado somente `realmed-api`.

Códigos e de/para: migration `20261019000001_create_procedure_code_rules.js`; cadastro e leitura documentados em `docs/CODIGOS_E_DE_PARA.md`. OCR privado em `/qyvia/realmed/shared/ocr`, preparado por `deploy/setup-ocr.sh`, sem instalação global. Conferências de códigos em memória expiram após reinício; o usuário pode refazer a leitura. Validação desta entrega: 91 testes backend, build/type-check, padrão de 18 listagens em quatro tamanhos, conferência/versões SADT e OCR real de PDF fictício contendo somente imagem.

Publicado em 19/10/2026, release `20261019-125502`. Nova tabela criada após backup na primeira publicação da entrega; sem migrations pendentes na publicação final. Reiniciado somente `realmed-api`.

Consultar logs exclusivos em `/qyvia/realmed/logs` ou `pm2 logs realmed-api --nostream --lines 50`. Reinício: `pm2 restart realmed-api`; nunca `pm2 restart all`. Reinícios invalidam sessões Stenci em memória. A chave deve estar desbloqueada no Pageant para operações SSH locais. A publicação é executada sob solicitação; nenhum monitor ou agendamento de publicação foi criado.


## Importação do estoque — 19/10/2026

Release publicado: `20261019-135419`. Migration de procedência aplicada e importação concluída em produção e no banco local: 80 produtos (76 originais e quatro recuperados inativos), 100 saldos / 315 unidades, oito notas / 72 itens, 19 pedidos / 89 itens, 76 fotos verificadas por SHA-256 e nenhum arquivo ausente. Origem confirmada sem alteração; repetição em ambos os ambientes reconhecida sem duplicação. Cinco pedidos recuperados exigem confirmação de solicitante/data. Conferência em Estoque → Resumo e em `docs/IMPORTACAO_ESTOQUE_REALMED.md`.

Backup anterior à importação: `/qyvia/realmed/shared/backups/legacy-inventory/realmed-inventory-before-2026-10-19T16-56-22-032Z.json`; SQL anterior à migration pelo fluxo normal de deploy. ZIP original preservado nessa pasta privada. Validação: 104 testes backend, MySQL isolado com captura real (rollback, idempotência e conservação de saldo alterado), regressão do estoque, padrão de telas em quatro dimensões e relatório/bloqueio de pedidos em navegador. HTTPS frontend 200, API saudável e logs de erro vazios após publicação.

## Avaliação fisioterapêutica digital — 19/10/2026

Release final publicado: `20261019-143243`. Migration `20261019000003_expand_digital_evaluation.js` aplicada localmente e em produção, com backup pelo deploy anterior `20261019-142754`. Recepção inicia somente com paciente; avaliação digital segue as oito seções do DOCX, com lateralidade, mapa por toque, agenda, responsável e rubrica. Rascunho, confirmação de conclusão, leitura após concluir e reabertura auditada. Toque curto marca o mapa; arrastar para rolar não cria marcações.

Validação: 107 testes backend; MySQL isolado com criação mínima, preservação de campos/desenhos, sincronização, conclusão idempotente, reabertura e permissões; navegador em tablet vertical/horizontal e celular; compatibilidade de avaliações antigas; padrão de telas em quatro dimensões. PDF com texto clínico extenso, mapa e rubrica renderizado e conferido. Em produção, GET da avaliação/opções e prévia PDF retornaram 200, sem gravar documentos ou pacientes de teste. Frontend HTTPS 200, API saudável, logs de erro vazios e estoque preservado em 315 unidades. Referência funcional: `docs/AVALIACAO_FISIOTERAPEUTICA_DIGITAL.md`.

## Requisições para consumo e pedidos de compra — 19/10/2026

Release publicado: `20261019-172300`. Requisição para consumo identifica usuário/data no servidor e baixa itens atomicamente por setor, com chave de reenvio e bloqueios para evitar dupla baixa/saldo negativo. Pedidos de Compra usa `/estoque/pedidos`, com criação manual e geração automática de rascunho para produtos ativos em saldo <= mínimo (inclui zero/ausência de saldo); sugestão max(1,mínimo-saldo), itens e quantidades editáveis. Compras não movimentam estoque; recebimento permanece por nota fiscal. Histórico anterior preservado em Requisições Anteriores. Permissões novas independentes, sem concessão automática. Resumo e relatórios incluem consumo novo e preservam dados antigos.

Migration `20261019000005_consumption_and_purchase_orders.js` aplicada localmente e em produção, com backup antes da aplicação. Local: conferência por hash dos dados existentes; produção: 315 unidades e 19 requisições históricas preservadas. Novas tabelas e vínculo do movimento à retirada, sem reimportar ou converter dados anteriores.

Validação: 111 testes backend; MySQL isolado com rollback de múltiplos itens, reenvios concorrentes, consumo simultâneo, saldo insuficiente, identidade/setor, permissões, produtos inativos, limiares igual/zero/sem saldo, pedidos manuais/automáticos, edição e revisão concorrente, consumo imutável e resumo; navegador desktop/celular para retirada e revisão de compra; padrão de telas e build. Produção: seis endpoints de leitura autenticada HTTP 200, migrations conferidas, frontend HTTPS 200 e API saudável. Nenhuma retirada ou compra fictícia criada em produção. Log frontend vazio; log API mantém os 2201 bytes antigos de SADT, sem crescimento nesta validação.

## Datas MySQL nas guias SADT — 19/10/2026

Release publicado: `20261019-165911`. Corrigida a conversão prematura de Date para texto no motor de documentos, que impedia formatar REFERRAL_DATE e gerava excesso nas oito células. Formata datas antes da conversão genérica; preserva campos e limites do modelo, sem truncamento ou migration.

Validação: comandos de preenchimento equivalentes entre datas ISO e objetos MySQL Date nos três modelos, em prévia/geração; PDF fictício renderizado e conferido, com encaminhamento e validade completos; 111 testes backend. Servidor: três PDFs gerados somente em memória com Date, frontend HTTPS 200 e API saudável. Nenhum documento de tratamento foi criado para teste.

## Filas de avaliação e Central de Guias — 19/10/2026

Release publicado: `20261019-165433`. Abas Aguardando Avaliação e Aguardando Central de Guias, com filtros `workflow_queue` no servidor e contadores/paginação consistentes. Conclusão clínica separa as filas; READY segue em Pendentes; tratamentos enviados/liberados ou encerrados ficam fora dessas filas de preparação. URL preserva a aba; abas anteriores permanecem.

Validação: MySQL temporário cobrindo ausência/rascunho, conclusão, READY, reabertura e totais com página de uma linha; navegador com contadores, parâmetros, reload e celular; padrão de telas, build e 110 testes backend. Sem migrations. Produção: frontend/backend conferidos, HTTPS 200 e API saudável. Log frontend vazio; log API contém mensagens anteriores desta publicação (release `163744`, 19:49–19:51 UTC) de validação SADT REFERRAL_DATE excedendo oito caracteres, sem relação com as novas filas. Não apagar o log.

## Data de criação na Gestão de Tratamentos — 19/10/2026

Release publicado: `20261019-163744`. Coluna Criado em com data/horário; padrão Criação mais recente, também ao limpar filtros. Backend ordena criação decrescente e desempata por ID decrescente para paginação estável. Validado no MySQL temporário, navegador, padrão responsivo e build; 110 testes backend. Sem migrations. Produção: arquivos conferidos, HTTPS 200, API saudável e logs de erro vazios.

## Recepção, avaliação e preparação — 19/10/2026

Release publicado: `20261019-163228`. Novo Tratamento solicita somente paciente e data da avaliação; convênio conhecido acompanha o paciente. Agenda fica na avaliação. Dados da recepção e Preparação pela Central de Guias permanecem recolhidos e editáveis no detalhe, incluindo sessões, início e procedimentos na preparação. Conclusão clínica informa a passagem à Central, sem encaminhamento automático ao convênio. Atualizados os documentos do fluxo e o teste que exigia os campos antigos.

Validação: MySQL temporário com criação mínima, edição posterior, prioridade zero e opções de preparação; navegador desktop/celular com criação, retorno ao detalhe e edição persistente; avaliação em tablet, agenda e conclusão; padrão de telas; build e 110 testes backend. Sem migrations. Produção: componentes e rota conferidos, HTTPS 200, API saudável e logs de erro vazios. Nenhum tratamento fictício criado em produção. Release `20261019-163019` foi interrompido nos testes antes de ativação.

## Colunas dinâmicas na Gestão de Tratamentos — 19/10/2026

Release publicado: `20261019-160908`. Distribuição automática pelo conteúdo, sem percentuais fixos; prioridade ao paciente, nomes com quebra e datas/status completos. Largura reajusta ao recolher menu; rolagem horizontal interna quando necessária. Validação com nomes curtos/longos, quatro larguras e menu recolhido, padrão de telas, build e 110 testes backend. Sem migrations. Produção: CSS conferido, HTTPS 200, API saudável e logs de erro vazios.

## Replicação de procedimentos por convênio — 19/10/2026

Atualização publicada: `20261019-155239`. Modal carrega os procedimentos da origem e permite seleção individual ou selecionar todos; exige seleção explícita. Backend recebe `procedure_ids`, valida pertencimento e copia somente os itens escolhidos. Trocar origem limpa a seleção. Validado com dois itens no navegador desktop/celular, subconjunto e IDs inválidos em MySQL isolado, padrão de telas, build e 110 testes backend. Sem migrations novas.

Release publicado: `20261019-154139`. Cadastros → Convênios possui ação de copiar com origem e múltiplos destinos, pesquisa e seleção. Copia procedimentos e regras específicas, preserva vínculos já existentes e cancela todos os destinos em caso de conflito. Sem migrations novas. Documentação em `docs/CODIGOS_E_DE_PARA.md`.

Validação: MySQL temporário com múltiplos destinos, descrições/regras avançadas, inativos, repetição sem duplicação, rollback e permissões; modal desktop/celular; padrão de telas; build e 110 testes backend. Produção: backend/modal publicados conferidos, HTTPS 200, API saudável e logs de erro vazios. Nenhuma replicação fictícia executada em produção.

## Tipografia compartilhada — 19/10/2026

Release publicado: `20261019-153118`. Outfit compartilhada em títulos, campos, tabelas, botões e diálogos, com escala por função e campos de 16 px em tablet/toque. Paginação considera a altura real do cabeçalho e das linhas após carregar fontes; espaçamento compacto preserva linhas e rodapé em desktop baixo. Padrão documentado em `docs/PADRAO_DE_TELAS.md` e centralizado em `frontend/src/assets/typography.css`.

Validação: 75 combinações de tela/resolução, diálogos e login; padrão de listagens em quatro dimensões; build e 110 testes backend. Sem migrations pendentes. Produção: CSS conferido, frontend HTTPS 200, API saudável e logs de erro vazios.

## Procedimentos dentro dos convênios — 19/10/2026

Release publicado: `20261019-145234`. Migration `20261019000004_insurance_procedures.js` aplicada localmente e em produção, com backup pelo fluxo de deploy. Convênios usa a fonte Stenci do tratamento; vínculo estável pelo identificador externo. Procedimento, descrição por convênio e códigos substituídos são cadastrados juntos, sem entradas avulsas no menu. Cadastros anteriores e regras avançadas permanecem acessíveis dentro de Convênios. Gerar guia lê o original recebido do mesmo tipo quando existir e abre conferência antes da nova versão.

Validação: 110 testes backend; MySQL isolado cobrindo 1234 → 1567, isolamento de descrições/regras por convênio, rollback de conflito, inativação/reativação, impressão digital de conferência e permissões; navegador desktop/celular cobrindo seleção Stenci, vínculo, cadastro conjunto, leitura automática, quantidades, prévia e preservação do original; padrão de telas em quatro dimensões e build. Produção: catálogo do convênio, regras/lookups e resolução no tratamento HTTP 200, migration e backfill conferidos, estoque preservado em 315 unidades, logs de erro vazios, API saudável e frontend HTTPS 200. Nenhum código fictício foi cadastrado em produção. Documentação: `docs/CODIGOS_E_DE_PARA.md`.

## Faturamento analítico — 19/10/2026

Release `20261019-173951` publicado. Menu/permissão billing_dashboard, indicadores locais por criação do tratamento, gráficos de idade/convênio/mês e pendências selecionáveis. Consultas Stenci de agenda diária, faturas paginadas e vínculo conta/fatura com contratos do HAR; login/logoff temporário e cache por argumentos, normalização sem CPF/contato/texto clínico. Guias recusadas/glosadas e em recurso são indicadores separados; consolidação por guia e coleta diária ainda pendentes. Sem migrations.

Validação: 115 testes backend, build, padrão obrigatório de telas, QA específico em desktop/tablet/celular e bloqueio de permissão; replay de seis respostas reais do HAR sem reutilizar tokens. Produção: dashboard autenticado HTTP 200, período/consulta inválidos 400, acesso anônimo 401, frontend HTTPS 200, API saudável. Logs preservados: api-error 2201 bytes históricos, frontend-error zero, sem crescimento. Teste de produção apenas de leitura, sem login externo nem dados fictícios. Chamadas Stenci autenticadas deverão ser conferidas pela sessão do usuário. Contratos e pendências em docs/FATURAMENTO_ANALITICO.md.

## Evolução pendente e adiamento de recursos — 19/10/2026

Release `20261019-180014`. Após inspeção autorizada do Stenci, o usuário confirmou que ainda não registram evolução. Agenda marca agendamentos finished como Evolução Pendente por política temporária explícita; faltas/agendados/cancelados não recebem o alerta. Sem consulta clínica inventada. Removidos indicador de recursos e colunas de valores em recurso/recuperado por solicitação posterior; status das faturas preservados. Quantidade de fatura rotulada Contas, distinta de pacientes e procedimentos; fatura finished exibida Finalizada.

Validação: build, 116 testes backend (incluindo distinção entre finalizados/faltas/cancelados para a política), QA do dashboard em três larguras e padrão obrigatório das telas. Produção: dashboard 200, validações 400, anônimo 401, frontend HTTPS 200, API saudável e logs sem crescimento (2201 bytes históricos no api-error, frontend-error zero). Sem migrations, sem novos endpoints Stenci, sem alterações em registros externos. Mapeamento de telas e decisões em docs/FATURAMENTO_ANALITICO.md.

## Coleta automática — publicação pendente por armazenamento (20/10/2026)

Implementação e migration 20261020000006 preparadas; 120 testes backend, build, MySQL descartável (upsert/rollback/remoções/isolamento/trava/recuperação), QA responsivo e padrão de telas passaram. Replay de três snapshots do HAR (92 agendamentos) validou datas e normalização sem persistir dados pessoais.

Tentativa `20261020-151405` parou antes da troca de release: MySQL ER_DISK_FULL_NOWAIT ao criar billing_stenci_schedules. Nenhuma tabela de coleta foi criada. Produção manteve `20261019-180014`. Diagnóstico somente de leitura: aplicação com 8,2 GB livres, proxy com 25 GB livres; nó MySQL 228019, /var/lib/mysql no volume de 29 GB, 100% usado e zero disponível. Tabelas Realmed pequenas; nenhuma limpeza de outros bancos/serviços foi feita. Solicitada ampliação do disco do MySQL ao usuário. Credencial exclusiva autorizada, configuração em janela local apontando para o candidato validado; confirmar resultado antes de ativar coleta. Reexecutar publicação e conferir migração/conta/snapshots após liberar o armazenamento.

Atualização de 20/10: credencial configurada com sucesso na janela local, com arquivos protegidos confirmados no servidor, sem exibir conteúdo. Usuário ampliou o disco: lsblk informa disco/partição próximos de 100 GB, mas df ainda mostra ext4 com 29 GB, 100% usado e zero disponível. A conta mysql tem sudo autorizado para resize2fs; tentativa online em /dev/ploop44259p1 foi recusada pelo ambiente com “Operation not permitted while opening”. Necessário concluir expansão do sistema de arquivos pelo painel/suporte SaveInCloud. Sem reinício ou exclusão de dados; release ativo continua 20261019-180014 e health ok. Correções de usuários/permissões também aguardam a publicação.

## Faturamento em abas e gráficos das referências — 20/10/2026

Filtros publicados no release `20261020-164848`: Agenda, Tipo (Todos/Fisioterapia/Avaliação), Local, Status e datas no topo, Aplicar filtros e Limpar. Backend calcula indicadores/gráficos/alertas após o recorte; tratamentos locais preservam filtro exclusivo de datas e explicam essa fonte. Locais confirmados em schedule.place no HAR; placeId do atendimento prevalece. Preserva múltiplos vínculos de agenda/local sem duplicar agendamentos. Avaliação tem prioridade no filtro de tipo; fisioterapia usa CREFITO ou descrição explícita do procedimento.

Migration `20261020000007_billing_agenda_filters.js` aplicada após backup; metadados antigos são reconsultados sem descartar snapshots válidos. Build, 127 testes backend, MySQL descartável com requeue/preservação, QA do dashboard em quatro dimensões e padrão obrigatório aprovados. Produção: dashboard/API HTTPS 200, quinze agendas e três locais (Hauer, Matriz, Tatuquara), filtros de tipo/status/local combinados HTTP 200 e tipo inválido 400, sem falhas do coletor. Na conferência inicial, 644 de 4084 agendamentos já possuíam vínculos atualizados e dois de vinte dias estavam atualizados; interface informa cobertura parcial enquanto os demais seguem no worker. Nenhum atendimento/agenda Stenci foi alterado.

Release `20261020-163425`: grupos do menu iniciam recolhidos, exceto o que contém a função atual. Navegação redefine os grupos pela rota ativa, sem restaurar expansões antigas do localStorage; expansão manual para escolher função permanece disponível. QA do faturamento e usuários/permissões aprovado, build e 123 testes backend passaram; frontend e API HTTP 200. Sem migration ou alteração na coleta.

Atualização de menu publicada no release `20261020-163038`: pais em ordem alfabética e grupo Faturamento → Dashboard, em `/faturamento/dashboard`. Pai apenas expande/recolhe. Links antigos preservados por redirect com query/aba. Grupo ativo abre também no carregamento direto. QA específico e padrão obrigatório de telas aprovados; build e 123 testes backend passaram, sem migrations. Nova rota pública e API health HTTP 200.

Release final `20261020-162509` publicado; `20261020-162137` foi a primeira reorganização em abas, refinada pelas novas referências do usuário. Agenda, Guias e Tratamentos, Pendências e Consultas Stenci separam gráficos e listagens. Cards principais largos, barras verticais turquesa, curvas de área preenchida, rosca com percentuais/total e legenda inferior. Distribuição e evolução mensal alternam o gráfico esquerdo e preservam convênios à direita. Demais indicadores recolhidos; filtros/cobertura compartilhados e aba preservada na URL. Consultas não empilham agenda e faturas. Valores financeiros permanecem indisponíveis, sem inferência.

Validação: build/type-check; QA específico com quatro abas em 1366, 1920, 768 e 390 px, pesquisa, indicadores adicionais, modal de dados, preservação de aba no reload, agenda/conta/faturas, negação de acesso e ausência de coleta; padrão obrigatório de telas aprovado; 123 testes backend passaram no publicador. Sem migrations novas; frontend e API pública HTTP 200. Abertura em aproximadamente uma tela de desktop (798 px na fixture em 1366×768), sem esconder conteúdo para forçar altura. Documentação visual e funcional atualizada.

## Coleta automática e usuários/permissões — publicados em 20/10/2026

Após ajuste do usuário, MySQL com 168 GB totais, 139 GB livres. Release `20261020-155705` aplicou a migration de coleta após backup e 123 testes aprovados. Verificação inicial identificou data inválida no início do mês quando não há histórico; corrigido para AAAA-MM-01, adicionado cenário de primeira instalação ao teste MySQL descartável e publicado pelo mesmo fluxo no release `20261020-160159`, novamente com 123 testes aprovados. Sem migrations adicionais pendentes e sem alterações em outros serviços.

Coleta com conta exclusiva protegida confirmada: 15 agendas, quatro dias completos, 640 agendamentos em dois dias com registros, dezesseis dias restantes na fila do mês, zero dias com falha e errorCode null na verificação. Dias completos sem agendamento são mantidos como cobertura válida. Continuação pelo worker em segundo plano; gráficos mostram cobertura parcial e nenhum período completo foi afirmado nesta conferência.

Usuários sem senha local, bloqueio preservando histórico, login Stenci respeitando bloqueados/inativos e página Sem Permissão publicados junto. GET autenticados de usuários, permissões e faturamento HTTP 200; anônimo 401. Frontend HTTPS 200, API pública /api/health 200. Nenhum usuário, tratamento ou lançamento fictício criado em produção. Validações locais de usuários/permissões: MySQL descartável, navegador, padrão obrigatório e build; collector inclui teste de bootstrap sem histórico. Credenciais nunca expostas nos logs de verificação.
