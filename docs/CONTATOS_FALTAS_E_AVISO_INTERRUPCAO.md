# Contatos de faltas e aviso de interrupção — 27/11/2026

Contrato 1.9.0. Esta solicitação retoma a integração antes adiada com Recepção → Auditoria. Apenas o aviso final de interrupção cria a exceção Realmed → Omnvye; confirmações, lembretes, campanhas, feriados e demais públicos continuam consultados pelo parceiro nas APIs.

## Retorno do parceiro

`POST /api/integrations/whatsapp/v1/absence-cases/{caseToken}/contact-events` recebe `externalEventId`, `event`, `occurredAt` com fuso, `messageId` e `errorCode` opcionais. Eventos: SENT, DELIVERED, READ, FAILED e RESPONSE. RESPONSE exige choice CONTINUE_TREATMENT/STOP_TREATMENT/HUMAN_ASSISTANCE/OTHER e aceita text de até 2.000 caracteres. Nunca registrar silêncio como uma decisão do paciente. Somente SENT registra envio e inicia o prazo configurado. Repetição idêntica é idempotente; outro conteúdo com a mesma identificação falha. Respostas atrasadas não substituem decisão mais recente. Endpoints /contact e /response anteriores continuam disponíveis; evitar duplicar respostas entre caminhos.

Cada novo endpoint exige concessão exata em conta LOCAL API ativa. Não conceder permissões automaticamente nem fornecer JWT administrativo ao parceiro. Não associar pessoas por telefone/nome.

## Auditoria

Tabela e detalhe exibem primeiro/último envio, entrega, leitura, resposta e linha do tempo. A aba Contatos mantém o acompanhamento após retirar o paciente da agenda. A correção usa a mesma decisão/episódio existente e revalida antes de cada alteração. A criação do aviso não modifica a decisão nem invalida a proposta por seus próprios recibos.

O usuário confirma a ação CANCEL e o texto exibido quando existe aviso previsto. A recepção pode decidir cancelar sem confirmação prévia do paciente, com motivo e aceite explícito. Se ainda não houver envio registrado e prazo vencido nem desistência, essa decisão manual não cria um aviso automático. A aplicação da auditoria continua respeitando `STENCI_RECEPTION_AUDIT_APPLY_ENABLED`. Ajustes de saldo, status, guia ou excesso não enviam aviso de tratamento interrompido. Cancelamento parcial/incerto fica para conferência, sem mensagem de conclusão. Nenhuma baixa clínica ou liberação de faturamento nova é inferida por este aviso.

## Mensagem e webhook

Mensagem quando a equipe decide interromper após prazo sem resposta:

> Olá, {{nome}}! Como não tivemos a confirmação da continuidade, seu tratamento ficará interrompido por enquanto e os próximos horários desta sequência foram liberados. Quando puder retomar, fale com a nossa recepção para organizarmos os próximos passos. Esperamos ver você em breve! Equipe Realmed.

Quando houve desistência explícita, a introdução passa a “Conforme sua decisão de não continuar neste momento, seu tratamento foi interrompido…”. O texto é exibido antes do aceite.

Em Configurações → Atendimento WhatsApp, o administrador informa a URL HTTPS pública e a chave compartilhada e ativa o envio. Configuração ausente gera WAITING_CONFIGURATION. A chave é cifrada por AES-GCM, vinculada à unidade e à chave do servidor, nunca retornada ao navegador. Não cadastrar URL de exemplo em produção. O parceiro ainda fornecerá o endereço e a chave; transporte real não está homologado.

O POST de saída recebe JSON com eventId (UUID estável), type=TREATMENT_INTERRUPTED, version=1, patientId, bundleId, caseToken, reason, phone atual, message e appointmentIds cancelados. Não inclui CPF ou prontuário. A Realmed confere a conclusão da correção, histórico completo, cancelamentos, respostas e telefone antes de enviar. Novos horários ativos, resposta incompatível ou telefone alterado deixam o caso para revisão.

Cabeçalhos: Content-Type application/json, Idempotency-Key=eventId, X-Realmed-Event-Id=eventId, X-Realmed-Timestamp=Unix em segundos e X-Realmed-Signature=sha256=<HMAC-SHA256 hexadecimal>. A assinatura usa a chave compartilhada sobre timestamp + '.' + corpo bruto UTF-8. Omnvye deve validar assinatura e recência, persistir o pedido, deduplicar por eventId e só então retornar 2xx. Não seguir redirects. DNS público é validado e o endereço resolvido é fixado na conexão, mantendo validação TLS pelo hostname.

Um recibo por proposta é persistido antes das alterações; somente uma correção concluída habilita o envio. Reinício, consultas ou repetição não criam outra mensagem. O worker verifica a fila a cada minuto. Falhas temporárias têm espera progressiva e até oito tentativas, conservando identificação e corpo. Após falha definitiva ou mudança do contexto, a equipe confere; nova tentativa exige confirmação e não é permitida para aviso já enviado/entregue/lido.

## Resultado da mensagem final

`POST /api/integrations/whatsapp/v1/patient-notifications/{eventId}/status` recebe externalEventId próprio para cada recibo, event SENT/DELIVERED/READ/FAILED e occurredAt com fuso. Conta API e permissão própria obrigatórias. Antes de encaminhar o aviso, retorna 409. Recibos repetidos são idempotentes; atrasos não rebaixam READ para SENT. HTTP 2xx do webhook significa ACCEPTED, não entrega ao paciente.

Estados visíveis: aguardando correção/configuração, pendente/tentativa, recebido pela Omnvye, enviado, entregue, lido, falhou ou requer conferência. Não registrar envio real em testes fictícios.

Validação: suíte backend, MySQL descartável com Stenci/webhook simulados, idempotência e isolamento, histórico após cancelamento, ausência de configuração, repetição após timeout com mesmo payload, entrega fora de ordem e bloqueio de aviso em correção parcial. Interface em desktop/tablet/celular; documentação fixa em backend/integration-docs e fluxo separado atualizados.
