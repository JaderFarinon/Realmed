## Visão administrativa do fisioterapeuta — 16/11/2026

Administradores ativos (admin/masteradmin) podem selecionar um fisioterapeuta ativo CREFITO em Cadastros → Profissionais e usar **Ver visão do fisio** (olho na barra ou botão no formulário). Abre /modo-fisio/visualizar/:professionalId em nova aba, reutilizando a sessão administrativa; não exige senha/rosto do profissional nem troca o token do administrador. Não é endereço público: a conta administrativa precisa estar autenticada.

Reutiliza Agenda, Pacientes, Produção, Configurações e atendimento do tablet, com identificação de Visualização administrativa. Somente esse contexto permite abrir pacientes de sessões passadas/futuras e consultar avaliações concluídas ou preparar o texto de evolução fora do horário. O modo normal continua com início inclusivo/fim exclusivo e validação de relógio/vínculo no servidor. Datas, agrupamento, contador Stenci e capacidade de gravação não mudam; iniciar/salvar/finalizar no Stenci continuam desabilitados até os contratos pendentes.

API /physio/admin-preview/:professionalId usa allowlist de consultas, POST de conexão e prévia determinística. Revalida papel ativo, cadastro CREFITO e agendas explicitamente vinculadas antes/depois das leituras. Conexão institucional e login/logoff mantêm fila compartilhada; SID interno separado por token administrativo/profissional, nunca devolvido ao navegador, limitado a 30 minutos e à validade do token. Renovação não substitui credenciais/token da conta Realmed. Criação concorrente deduplicada e abertura auditada em physio_admin_preview_audit, sem paciente, texto ou token. Alterar profissional, status ou papel revoga o acesso correspondente; nenhuma permissão é concedida ao fisioterapeuta.

Validação: deploy/test-physio-shared-access.cjs e deploy/test-physio-evolution.cjs em MySQL descartável; frontend/scripts/verify-physio-admin-preview.cjs para botão, nova aba, consulta/avaliação e tablet/celular; regressão verify-physio-session-window.cjs preserva o bloqueio normal.

# Modo Fisioterapeuta

## Liberação pela recepção

A recepção marca o paciente como **Em Espera** no Stenci. Na janela permitida, tocar nesse card abre a confirmação **Iniciar atendimento?**. O aceite muda o agendamento para **Em Atendimento** e abre seu detalhe. O card **Em Atendimento** retoma o atendimento sem repetir o início. **Finalizado** abre somente para consulta. Os demais status ficam sem ação, inclusive por URL direta. **Atualizar agenda** relê a agenda quando a recepção registrar a chegada com a tela já aberta.

Com **Dia inteiro**, o cartão de um atendimento iniciado oferece **Preparar evolução** mesmo depois do horário da sessão, no próprio dia. Nos finalizados, **Consultar evolução** abre a consulta do registro.

Tocar em **Agendado** abre **Informar falta?**. Dentro da janela configurada, a gravação fica disponível somente após o término do horário e se o Stenci ainda indicar **Agendado**, sem chegada registrada. O fisio confirma no modal. A API valida agenda e paciente, escreve `missed`, confere o resultado e registra o usuário responsável. **Confirmado** segue aguardando liberação da recepção.

A API de início usa o agendamento do paciente na agenda explicitamente vinculada, confere a janela e a situação no Stenci e envia somente `in_attendance` pelo contrato de atualização parcial do calendário. Uma leitura do agendamento confirma o resultado. O fisioterapeuta finaliza pela evolução. A visualização administrativa continua somente em consulta e prévia.

A aba Produção e o resumo compartilhado usam apenas registros `finished` coletados do Stenci. A quantidade de sessões mantém a classificação existente de procedimentos. Após finalizar a evolução, o Realmed solicita nova coleta do dia. A agenda Stenci também passa a mostrar o status usado como base operacional para o repasse.

## Restrição configurável para evolução — 23/11/2026

Atualização de 26/11/2026: Configurações → Modo fisioterapeuta apresenta **Permitir evoluir paciente fora do horário**. Desmarcada salva `CURRENT_SESSION`, bloqueando abertura/evolução fora da sessão atual na agenda do tablet e na API. Marcada exibe as três janelas adicionais; ao habilitar pela primeira vez sugere Sem restrição, e alternar o controle preserva a seleção em memória. Nenhuma configuração existente é alterada ao abrir a tela. Reutiliza o mesmo endpoint, revisão, auditoria e validação clínica no servidor, sem nova permissão ou migration. Reconsultar/retornar à agenda carrega a regra salva; gravações sempre revalidam a regra atual.

Configurações → Modo fisioterapeuta define a janela em que o fisioterapeuta pode abrir o atendimento e registrar a evolução. O padrão preservado é **Apenas do horário atual**, correspondente à sessão agrupada em andamento. As opções são:

- **Apenas do horário atual:** somente a sessão em andamento, com início inclusivo e fim exclusivo.
- **Horário atual e os colados nele:** sessão atual e as sessões imediatamente anterior/posterior quando seus limites se encostam, sem intervalo e na mesma agenda. Não percorre uma cadeia inteira de sessões consecutivas nem mistura agendas.
- **Do dia:** todos os atendimentos da data atual segundo o relógio do servidor em America/Sao_Paulo.
- **Sem restrição:** remove o limite de data/horário, mas continua exigindo o usuário ativo, o vínculo com o fisioterapeuta e a agenda explicitamente associada.

A configuração é exclusiva de admin/masteradmin, persistida com revisão e auditoria. Interface e API usam a mesma regra; abrir o detalhe e todas as consultas/prévias/gravações clínicas revalidam a política no servidor. Alterar a regra durante um atendimento não autoriza uma gravação já fora da nova janela. Relógio ausente continua bloqueando as políticas dependentes de horário/data. A visualização administrativa mantém sua exceção de horário e continua somente leitura. Esta decisão substitui a abertura normal sempre fixa na sessão atual descrita abaixo; agrupamento, fuso, escopo de agenda e relógio do servidor permanecem os mesmos.

## Pacientes sem informações de contato — 19/11/2026

O modo fisioterapeuta e sua visualização administrativa não expõem telefone, celular, e-mail, endereço, WhatsApp ou qualquer outro meio de contato do paciente. A restrição é aplicada na API antes da resposta, e não apenas ocultada na interface. Agenda, busca de pacientes e detalhe do atendimento mantêm somente identificação assistencial mínima, convênio, horários, serviços e histórico operacional necessário ao atendimento. Os contratos Stenci podem retornar dados adicionais, mas eles são descartados na projeção específica deste modo. Outros módulos administrativos com permissões próprias não são alterados.

## Prévia de evolução, contador Stenci e avaliação — 19/11/2026

Ver [EVOLUCAO_FISIOTERAPEUTICA.md](EVOLUCAO_FISIOTERAPEUTICA.md). Agenda/detalhe mostram bundle.current/total; igualdade identifica a última sessão prevista. No tablet, o questionário usa três perguntas fechadas por etapa e avança automaticamente após três escolhas, com retorno sempre disponível. São três etapas na sessão rotineira e uma quarta reavaliação na última sessão prevista. A versão final é determinística, abre para edição e recebe no servidor nome/CREFITO/UF do fisioterapeuta autenticado, embora a conexão Stenci seja compartilhada. Confirmar cria e finaliza um prontuário imutável no Stenci; duplo envio reutiliza a associação única do agendamento. Somente após `finished` o snapshot cifrado fica disponível em consulta e no app do paciente. Rascunho permanece apenas na memória.

## Sessões com encaixes isolados — 12/11/2026

Atualizado em 19/11/2026: os horários/posições retornados pelo calendário servem exclusivamente para detectar os limites das sessões. A lista de pacientes é independente e reúne todos os agendamentos retornados pelo atendimento cujo início esteja dentro da janela detectada, inclusive encaixes e quantidades acima de seis. Esses pacientes adicionais não criam, encurtam ou estendem sessões; o número de posições usado para reconhecer um bloco não é limite de pacientes. `/v1/calendar` continua sendo a fonte das posições e `/v1/calendar/attendances`, restrito à mesma agenda/data e associado por agendamento/paciente/agenda, completa a lista de pacientes.

Os limites passam a considerar blocos de ao menos duas posições distintas consecutivas de um minuto, da mesma agenda/data, incluindo vagas efetivamente retornadas. Horários isolados entre esses blocos são encaixes dentro da janela e não criam uma divisão. A sessão termina no início do próximo bloco consecutivo; o último bloco estima seu fim pelo intervalo entre os dois últimos blocos, ou 45 minutos quando não há intervalo conhecido. Encaixes não participam desse cálculo.

Exemplo: 16:15, 16:16, …, 16:20, encaixe às 16:33 e próximo bloco às 17:00 formam uma sessão 16:15–17:00 com todos os sete pacientes. Às 16:40 todos podem abrir atendimento; às 17:00 essa sessão fecha e abre a próxima. Sem próximo bloco, a previsão de 45 minutos também termina às 17:00, sem encurtar para 16:33. Intervalos de outra duração entre blocos permanecem respeitados.

Horários isolados fora das janelas conhecidas continuam visíveis em sessões estimadas separadas, iniciadas em um horário observado, usando o último intervalo entre blocos consecutivos anteriores ou 45 minutos. Outros isolados dentro dessa previsão pertencem ao mesmo grupo; não estender a sessão anterior nem fabricar posições. Se existir bloco consecutivo antes do término previsto, ele delimita o fim. Agenda sem qualquer sequência usa essa mesma previsão, explicitada como Fim previsto. Não inferir novo intervalo clínico pela distância entre encaixes.

`groupSessions` calcula os mesmos limites usados pela agenda e por `sessionAccess` na API do detalhe. Preservar validações antes/depois da leitura, relógio do servidor, datas/fuso, início inclusivo/fim exclusivo e expiração da tela aberta. Sem alterações de rodízio, capacidade, produção ou gravações Stenci. Testes incluem o encaixe às 16:33 e acesso às 16:40, fim da última sessão, intervalos variáveis, agendas esparsas, isolamento e meia-noite; MySQL/API temporário e teste de toque/expiração no tablet. Esta regra substitui a divisão histórica por todo grupo isolado.

## Horários recolhidos na agenda — 11/11/2026

Todas as sessões iniciam recolhidas, inclusive a atual. Cabeçalho com número, início/fim, agenda, situação e quantidade de pacientes permanece visível; tocar no cabeçalho/seta expande ou recolhe seus pacientes. Botão nativo com aria-expanded/aria-controls permite teclado; sessões expandem independentemente, sem novas consultas. Trocar a data ou retornar à tela reinicia os grupos recolhidos. Atualizar a mesma data ou alternar as abas mantém a escolha em memória, sem armazenamento no navegador. A mudança de horário não expande grupos automaticamente. Expandir sessões anteriores/futuras permite somente consultar seus cards; a abertura do atendimento continua limitada à sessão atual na interface/API.

## Abertura limitada ao horário atual — 11/11/2026

Somente a sessão agrupada atual permite abrir os atendimentos. Considerar início inclusivo/fim exclusivo em America/Sao_Paulo: por exemplo, 13:00–13:45 libera todos os pacientes das posições 13:00…13:05 desde 13:00 e bloqueia exatamente às 13:45. Preservar intervalos variáveis e o fim previsto do último grupo; permitir a janela que atravessa a meia-noite somente até o fim calculado. Dias anteriores/futuros permanecem em consulta da agenda.

groupSessions informa start_minute/end_minute; sessionAccess compartilha a regra de autorização no backend. GET /physio/agenda inclui server_time gerado após a consulta. GET /physio/agenda/:id revalida vínculo e janela antes e depois da leitura do histórico; horário externo retorna 409/PHYSIO_OUTSIDE_SESSION, sem dados do atendimento nem encerramento do login. Ignorar parâmetros de relógio enviados pelo cliente. Nenhuma gravação clínica habilitada; os futuros comandos Stenci devem aplicar essa mesma checagem.

Frontend ancora o relógio em server_time e performance.now, sem usar a data/fuso local para conceder acesso. Atualiza cards a cada segundo, sem requisições periódicas; ao voltar do segundo plano invalida a referência e consulta novamente uma vez. Sem horário válido, abertura indisponível. Cards fora da janela são artigos com aria-disabled, sem link/tabulação/ação; indicam Aguardando horário ou Horário encerrado e mantêm dados/status legíveis. Sessão atual destacada e cards com Abrir. Detalhe já aberto é ocultado por aviso de fora do horário quando a janela termina.

Validação: testes unitários de limites, fuso/data, grupos e meia-noite; MySQL/API temporário para URLs diretas, parâmetros falsificados e expiração durante leitura; frontend/scripts/verify-physio-session-window.cjs para toque, relógio do tablet incorreto, troca automática, segundo plano, detalhe aberto, ausência de horário e zero polling.

## Componentes compactos no tablet — 11/11/2026

Redução aproximada de 30% solicitada pelo usuário para diminuir a ocupação visual da área autenticada. CSS responsivo reduz cabeçalho, abas, campos, cards de pacientes/sessões, indicadores de status, formulário de ajustes, revisão e detalhe/evolução. Agenda, Pacientes, Produção e Configurações usam ações principais/campos de 36 px no tablet, com textos legíveis; a dimensão efetiva varia com o conteúdo e a quebra de linhas. Sem escala global/zoom, sem esconder dados e sem mudar consultas ou gravações. Celular e login facial/câmera mantêm o layout anterior. Validação visual em tablet paisagem/retrato, celular e regressões existentes de agenda/configurações/padrão compartilhado.

## Configurações e pedidos de ajuste de agenda — 11/11/2026

Quarta aba Configurações, ao lado de Agenda, Pacientes e Produção. Ajustes na agenda mostra as sessões com pacientes da data consultada, reutilizando GET /physio/agenda e seus vínculos/agrupamento. Não apresenta esses horários como grade semanal completa nem como disponibilidade. Data vazia, erro e ausência de vínculo têm tratamento distinto; alternar abas não dispara novas consultas.

Formulário permite preparar ajuste pontual (uma data) ou definitivo (vigência e dias da semana), selecionando uma agenda vinculada e a ação Alterar horário, Adicionar horário ou Bloquear horário. Selecionar um horário preenche a referência, mantendo o aviso quando o fim é estimado. Validar períodos positivos de até 24 horas, passagem ao dia seguinte, ao menos um dia no definitivo, motivo e mudança efetiva ao alterar. A consulta de outra data não apaga o pedido em preparação.

**Revisar solicitação** abre o modal com agenda, tipo, vigência, horários e motivo. **Enviar solicitação** grava o pedido no Realmed, registra a autoria e avisa os administradores no sino da barra superior. **Minhas solicitações** apresenta a situação dos últimos pedidos da própria conta. O servidor revalida o vínculo da agenda, aceita apenas hoje ou datas futuras para novos pedidos e evita duplicatas ao repetir o mesmo envio. A visão administrativa do tablet continua apenas para consulta.

Pelo sino, um administrador ativo confere o pedido e seleciona **Autorizar ajuste** ou **Negar ajuste**. **Administração → Gestão de Agendas** mantém a lista paginada de todas as solicitações da unidade, permite pesquisar por fisioterapeuta/agenda, filtrar por situação, conferir os detalhes e registrar a mesma decisão. A negativa é persistida com administrador/data e auditoria; não altera a agenda nem chama o Stenci. Decisões já registradas são idempotentes e não podem ser substituídas pela outra ação concorrente.

Um bloqueio pontual futuro no mesmo dia usa o planejamento existente em **Recepção → Atendimento WhatsApp → Bloqueios de agenda**. Se houver pacientes, o plano registra os casos e os disponibiliza à API existente do parceiro. A execução do bloqueio depende da resolução dos casos e de nova conferência no Stenci. Um período livre segue para a tentativa de bloqueio após a autorização. Adição ou alteração de horários, bloqueio definitivo e período que cruza a meia-noite ficam autorizados para execução manual. A transferência automática entre profissionais com preservação da série continua sujeita ao contrato do Stenci. O pedido por si só não chama o Stenci e não dispara mensagem externa.

## Agenda agrupada e ficha do atendimento — 11/11/2026

O usuário confirmou duração atual de 45 minutos, mas pediu inferir os limites pela agenda para acompanhar alterações. `physioRead` usa o contrato GET `/v1/calendar` já conhecido, retornando campos selecionados do paciente/convênio/serviços e apenas os horários das posições vazias. `physioAgenda.groupSessions` agrupa minutos consecutivos da mesma agenda/data, inclusive posições vagas entre pacientes. Não fabricar vagas, somar capacidade ou misturar agendas. Agendamentos duplicados em várias agendas vinculadas aparecem uma vez; grupos vazios ajudam a delimitar os horários, mas não ocupam cards na tela. Numeração cronológica dos grupos com pacientes.

Atualizado em 12/11: o fim de uma sessão corresponde ao início do próximo bloco de posições consecutivas, ignorando encaixes isolados. Para o último bloco, usa o intervalo entre os dois últimos blocos consecutivos; se só houver um, usa 45 minutos. Ambos os casos mostram Fim previsto; previsão de 45 minutos é indicada explicitamente. Horários esparsos seguem a regra da seção Sessões com encaixes isolados. Não confundir o endDate técnico de um minuto de cada posição com a duração da sessão. Datas/horas em America/Sao_Paulo. Cálculo do rodízio e contagem da produção permanecem independentes.

Paleta da legenda enviada pelo usuário: scheduled/agendado #F1E87A; cancelamentos paciente/profissional #FF9696; confirmed #00B6AE; unsuccessful #8B68CE; in_attendance #20F8FF; waiting #E8A363; missed #F85C5C; finished #3197FF; report #30FF9B; payment #B74AFF; pending #787878; rescheduled #E895FF; screening #B4FF00. Rótulo textual acompanha a cor; estado desconhecido não é apresentado como Agendado. Códigos corroborados pelos contratos anteriores, inclusive `stenci_har_docs.zip`.

Toque no paciente abre `/modo-fisio/atendimentos/:id?date=...`. GET `/api/physio/agenda/:appointmentId` consulta exclusivamente agendas vinculadas e rejeita IDs externos ao recorte; retorna identificação, nascimento informado, convênio, grupo/posição, serviços e até 20 atendimentos operacionais próprios. Esse histórico não é evolução clínica. Alergias não consultadas são identificadas como tal.

Tela tablet com nome destacado, resumo, ficha Anamnese/evolução e histórico. O questionário prepara a evolução em memória; Confirmar e finalizar cria e encerra o prontuário no Stenci com assinatura do fisioterapeuta individual. Não há cronômetro, pausa, exclusão ou salvamento intermediário fictício. Somente o texto confirmado como `finished` recebe snapshot cifrado no Realmed para consulta; nada clínico é gravado no armazenamento do navegador. Alergias e demais comandos continuam dependentes de contratos próprios. Voltar/avançar usa navegador; data da agenda preservada na URL. Troca rápida de data cancela/descarta respostas anteriores, sem ciclo de recarga.

Testes: `backend/test/physio-agenda.test.js`, `deploy/test-physio-shared-access.cjs` e `frontend/scripts/verify-physio-agenda.cjs`, cobrindo intervalos variáveis, vagas intermediárias, último grupo, horários UTC, duplicidade, cores, escopo no servidor, dispositivos e ausência de gravações.

## Conta Realmed, senha e avisos aos administradores — 11/11/2026

Administradores podem criar contas locais, escolher perfil User e vincular o profissional PHYSIOTHERAPIST/CREFITO ativo. Vínculo é individual/único; não exige login próprio no Stenci nem concede permissões nos demais módulos. Cadastro facial fica disponível também para contas locais. A tela facial oferece Entrar com senha: autenticação local com bcrypt, seguida de abertura direta da área do fisioterapeuta. Senhas continuam com os limites de tentativas do login convencional; a regra dez tentativas/um minuto vale somente para o facial.

Login por senha bem-sucedido de fisioterapeuta vinculado gera `PHYSIO_PASSWORD_LOGIN` para os administradores. O sino da barra superior mostra o contador e abre o histórico com usuário, profissional e horário. Leitura independente por administrador; registros persistidos em `system_notifications` e `system_notification_reads`. Consulta a cada 30 segundos em página visível e ao recuperar foco, sem chamadas sobrepostas e respeitando 429. Falhas, facial e renovação da conexão não notificam. Nenhuma mensagem externa é enviada.

`GET /physio/me` revalida usuário/vínculo e informa se a conexão precisa ser criada. `POST /physio/session` usa somente a identidade autenticada e os secrets do servidor; retorna JWT com o mesmo prazo restante, jamais estende a sessão. Renovação automática após reinício preserva a conta Realmed, sem pedir senha compartilhada ao profissional. Cada sid guarda o usuário e profissional; vínculo/situação são revalidados em todas as rotas. Sessões `physio-shared` só atendem chamadas internas com escopo `physio`, rejeitadas pelos endpoints genéricos Stenci. A fila compartilhada serializa operações entre sessões para não sobrepor logins/logoffs da mesma conta externa.

Validação: `deploy/test-physio-shared-access.cjs` usa MySQL temporário e Stenci simulado para cadastro, vínculo, biometria, senha, leitura individual das notificações, revogação, escopo de agenda/paciente/produção e recuperação. `frontend/scripts/verify-physio-password-notifications.cjs` cobre o fluxo de senha, sino responsivo e renovação. A conta configurada no servidor foi validada por autenticação, consulta de agenda e logoff reais, sem alterar atendimentos.

## Acesso facial pelo tablet

O endereço `/modo-fisio/entrar` é público. A câmera frontal do tablet captura quadros durante a validação. O servidor executa detecção, vivacidade passiva e comparação facial; as imagens não são gravadas. O usuário precisa ser ativo, ter perfil `user`, estar vinculado explicitamente a um profissional CREFITO ativo e possuir cadastro facial.

Redesenho de 11/11/2026: uma única área ampla de câmera ocupa o centro da tela, com instrução e ações em uma faixa inferior. Substitui completamente a composição anterior de texto à esquerda e câmera pequena à direita. Priorizar o TCL 8492A em paisagem pela dimensão/orientação da janela, sem depender do tipo de ponteiro. Adaptar também ao celular em retrato; controles principais com pelo menos 48 px e sem corte em janelas baixas.

O fluxo atual é **Ativar câmera → posicionar o rosto → Entrar → verificar → abrir atendimento**. A pedido do usuário em 11/11/2026, remover espera de três segundos e piscada obrigatória. Capturar seis quadros JPEG de largura 480, qualidade 0,82, separados por 120 ms (cerca de 600 ms entre primeiro/último), com novo desafio descartável por tentativa. Não capturar nem autenticar automaticamente ao abrir a câmera, nem repetir tentativas em loop. Prévia espelhada com `object-fit: contain`, sem cortar a imagem capturada; o contorno acompanha as dimensões reais do vídeo, inclusive após girar o dispositivo.

Cancelar continua disponível durante permissão, captura e requisições. Abortar requisições/temporizadores, parar todas as trilhas ao cancelar, navegar ou ocultar a página e ignorar resultados atrasados. Permissão concedida depois do cancelamento também deve liberar a câmera. Limpar quadros/canvas após a operação; não armazenar imagens no navegador. Sucesso mostra confirmação breve e abre a área existente. Falhas de permissão, câmera ausente/ocupada e reconhecimento oferecem orientação e nova tentativa explícita; erros usam notificação global, mantendo a orientação de recuperação na faixa de ações. Respeitar Retry-After no 429, com botão temporariamente indisponível.

Verificação automatizada: `frontend/scripts/verify-physio-login.cjs`, com câmera sintética e APIs interceptadas. Abrange resoluções, ausência de captura automática, sequência de quadros, cancelamento/respostas tardias, permissão negada, retentativa/429, saída da página, sucesso e descarte de mídia. Não usa webcam real nem cria sessões de produção. A calibração física da câmera/posição do tablet continua exigindo teste no dispositivo.

O frontend pode ser instalado como PWA no Android. No Chrome, abra `/modo-fisio/entrar`, use **Instalar app** quando o botão aparecer ou o menu do navegador → **Instalar app**. A tela inicial instalada abre no acesso facial. O service worker mantém somente o shell e os arquivos estáticos do app para abertura offline; nenhuma resposta de API, cadastro de paciente ou dado clínico é armazenado no cache.

O cadastro é feito em Configurações → Usuários. Primeiro associe o usuário ao profissional local; depois capture três imagens (frente, leve esquerda e leve direita). O servidor armazena somente os descritores faciais cifrados com AES-256-GCM em `physiotherapist_face_biometrics`. A chave `REALMED_BIOMETRY_KEY` deve ser uma chave Base64 de 32 bytes, armazenada como segredo de ambiente e mantida em backup seguro. Perder ou substituir a chave torna os cadastros existentes ilegíveis; será necessário recadastrar os rostos. Remover a associação ou bloquear/inativar o usuário apaga o modelo facial.

O reconhecimento usa `@vladmandic/human` 3.3.6 e `@tensorflow/tfjs-node` 4.22.0 no backend. O processamento depende dos modelos locais empacotados pela biblioteca; não baixar modelos dinamicamente no tablet. Atualizações de modelo que mudem os descritores exigem nova versão do modelo e recadastro. A câmera do tablet precisa de origem HTTPS e permissão do navegador.

**Tentativas e pausa — 11/11/2026:** somente o login facial permite dez tentativas sem sucesso por tablet/IP compartilhado. A décima falha inicia uma pausa fixa de 60 segundos e já responde 429 com `Retry-After`; ao terminar, há dez novas tentativas. Pedidos durante a pausa recebem somente o tempo restante, sem prolongá-la. Bloqueia também a emissão de desafios enquanto essa pausa estiver ativa. Login bem-sucedido zera as falhas; solicitação intermediária de piscada, indisponibilidade do servidor/Stenci e leituras ainda em processamento não consomem a cota. Tentativas simultâneas reservam o saldo disponível para impedir ultrapassar dez falhas.

A emissão de desafios mantém proteção separada contra excesso de chamadas: 30 por minuto, com espera restante de no máximo 60 segundos. Esses dois POSTs públicos usam suas proteções próprias, sem a janela geral de 15 minutos da API. A contagem no navegador também é separada da espera dos demais módulos; ao terminar, libera Tentar novamente sem disparar nova leitura automaticamente. Login por usuário/senha e alteração de senha mantêm as regras anteriores. Testes de ciclos, concorrência e isolamento: `backend/test/facial-login-attempts.test.js`, `backend/test/physiotherapist-face-api.test.js` e `frontend/scripts/verify-physio-login.cjs`.

### Reconhecimento ágil — 11/11/2026

- Pré-carregar/aquecer modelos com a amostra embutida da biblioteca ao iniciar a API. Desligar íris e emoções; manter malha facial, alinhamento por rotação, descritor, antifoto, vivacidade e cálculo leve de gestos a partir da malha. Inferência serializada entre logins/cadastros, fila limitada a quatro trabalhos e caches de detecção desativados para não reaproveitar resultados entre pessoas.
- Analisar primeiro início/meio/fim da captura; parar em três quadros válidos e usar no máximo seis análises. Aceitar quadros intermediários ruins, mas exigir pelo menos duas imagens distintas com qualidade, antifoto e vivacidade >= 0,6. Rejeitar múltiplos rostos na imagem analisada. Bytes idênticos não constituem duas confirmações.
- Uma sequência praticamente estática não basta, mesmo que os modelos passivos retornem scores altos. Comparar assinaturas temporárias de luminância central (16×16 blocos) pela correlação normalizada, ignorando mudança global de brilho/contraste; diferença inferior a 0,0005 pede confirmação adicional. Servidor emite outro desafio descartável de 30 segundos vinculado ao modo `blink` e retorna `FACE_MOTION_REQUIRED`. Interface mantém a câmera, explica e aguarda Confirmar com piscada; captura então 16 quadros e o servidor exige sequência olhos abertos → piscada → abertos, além de dois descritores de olhos abertos. Não repetir automaticamente e não aceitar opção do cliente para retirar a exigência. A checagem de movimento bloqueia a amostra estática testada, mas não prova profundidade ou rejeição universal de fotografias/vídeos.
- Comparar cada descritor com os cadastros existentes, mantendo similaridade mínima 0,5 e margem mínima 0,04 entre identidades. Exigir duas confirmações do mesmo usuário e rejeitar identidades conflitantes; um quadro ambíguo não vota. Descartar descritores de consulta, retornos do motor e temporários também em falhas.
- Correção limitada de sombras antes da inferência: medir luminância mediana central, aplicar curva gama entre 0,65 e 1 apenas quando moderadamente escuro (mediana 10–84), preservando altas luzes. Imagens normais e praticamente pretas não são modificadas. Essa compensação não recupera detalhes perdidos no escuro nem garante leitura com janela/sol diretamente atrás. Modelo e vetores de 1024 valores permanecem compatíveis com os cadastros cifrados existentes.
- A verificação passiva substitui o desafio ativo em toda entrada; a piscada fica como confirmação adicional para sequência estática. Mantém filtros probabilísticos contra apresentação de fotos, mas não comprova profundidade física nem oferece a segurança de sensores infravermelhos. A biblioteca descreve limitações dos modelos em [antifoto/vivacidade](https://github.com/vladmandic/human/discussions/206); [Face ID](https://support.apple.com/en-us/102381) usa hardware específico. Não afirmar equivalência nem taxa de acerto validada sem calibração representativa no tablet.

Testes de política/inferência isolada em `backend/test/physiotherapist-face.test.js` cobrem confirmações, ambiguidade, rejeições, repetição, limpeza, limites, concorrência e compensação. Testes sintéticos não medem falsos aceites/rejeições de pessoas reais.

## Identidade e Stenci compartilhado

Cada fisioterapeuta continua sendo um usuário Realmed individual para identificação, auditoria e associação à agenda. A senha e o usuário Stenci usados pelo modo ficam em secrets do servidor `STENCI_FISIO_USERNAME` e `STENCI_FISIO_PASSWORD`; não vão ao navegador, banco ou logs. Essa conta Stenci compartilhada é uma exceção autorizada para o modo de fisioterapia e não muda o login individual do restante do Realmed nem a conta isolada do coletor de faturamento.

Após o reconhecimento, o backend autentica a conta Stenci compartilhada, seleciona a branch Realmed, valida `/v1/me`, confirma o logoff e então cria o JWT Realmed do profissional reconhecido. As credenciais são copiadas para o `StenciSessionStore` criptografado em memória durante a validade do JWT, encerradas no logout/expiração/reinício e usadas em operações com login/logoff temporários.

Para desenvolver o fluxo de login e a montagem das telas antes de configurar a conta compartilhada, `STENCI_FISIO_DEV_BYPASS=true` habilita uma sessão Realmed sem Stenci. O reconhecimento facial, usuário ativo e vínculo ao profissional continuam obrigatórios. Nesse modo, `/physio/me` sinaliza a sessão de desenvolvimento e a interface mostra as abas sem chamar agenda, busca de pacientes ou produção. A variável fica desativada por padrão em `.env.example`. Em produção, a ativação requer também `STENCI_FISIO_DEV_BYPASS_IN_PRODUCTION=true`, para tornar explícita a janela de teste.

## Agenda, pacientes e produção disponíveis

- Agenda lê as agendas associadas explicitamente ao profissional em `physiotherapy_rotation_agendas` e consulta `/v1/calendar` para a data escolhida.
- Busca usa o cadastro de pacientes do Stenci, mas retorna somente pacientes com atendimento nas agendas vinculadas ao profissional, na branch configurada. Histórico filtrado pelas mesmas agendas; consulta também a agenda atual para pacientes ainda não coletados. A busca upstream limita 30 resultados e informa quando é necessário refinar nome/CPF. Atendimentos compartilhados usam `schedule_memberships`, sem expor nomes de outras agendas nem contar duas vezes.
- Produção soma os registros já coletados em `billing_stenci_appointments` no período informado. O resumo compartilhado pelo tablet não inclui dados de pacientes.
- O acesso facial também pode ser alcançado pela área autenticada e pelo link da tela de login regular. Contas locais usam a própria senha Realmed como alternativa; contas Stenci existentes continuam com seu login regular.

## Operações Stenci ainda pendentes de contrato

Evolução textual agora usa os contratos confirmados de criar, atualizar, finalizar, listar e consultar prontuários. Continuam pendentes contratos para pausar/apagar prontuário, alergias, outros comandos clínicos e alterações independentes do status da agenda; não inventar essas operações.

## Configuração de ambiente

```dotenv
STENCI_FISIO_USERNAME=
STENCI_FISIO_PASSWORD=
STENCI_FISIO_DEV_BYPASS=false
STENCI_FISIO_DEV_BYPASS_IN_PRODUCTION=false
REALMED_BIOMETRY_KEY=
```

Gere `REALMED_BIOMETRY_KEY` com 32 bytes aleatórios codificados em Base64, por exemplo `openssl rand -base64 32`. Use secrets do servidor em produção; não coloque valores reais em `.env.example`, imagens, frontend ou repositório.
