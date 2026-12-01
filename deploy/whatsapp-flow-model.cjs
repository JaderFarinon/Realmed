// Flow only. IDs are cross-referenced by the separate partner API guide.
const pages = []
function page(id, title, subtitle, nodes, edges) { pages.push({ id, title, subtitle, nodes: nodes.map(([key, kind, col, row, text]) => ({ key, kind, col, row, text })), edges }) }
page('A', '01 · Atendimento e agendamento de avaliação', 'Da intenção à confirmação reconciliada · opções reais e revisão antes da gravação', [
 ['01','end',2,0,'Paciente pede avaliação'], ['02','message',2,1,'Apresentar Realmed e perguntar unidade / convênio / plano'],
 ['03','process',2,2,'Consultar opções habilitadas pela clínica'], ['04','decision',2,3,'Unidade, convênio e serviço disponíveis?'],
 ['05','human',0,3,'Recepção verifica cobertura ou atendimento particular'], ['06','message',2,4,'Confirmar unidade, data e preferência de horário'],
 ['07','process',2,5,'Consultar grade real de 20 min; antecedência de 2 h'], ['08','decision',2,6,'Existe horário compatível?'],
 ['09','message',0,6,'Oferecer outra data ou ajuda da recepção'], ['10','decision',0,7,'Aceita tentar outra data?'],
 ['11','message',2,7,'Apresentar horários; paciente escolhe uma opção'], ['12','message',2,8,'Pedir CPF; validar formato e consultar cadastro'],
 ['13','decision',2,9,'Paciente já cadastrado?'], ['14','message',0,9,'Pedir nascimento; validar antes de revelar dados existentes'],
 ['15','decision',0,10,'Nascimento confere?'], ['16','message',2,10,'Paciente novo: nome, nascimento, celular e sexo biológico'],
 ['17','message',2,11,'Conferir convênio / carteirinha / validade quando exigidos'], ['18','process',2,12,'Preparar dados em memória; consultar vaga, profissional e preço atuais'],
 ['19','decision',2,13,'Dados, vaga e valor consistentes?'], ['20','human',4,13,'Recepção confere cadastro, tabela, grade ou indisponibilidade'],
 ['21','message',2,14,'Apresentar data, horário, unidade, endereço e eventual valor particular'], ['22','decision',2,15,'Paciente confirma esta proposta?'],
 ['23','message',0,15,'Ajustar dados ou trocar a data; descartar proposta antiga'], ['24','process',2,16,'Revalidar proposta e configuração; registrar operação com chave única'],
 ['25','process',2,17,'Reconsultar CPF e vaga; criar agendamento; consultar agenda após gravar'],
 ['26','decision',2,18,'Resultado da gravação?'], ['27','message',0,19,'Conflito ou preço alterado: explicar e oferecer novas opções'],
 ['28','process',4,18,'Resultado incerto: consultar a operação; nunca criar outra chave para repetir'],
 ['29','human',4,20,'Recepção confere se houve gravação / duplicidade no Stenci'],
 ['30','message',2,19,'Informar confirmação somente após sucesso reconciliado'], ['31','end',2,20,'Avaliação agendada; próxima rotina: confirmação / lembrete'],
 ['32','human',0,12,'Limite de tentativas, dados incompatíveis ou pedido de ajuda: recepção'],
 ['33','end',0,17,'Paciente preferiu encerrar; respeitar decisão'],
], [['01','02'],['02','03'],['03','04'],['04','05','Não'],['04','06','Sim'],['06','07'],['07','08'],['08','09','Não'],['09','10'],['10','06','Sim: nova data'],['10','05','Quer ajuda'],['10','33','Não quer seguir'],['08','11','Sim'],['11','12'],['12','12','CPF inválido: corrigir'],['12','13','CPF válido'],['13','14','Sim'],['13','16','Não'],['14','15'],['15','14','Não: nova tentativa'],['15','32','Limite / ajuda'],['15','17','Sim'],['16','17'],['17','18'],['18','19'],['19','20','Não: conferência'],['19','27','Vaga ocupada'],['19','21','Sim'],['21','22'],['22','23','Quer ajustar'],['23','06','Nova escolha'],['22','33','Desistiu'],['22','24','Sim, explicitamente'],['24','25'],['25','26'],['26','30','Sucesso reconciliado'],['26','27','Conflito antes de gravar'],['27','06','Tentar outra opção'],['26','28','Timeout / duplicidade / incerto'],['28','30','Operação já concluída'],['28','29','Pendente ou ambígua'],['30','31']])
page('C','02 · Confirmação de agenda e lembrete do dia','Rotina diária consultada pela Omnvye · confirmação sem prazo de expiração',[
 ['01','end',2,0,'Horário diário de confirmação definido pela equipe'], ['02','process',2,1,'Buscar agendados de hoje e amanhã'], ['03','decision',2,2,'Coleta completa e dados de envio válidos?'],
 ['04','human',0,2,'Conferir coleta, telefone, modalidade e local / endereço'], ['05','decision',2,3,'Contato permitido e mensagem ainda não enviada?'],
 ['06','end',0,3,'Não enviar duplicado nem para contato que recusou mensagens'], ['07','process',2,4,'Conferir situação atual do agendamento no Stenci'],
 ['08','decision',2,5,'Continua agendado e futuro?'], ['09','end',0,5,'Excluir deste envio; preservar a situação atual'],
 ['10','message',2,6,'Enviar data, hora, unidade e endereço; pedir confirmação'], ['11','decision',2,7,'Qual foi a resposta?'],
 ['12','process',0,8,'Confirmar: gravar situação confirmado'], ['13','message',2,8,'Cancelar: oferecer uma alternativa de data, sem impedir o cancelamento'],
 ['14','human',4,8,'Remarcar: recepção assume com contexto e opções do paciente'], ['15','decision',2,9,'Quer remarcar ou cancelar este horário?'],
 ['16','process',2,10,'Cancelamento explícito: gravar cancelado pelo paciente'], ['17','decision',0,10,'Gravação reconciliada?'],
 ['18','message',0,11,'Informar confirmação ao paciente'], ['19','message',2,11,'Informar cancelamento; histórico preservado'],
 ['20','human',4,11,'Escolher vaga real; remarcar no Stenci ou usar comando autorizado'],
 ['21','message',4,6,'Pergunta / resposta não compreendida: esclarecer ou chamar recepção'],
 ['22','end',4,4,'Sem resposta: permanece pendente, sem cancelar nem expirar'],
 ['23','process',4,10,'Falha / timeout: seguir recuperação da página 08'],
 ['24','end',2,13,'Horário diário do lembrete definido pela equipe'], ['25','process',2,14,'Buscar confirmados de hoje; deduplicar por data / hora / finalidade'],
 ['26','process',2,15,'Conferir ao vivo se continua confirmado e futuro'], ['27','decision',2,16,'Pode enviar lembrete?'], ['28','end',0,16,'Sem lembrete para cancelado, passado ou já enviado'],
 ['29','message',2,17,'Enviar lembrete com local e orientação aprovada'], ['30','decision',2,18,'Paciente mudou de intenção?'], ['31','end',2,19,'Lembrete concluído'],
], [['01','02'],['02','03'],['03','04','Não'],['03','05','Sim'],['05','06','Não'],['05','07','Sim'],['07','08'],['08','09','Não'],['08','10','Sim'],['10','11'],['11','12','Confirmar'],['11','13','Cancelar'],['11','14','Remarcar'],['11','22','Silêncio'],['22','11','Resposta tardia: revalidar situação'],['11','21','Outra / dúvida'],['21','11','Esclarecida'],['21','14','Ajuda humana'],['13','15'],['15','14','Remarcar'],['15','16','Cancelar'],['12','17'],['17','18','Sim'],['17','23','Não'],['16','19','Sucesso reconciliado'],['16','23','Falha / incerto'],['14','20'],['20','23','Falha / incerto'],['20','18','Remarcação reconciliada'],['24','25'],['25','26'],['26','27'],['27','28','Não'],['27','29','Sim'],['29','30'],['30','31','Não / agradeceu'],['30','11','Cancelar / remarcar / dúvida']])
page('F','03 · Faltas, retomada, retenção e desistência','Contato individual após critério de faltas · nenhuma sessão futura é cancelada por silêncio',[
 ['01','end',2,0,'Omnvye executa rotina diária após coleta'], ['02','process',2,1,'Criar / recuperar lote de faltas na data e ler casos'], ['03','decision',2,2,'Cobertura completa e caso elegível?'],
 ['04','human',0,2,'Tratar coleta incompleta; aguardar e consultar novamente'], ['05','decision',2,3,'Contato permitido e sem conversa duplicada em andamento?'], ['06','end',0,3,'Não enviar; aguardar conversa existente ou respeitar recusa'],
 ['07','message',2,4,'Contatar paciente com acolhimento e perguntar sobre continuidade'], ['08','process',2,5,'Registrar envio real com identificador da mensagem'], ['09','decision',2,6,'Resposta do paciente?'],
 ['10','process',0,7,'Quer continuar: registrar escolha e consultar faltas / futuros / padrão habitual'], ['11','message',2,7,'Quer parar: entender motivo e oferecer alternativa uma vez, sem pressionar'],
 ['12','human',4,7,'Dúvida, pedido de ajuda ou resposta não compreendida: recepção'],
 ['13','message',0,8,'Perguntar se mantém dias e horários habituais; consultar vagas reais'], ['14','decision',2,8,'Aceita tentar alternativa?'],
 ['15','decision',0,9,'Há vagas adequadas?'], ['16','message',0,10,'Apresentar uma reposição para cada falta; preservar futuros'],
 ['17','message',2,10,'Oferecer outros dias / horários ou ajuda da recepção'], ['18','decision',0,11,'Paciente aprova todas as reposições?'],
 ['19','process',0,12,'Gravar reposições com chaves por item; conferir cada resultado'], ['20','decision',0,13,'Todas reconciliadas?'],
 ['21','end',0,14,'Retomada concluída; manter faltas no histórico'],
 ['22','process',2,9,'Mantém desistência: registrar escolha e consultar sessões futuras'], ['23','message',2,11,'Apresentar sessões futuras selecionadas e pedir autorização para cancelar'],
 ['24','decision',2,12,'Cancelamento explicitamente autorizado?'], ['25','process',2,13,'Cancelar somente as selecionadas; preservar histórico'],
 ['26','decision',2,14,'Cancelamento completo?'], ['27','end',2,15,'Informar desistência registrada e resultado; equipe acompanha o caso'],
 ['28','human',4,13,'Resultado parcial / incerto: consultar operações e conferir com recepção'],
 ['29','end',4,5,'Sem resposta: não cancelar; conversa permanece pendente'], ['30','process',4,3,'Rotina consulta pendências após prazo de faltas definido pela equipe'],
 ['31','human',4,1,'Recepção revisa relatório; decide novo contato respeitando preferência'],
], [['01','02'],['02','03'],['03','04','Não'],['04','02','Coleta regularizada'],['03','05','Sim'],['05','06','Não'],['05','07','Sim'],['07','08'],['08','09'],['09','10','Continuar'],['09','11','Parar'],['09','12','Ajuda / outra'],['09','29','Silêncio'],['29','30','Prazo do contato de faltas'],['30','31'],['29','09','Resposta posterior'],['10','13'],['13','15'],['15','16','Sim'],['15','17','Não'],['17','13','Aceita outras opções'],['17','12','Quer ajuda / não encontrou'],['16','18'],['18','13','Ajustar proposta'],['18','19','Sim'],['18','12','Não quer / ajuda'],['19','20'],['20','21','Sim'],['20','28','Não: parcial / incerto'],['11','14'],['14','10','Sim'],['14','22','Não, quer parar'],['22','23','Há sessões futuras'],['22','27','Nenhuma sessão futura'],['23','24'],['24','25','Sim'],['24','12','Não / indeciso'],['25','26'],['26','27','Sim'],['26','28','Não'],['12','09','Recepção devolve decisão do paciente']])
page('P','04 · Pesquisa após conclusão','Conclusão operacional pelo contador Stenci · pesquisa não declara alta clínica',[
 ['01','end',2,0,'Rotina diária: referência ontem em São Paulo'], ['02','process',2,1,'Criar / recuperar lote de conclusões e consultar pacientes'], ['03','decision',2,2,'Coleta completa e conclusão explícita?'],
 ['04','human',0,2,'Conferir cobertura; não inferir alta por sessões soltas'], ['05','decision',2,3,'Telefone, preferência e deduplicação permitem contato?'], ['06','end',0,3,'Não enviar pesquisa duplicada ou não autorizada'],
 ['07','message',2,4,'Convidar para avaliar a Realmed; explicar que a participação é opcional'], ['08','decision',2,5,'Aceita responder?'], ['09','end',0,5,'Recusa / silêncio fica na conversa da Omnvye'],
 ['10','message',2,6,'Perguntar nota da estrutura, de 1 a 5'], ['11','message',2,7,'Perguntar nota do atendimento, de 1 a 5'],
 ['12','message',2,8,'Perguntar nota dos profissionais, de 1 a 5'], ['13','message',2,9,'Perguntar avaliação geral, de 1 a 5'],
 ['14','message',2,10,'Perguntar quanto recomenda a clínica: nota de 1 a 10'], ['15','message',2,11,'Oferecer comentário opcional; paciente pode pular'],
 ['16','decision',4,8,'Resposta válida para a pergunta atual?'], ['17','message',4,9,'Explicar escala / opções; repetir somente a pergunta atual'],
 ['18','process',2,12,'Gravar pesquisa completa com identificador único do evento'], ['19','decision',2,13,'Resposta salva / repetição idêntica?'],
 ['20','human',4,13,'Falha ou evento com conteúdo divergente: conferir antes de reenviar'],
 ['21','message',2,14,'Agradecer e oferecer ajuda caso relate problema ou peça atendimento'], ['22','decision',2,15,'Paciente deseja falar com a equipe?'],
 ['23','human',4,15,'Recepção assume com autorização e contexto da conversa'], ['24','end',2,16,'Pesquisa concluída'],
], [['01','02'],['02','03'],['03','04','Não'],['04','02','Coleta regularizada'],['03','05','Sim'],['05','06','Não'],['05','07','Sim'],['07','08'],['08','09','Não / silêncio'],['08','10','Sim'],['10','11','Nota válida'],['11','12','Nota válida'],['12','13','Nota válida'],['13','14','Nota válida'],['14','15','Sim ou não'],['10','16','Dúvida / inválida'],['11','16','Dúvida / inválida'],['12','16','Dúvida / inválida'],['13','16','Dúvida / inválida'],['14','16','Dúvida / inválida'],['16','17','Não'],['16','15','Sim: continuar da pergunta atual'],['17','10','Voltar à pergunta atual (10–14)'],['15','18','Comentário ou pular'],['18','19'],['19','20','Não'],['20','18','Falha de resposta: mesmo evento e conteúdo'],['19','21','Sim'],['21','22'],['22','23','Sim'],['22','24','Não']])
page('V','05 · Avaliou e não começou o tratamento','Prazo definido em Configurações · retenção sem assumir motivo nem criar sessões automaticamente',[
 ['01','end',2,0,'Omnvye executa consulta diária de conversão'], ['02','process',2,1,'Ler habilitação, prazo e janela salvos nas Configurações'], ['03','decision',2,2,'Rotina habilitada?'], ['04','end',0,2,'Sem contato enquanto desabilitada'],
 ['05','process',2,3,'Buscar avaliação mais recente finalizada; excluir sessão posterior ativa ou finalizada'], ['06','decision',2,4,'Cobertura completa e prazo atingido?'], ['07','end',0,4,'Aguardar prazo; coleta incompleta exige conferência'],
 ['08','decision',2,5,'Telefone válido, contato permitido e conversa ainda não iniciada?'], ['09','end',0,5,'Evitar novo contato para a mesma avaliação / conversa ativa'],
 ['10','message',2,6,'Perguntar se precisa de ajuda para começar o tratamento'], ['11','decision',2,7,'Qual a necessidade do paciente?'],
 ['12','message',0,8,'Horários / disponibilidade: perguntar preferências e limitações'], ['13','human',2,8,'Guia / autorização / cobertura: recepção verifica caso real'],
 ['14','message',4,8,'Não quer começar: acolher motivo e oferecer alternativa sem pressão'], ['15','human',0,10,'Equipe agenda tratamento conforme avaliação, guia e disponibilidade reais'],
 ['16','decision',4,9,'Quer ajuda ou prefere encerrar?'], ['17','end',4,11,'Respeitar desistência ou preferência por contato posterior'],
 ['18','end',2,5,'Sem resposta: manter histórico na Omnvye; não criar nova tentativa automaticamente'],
 ['19','human',2,10,'Dúvida clínica / outra necessidade: equipe responsável assume'], ['20','end',2,12,'Acompanhamento registrado na conversa da Omnvye'],
], [['01','02'],['02','03'],['03','04','Não'],['03','05','Sim'],['05','06'],['06','07','Não'],['06','08','Sim'],['08','09','Não'],['08','10','Sim'],['10','11'],['11','12','Horários'],['11','13','Guia / liberação'],['11','14','Desistiu / depois'],['11','19','Outra / ajuda humana'],['11','18','Silêncio'],['18','11','Resposta posterior'],['12','15'],['13','15','Liberado para agendar'],['13','20','Pendência em acompanhamento'],['14','16'],['16','19','Quer ajuda'],['16','17','Encerrar / depois'],['15','20'],['19','20']])
page('B','06 · Bloqueio solicitado pelo fisioterapeuta e desbloqueio','Paciente a paciente primeiro · o bloqueio só é efetivado quando o período estiver livre',[
 ['01','end',2,0,'Fisioterapeuta pede bloqueio; equipe registra período e motivo'], ['02','process',2,1,'Consultar período e congelar lista dos pacientes afetados'], ['03','decision',2,2,'Há pacientes no período?'],
 ['04','process',0,3,'Período livre: reconsultar e tentar bloquear'], ['05','process',2,3,'Omnvye lê planejamento e lista de pacientes'], ['06','process',2,4,'Selecionar próximo caso ainda não resolvido'],
 ['07','decision',2,5,'Pode contatar o paciente?'], ['08','human',0,5,'Sem telefone / recusa de mensagens: equipe contata por meio adequado'],
 ['09','message',2,6,'Explicar indisponibilidade e perguntar como deseja seguir'], ['10','decision',2,7,'Qual escolha do paciente?'],
 ['11','process',0,8,'Aceita substituto: registrar escolha e consultar agendas compatíveis'], ['12','process',2,8,'Mantém fisio: consultar novas datas com o mesmo profissional'],
 ['13','human',4,8,'Sem resposta / não aceita opções / pede ajuda: recepção assume'], ['14','decision',2,9,'Vagas reais compatíveis encontradas?'],
 ['15','message',0,10,'Oferecer outras datas / profissional; paciente decide'], ['16','message',2,10,'Apresentar proposta individual sem cancelar o original'],
 ['17','decision',2,11,'Paciente confirma o novo horário?'], ['18','process',2,12,'Remarcar ou transferir; reconciliar novo horário antes de cancelar o original'],
 ['19','decision',2,13,'Caso resolvido no Stenci?'], ['20','process',0,14,'Conferir solução manual antes de marcar caso resolvido'],
 ['21','human',4,13,'Parcial / incerto: conferir operações; não repetir automaticamente'],
 ['22','decision',2,14,'Restam casos pendentes?'], ['23','process',2,15,'Reconsultar período inteiro antes de finalizar'],
 ['24','decision',2,16,'Período está realmente livre?'], ['25','process',0,16,'Atualizar lista: novos pacientes / casos não resolvidos'],
 ['26','process',2,17,'Criar bloqueio e conferir na agenda'], ['27','decision',2,18,'Bloqueio reconciliado?'], ['28','end',2,19,'Período bloqueado'],
 ['29','end',4,15,'Equipe pede desbloqueio de período já bloqueado'], ['30','process',4,16,'Validar que é bloqueio sem paciente e remover somente esse bloqueio'],
 ['31','decision',4,17,'Agenda confirmou remoção?'], ['32','end',4,18,'Período desbloqueado'],
], [['01','02'],['02','03'],['03','04','Não'],['03','05','Sim'],['04','26','Livre na nova consulta'],['04','05','Surgiu paciente'],['05','06'],['06','07'],['07','08','Não'],['07','09','Sim'],['08','20','Equipe resolveu no Stenci'],['09','10'],['10','11','Substituto'],['10','12','Mesmo fisio'],['10','13','Ajuda / nenhuma / silêncio'],['11','14'],['12','14'],['14','15','Não'],['15','10','Aceita tentar alternativa'],['15','13','Não aceita / ajuda'],['14','16','Sim'],['16','17'],['17','10','Quer alterar'],['17','13','Não quer / ajuda'],['17','18','Sim'],['18','19'],['19','21','Não'],['19','22','Sim'],['13','20','Equipe resolveu no Stenci'],['20','22','Conferido'],['20','13','Ainda pendente'],['22','06','Sim: próximo paciente'],['22','23','Não'],['23','24'],['24','25','Não'],['25','06'],['24','26','Sim'],['26','27'],['27','28','Sim'],['27','21','Não / incerto'],['29','30'],['30','31'],['31','32','Sim'],['31','21','Não / incerto']])
page('G','07 · Feriados, campanhas e preferência de mensagens','Feriados e campanhas por consulta às APIs · nenhuma chamada de saída para a Omnvye',[
 ['01','end',0,0,'Rotina diária de feriados'], ['02','process',0,1,'Consultar feriados no horizonte acordado; proposta: 10 dias'], ['03','decision',0,2,'Existe feriado aplicável?'], ['04','end',0,3,'Nenhum aviso nesta execução'],
 ['05','process',1,3,'Buscar agendados e confirmados das datas afetadas; dividir consultas em até 7 dias'], ['06','decision',1,4,'Cobertura e local conferidos?'], ['07','human',0,5,'Equipe confere feriado, unidade e agenda; aviso não bloqueia nem cancela'],
 ['08','process',1,5,'Montar contatos afetados; deduplicar por paciente / agendamento / feriado'], ['09','end',4,0,'Campanha criada e aprovada pela equipe Realmed'],
 ['10','process',4,1,'Congelar texto, público, revisão, início e prazo final'], ['11','process',4,2,'Omnvye consulta campanhas disponíveis; Realmed devolve as aprovadas e dentro do prazo'],
 ['12','decision',4,3,'Campanha retornada e revisão dentro do prazo?'], ['13','human',5,4,'Revisão inválida / prazo vencido: não enviar; informar equipe'],
 ['14','process',4,4,'Omnvye consulta destinatários da revisão aprovada'], ['15','decision',4,5,'Consulta do público concluída?'],
 ['16','process',5,6,'Omnvye repete somente a consulta com espera controlada; respeita Retry-After e prazo final'],
 ['17','process',2,6,'Antes de enviar: aplicar preferência, consentimento e deduplicação na Omnvye'], ['18','decision',2,7,'Contato autorizado e envio ainda necessário?'],
 ['19','end',0,8,'Suprimir envio; registrar preferência na Omnvye'], ['20','message',2,8,'Enviar texto aprovado pelo canal e template adequados'],
 ['21','decision',2,9,'Resultado do envio?'], ['22','process',0,10,'Falha temporária: repetição técnica controlada pela Omnvye'],
 ['23','end',4,10,'Falha definitiva / bloqueado: registrar no painel da Omnvye; não insistir'],
 ['24','decision',2,11,'Paciente respondeu?'], ['25','end',0,12,'Sem resposta: histórico permanece na Omnvye'],
 ['26','message',2,12,'Interpretar intenção: agendar, remarcar, dúvida ou recusar mensagens'], ['27','decision',2,13,'Qual intenção?'],
 ['28','process',0,14,'Agendar avaliação: seguir página 01'], ['29','human',2,14,'Remarcação / dúvida: recepção assume; seguir página 02 quando aplicável'],
 ['30','process',4,14,'Recusa: registrar preferência de não receber na Omnvye'], ['31','end',4,15,'Comunicações suspensas no alcance definido para a Realmed'],
], [['01','02'],['02','03'],['03','04','Não'],['03','05','Sim'],['05','06'],['06','07','Não'],['06','08','Sim'],['08','17'],['09','10'],['10','11'],['11','12'],['12','13','Não'],['12','14','Sim'],['14','15'],['15','16','Não / falha'],['16','11','Prazo ainda válido'],['16','13','Prazo esgotado'],['15','17','Sim'],['17','18'],['18','19','Não'],['18','20','Sim'],['20','21'],['21','22','Falha temporária'],['22','20','Tentativa permitida; sem duplicar'],['21','23','Falha definitiva / bloqueio'],['21','24','Enviado / entregue / lido'],['24','25','Não'],['24','26','Sim'],['26','27'],['27','28','Avaliação'],['27','29','Remarcar / dúvida'],['27','30','Não receber'],['30','31']])
page('R','08 · Acesso, falhas, repetição e atendimento humano','Regras comuns a todas as jornadas · operação incerta nunca vira uma nova tentativa cega',[
 ['01','end',2,0,'Omnvye inicia rotina ou atende resposta'], ['02','process',2,1,'Login com usuário API; usar token Realmed e conferir saúde e capacidades'],
 ['03','decision',2,2,'API disponível e endpoint autorizado?'], ['04','human',0,2,'401: renovar login; 403: administrador confere endpoints permitidos'],
 ['05','process',4,2,'429: respeitar Retry-After; falha de leitura: repetir com espera controlada'],
 ['06','process',2,3,'Ler dados; exigir cobertura, local e identidade corretos'], ['07','decision',2,4,'Operação é apenas leitura?'],
 ['08','process',0,5,'Leitura falhou: nenhuma ação é considerada concluída'], ['09','message',2,5,'Antes de escrita: obter escolha explícita e revisar dados atuais'],
 ['10','process',2,6,'Criar chave de idempotência estável para esta ação / item'], ['11','process',2,7,'Realmed registra operação e trava local antes de escrever no Stenci'],
 ['12','decision',2,8,'Resultado recebido?'], ['13','end',0,9,'SUCCEEDED: informar somente resultado reconciliado'],
 ['14','process',4,8,'Timeout, conexão perdida ou 409 de operação: consultar a mesma chave'], ['15','decision',4,9,'Estado durável da operação?'],
 ['16','process',4,10,'PENDING: aguardar de forma limitada e consultar novamente'], ['17','human',5,12,'AMBIGUOUS ou pendente prolongado: recepção confere agenda e operação'],
 ['18','message',2,10,'FAILED antes de gravar: explicar conflito / validação e rever proposta'], ['19','decision',2,11,'Paciente quer tentar outra opção?'],
 ['20','process',2,12,'Reiniciar seleção de dados / vaga; nova chave só para nova ação segura'],
 ['21','end',0,12,'Encerrar quando paciente não quer continuar'], ['22','human',0,7,'Pedido do paciente, dúvida ou baixa confiança: recepção assume'],
 ['23','process',4,13,'Operação ausente: aguardar requisição em trânsito; repetir somente mesma chave e corpo'],
 ['24','end',2,14,'Resultado conferido; conversa e auditoria preservadas'],
 ['25','note',0,14,'Trava local protege chamadas da Realmed. Não é reserva atômica no Stenci; recepção pode gravar em paralelo.'],
], [['01','02'],['02','03'],['03','04','Acesso negado'],['03','05','Indisponível / limite'],['05','02','Nova verificação permitida'],['03','06','Sim'],['06','07'],['07','08','Sim, mas leitura falhou'],['08','05','Repetição limitada'],['07','24','Leitura válida: seguir jornada'],['07','09','Não: exige escrita'],['09','10','Escolha confirmada'],['09','22','Ajuda / não compreendeu'],['10','11'],['11','12'],['12','13','Sucesso reconciliado'],['12','14','Timeout / incerto'],['12','18','Falha antes da escrita'],['14','15'],['15','13','SUCCEEDED'],['15','16','PENDING'],['16','14','Consultar novamente'],['16','17','Limite de espera atingido'],['15','17','AMBIGUOUS'],['15','18','FAILED'],['15','23','404: ausente'],['23','14','Conferir mesma chave'],['18','19'],['19','20','Sim'],['19','21','Não'],['20','09','Voltar à jornada de origem'],['13','24'],['17','24','Equipe conferiu resultado'],['22','24','Equipe concluiu atendimento']])
// Each question retries itself; invalid answers must not reset the entire survey.
const survey = pages.find(p => p.id === 'P')
survey.nodes = survey.nodes.filter(n => !['16','17'].includes(n.key))
survey.edges = survey.edges.filter(([a,b]) => !['16','17'].includes(a) && !['16','17'].includes(b))
for (const key of ['10','11','12','13','14']) survey.edges.push([key,key,'Resposta inválida: explicar e repetir'])
pages.find(p => p.id === 'V').nodes.find(n => n.key === '18').col = 4
const appointment = pages.find(p => p.id === 'A')
appointment.nodes.push({ key: '34', kind: 'end', col: 4, row: 15, text: 'Sem resposta: aguardar; a proposta vence em 3 min sem reservar ou gravar' })
appointment.edges.push(['22','34','Silêncio'],['34','18','Retornou: consultar nova proposta'])
const confirmation = pages.find(p => p.id === 'C')
confirmation.nodes.push({ key: '32', kind: 'end', col: 0, row: 12, text: 'Aguardar atendimento; elegível para lembrete do dia' }, { key: '33', kind: 'end', col: 2, row: 12, text: 'Horário cancelado no histórico' })
confirmation.edges.push(['18','32'],['19','33'],['23','14','Recepção acompanha recuperação (página 08)'])
pages.find(p => p.id === 'G').nodes.find(n => n.key === '28').kind = 'end'
// Compact phase layout: choices branch horizontally rather than one long chain of cards.
function positions(id, map) { for (const [key,[col,row]] of Object.entries(map)) Object.assign(pages.find(p=>p.id===id).nodes.find(n=>n.key===key),{col,row}) }
positions('A', { '01':[0,0],'02':[1,0],'03':[2,0],'04':[3,0],'05':[3,1],'06':[2,1],'07':[2,2],'08':[2,3],'09':[0,3],'10':[0,4],'33':[0,5], '11':[2,4],'12':[4,0],'13':[4,1],'14':[6,1],'15':[6,2],'16':[4,2],'17':[4,3],'32':[7,3],'18':[4,4],'19':[4,5],'20':[6,5],'21':[4,6],'22':[4,7],'23':[2,7],'34':[6,7],'24':[4,8],'25':[4,9],'26':[4,10],'27':[2,10],'28':[6,10],'29':[6,11],'30':[4,11],'31':[4,12] })
positions('C', {'24':[6,0],'25':[6,1],'26':[6,2],'27':[6,3],'28':[5,4],'29':[6,4],'30':[6,5],'31':[6,6]})
positions('P', {'10':[0,6],'11':[1,6],'12':[2,6],'13':[3,6],'14':[4,6],'15':[5,6],'18':[2,8],'19':[2,9],'20':[4,9],'21':[2,10],'22':[2,11],'23':[4,11],'24':[2,12]})
const agenda = pages.find(p=>p.id==='C')
agenda.edges = agenda.edges.filter(([from,to])=>!(from==='14'&&to==='20'))
agenda.nodes.push({key:'34',kind:'process',col:5,row:8,text:'Consultar vagas para remarcação na mesma agenda, profissional e plano'}, {key:'35',kind:'decision',col:5,row:9,text:'Há uma vaga compatível?'}, {key:'36',kind:'message',col:6,row:9,text:'Sem vaga: oferecer outra data ou ajuda da recepção'}, {key:'37',kind:'human',col:6,row:11,text:'Recepção verifica alternativas quando não há vaga na agenda atual'})
agenda.edges.push(['14','34'],['34','35'],['35','20','Sim: escolher e confirmar'],['35','36','Não'],['36','34','Consultar outras datas'],['36','37','Ajuda / não quer outra data'])
module.exports = pages
