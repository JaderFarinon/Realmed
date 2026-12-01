# Avaliação Stenci — evidência de 26/11/2026

Origem: `teste bloqueio de agenda ao mesmo tempo.har`, salvo pelo usuário na pasta de testes da Área de Trabalho. O HAR bruto permanece fora do código e do material público: contém dados de pacientes e pode conter informações de sessão. Referências abaixo usam o índice da entrada no arquivo, iniciando em zero.

| Evidência | Entradas | Resultado observado |
|---|---|---|
| Agendas, serviço e planos permitidos | 8, 9, 10 | GET `schedule-expenses`, `schedule-insurance-plans`, `schedules`, 200. |
| Configuração do plano | 29 | GET `/v1/insurances/{insuranceId}/plans/{planId}`, 200. |
| Origem do preço | 31 | GET `/v1/professionals/{professionalId}/expense-prices`, 200. Query: search, insuranceId, planId, date, limit, offset, scheduleId. |
| Cadastro integrado à criação | 35 | POST `/v1/appointments?toCalendar=true`, 200. `patient.id=null`, `canSave=true`; resposta contém novo `patient.id` e novo `id` do agendamento. Não houve POST separado de paciente. |
| Valores | 31 e 35 | `definition.insuranceValue=0` e `particularValue=0` retornados pelo Stenci; resposta `expenses[].pricing.priced=true`, tabela e preço identificados. Zero é permitido somente quando explicitamente retornado. Ausência de valor nunca vira zero. |
| Concorrência | 41 | Nova leitura de `/v1/calendar` contém dois IDs distintos com pacientes distintos às 08h20, ambos `scheduled`, `isSlot=false`, término 08h21. Duas abas da mesma conta aceitaram gravações na mesma posição. |
| Reserva de edição | 21, 33, 37 | POST e DELETE `appointments/{key}/in-use`. Não comprova exclusividade de gravação da vaga. Não é usado como promessa de reserva ao paciente. |

O procedimento observado foi Avaliação Inicial (Ambulatorial), código `50000144`, `expense.type=evaluation`. O corpo inclui agenda, início/fim locais, profissional com especialidade, paciente, convênio/plano, `status=scheduled`, despesa selecionada com quantidade/fator 1, `slot=false`, `reserves=1` e `attendanceMode=in_person`.

No paciente novo foram informados CPF válido, nome, nascimento, sexo e celular fictício. O Stenci exigiu telefone na interface. Endereço, email, filiação e documentos secundários ficaram vazios/nulos. Isso demonstra esse conjunto aceito; não prova que cada campo informado isoladamente é obrigatório. A API Realmed exige nome completo, nascimento, CPF, celular válido e sexo para novos cadastros. Nunca cria CPF ou telefone fictício para um paciente real.

## Limites da evidência e implementação

- A captura contém um plano e profissional de teste. Cada agendamento consulta o preço correspondente ao profissional/plano/agenda/data atuais. Duplicidade de preço, composição agregada ou definição incompleta exige recepção.
- A posição testada tem um minuto. O atendimento de avaliação da Realmed usa 20 minutos. O escritor aceita somente uma posição real e integral de 20 minutos; não inventa `reserves=20`, não transforma uma sequência de minutos em uma reserva e não habilita encaixe no fluxo de avaliação. Uma grade diferente retorna `BOOKING_POSITION_REVIEW`.
- Cadastro existente é reconsultado e preservado com `canSave=false`. A gravação de cadastro existente não foi repetida neste HAR específico; os contratos anteriores de agendamento com paciente existente permanecem a referência dessa parte.
- Não há exclusividade atômica Stenci demonstrada, nem mesmo entre abas da mesma conta. Trava local + consulta antes/depois reduzem o risco e detectam a disputa observada, mas não impedem outra ferramenta de gravar simultaneamente. Uma colisão posterior à criação vira `AMBIGUOUS`, exige conferência e não autoriza cancelamento automático de nenhum paciente.
- Timeout depois de enviar o POST pode significar gravação concluída no fornecedor. Não enviar um segundo POST automaticamente. A operação local fica identificada para acompanhamento.
- Depois de `PENDING`/`AMBIGUOUS`, o horário continua protegido contra outra escrita Realmed mesmo se o TTL técnico da trava vencer. A revisão humana precisa conferir a agenda e a operação; esta versão não oferece liberação cega da trava pelo chatbot.

O contrato de dados foi validado com o HAR existente. Não é necessário alterar a duração da agenda de teste nem solicitar outro HAR somente para reconhecer esse formato. Os 20 minutos continuam sendo uma regra operacional da avaliação; a captura de um minuto não demonstra a execução dessa regra em produção. A homologação técnica local foi concluída e as APIs são fornecidas para o consumidor testar suas chamadas. Não há integração de saída com a Omnvye a conectar para disponibilizar essa entrega. Não equivale a afirmar que o Stenci tem idempotência própria.

O portal público `/agendar-avaliacao` usa o mesmo conector de escrita do parceiro WhatsApp com verificação de contexto e proposta própria.

## Conferência final sem alterar agendas — 26/11/2026

`node deploy/verify-whatsapp-evaluation-har.cjs` lê o HAR localmente, sem chamadas externas. Ele usa as mesmas funções de validação do conector, em vez de apenas comparar nomes de campos. A resposta real da entrada 35 passou na conferência de paciente, agenda, início/fim, situação, quantidade, preço e tabela. A entrada 41 contém dois agendamentos sobrepostos; a reconciliação do conector recusou corretamente esse resultado como sucesso.

Identificação do arquivo conferido: SHA-256 `5550bb6e0b7cf68e9da89acacfba552ff688d34b30c33ac9311d415b3c29b98e`, 44 entradas. O relatório da ferramenta não expõe cabeçalhos, CPF, nome, telefone ou conteúdo clínico.

| Verificação | Resultado |
|---|---|
| Contrato real de criação e preço do HAR | Validado pelas funções do conector; cadastro novo incluído na criação. |
| Colisão real registrada no HAR | Detectada e recusada pela reconciliação. |
| Testes específicos de avaliação, agenda e WhatsApp | Aprovados, incluindo dados existentes protegidos até validar nascimento, preço ausente, alteração de preço, colisão, timeout e consulta de remarcação. |
| Suíte completa do backend | 273 testes aprovados. |
| API HTTP e persistência em banco temporário local | Aprovados: migrações, isolamento da unidade, confirmação, faltas/retomada, pesquisa, bloqueio por paciente, desbloqueio, campanhas e idempotência. Nenhuma chamada externa ao Stenci. |
| OpenAPI e fluxo | 47 operações documentadas; referências e rotas conferidas; oito páginas, 232 etapas e 59 decisões com ramificações. |
| Execução do software WhatsApp do consumidor | Responsabilidade do consumidor, que usa as APIs publicadas. Não foi executado ou conectado software externo nesta revisão. |

Não houve nova coleta nem alteração de agenda nesta revisão. O material não depende de um novo HAR de 20 minutos. Configurações clínicas e exemplos de testes das chamadas estão no guia HTML; a publicação é registrada em deploy/README.md.
