# Avaliação pelo WhatsApp — contrato para Omnvye

Contrato 1.4.0 · 26/11/2026 · APIs para chamadas do consumidor; publicação e teste real de criação/remarcação/cancelamento registrados em deploy/README.md.

Base: `https://realmedapi.qyvia.com.br/api/integrations/whatsapp/v1`.
Faça `POST /api/auth/login` com username/password da conta API, criada com endpoints selecionados pelo administrador. Depois use `Authorization: Bearer <TOKEN_DO_LOGIN_API>`. Guia navegável: `frontend/public/docs/integracao-whatsapp.html`; contrato completo: `whatsapp-realmed-openapi.yaml`.

## Sequência e número de chamadas

Paciente pede avaliação → convênio/plano e data → horários → escolha → CPF → nascimento se já cadastrado → dados necessários → proposta → confirmação explícita → gravação e conferência.

| Passos no draw.io | Endpoint | Quando e o que retorna |
|---|---|---|
| A03 | GET `/evaluations/catalogs` | Unidade, endereço, contato, convênios/planos habilitados, exigências de carteirinha, janela, 20 minutos e antecedência de 120 minutos. Não exige identificação do paciente. |
| A07 | POST `/evaluations/availability` | `{date, insuranceKey}`. Grade real de horários para a data. `reserved=false`: consulta não reserva. Repetir quando escolher outra data. |
| A12 | POST `/evaluations/identify` | `{cpf}`. Retorna `context`, `needsBirthDate`, `expiresInSeconds=1800`; não revela nome/nascimento/telefone de cadastro existente. |
| A14–A15 | POST `/evaluations/birth-date` | Somente cadastro existente. `{birthDate}`; exige `X-Booking-Context`. Após validar, retorna `verified=true` e dados mínimos para conferência. Cinco falhas por CPF bloqueiam por 15 minutos, inclusive trocando de contexto. |
| A16–A17 | POST `/evaluations/details` | `{name,birthDate,phone,gender,insuranceKey,cardNumber,cardExpiry}`. Exige contexto verificado. Nome/nascimento existentes são imutáveis; `name`, `birthDate` e `gender` são necessários para novos cadastros. `gender=female` ou `male`. Apenas prepara em memória. |
| A18–A21 | POST `/evaluations/quote` | `{date,time}` com contexto. Reconsulta configuração, posição, profissional e preço. Retorna `quoteToken`, início/fim, unidade/endereço, valores e expiração em três minutos. Não reserva vaga. |
| A24–A26 | POST `/evaluations/book` | `{quoteToken,confirmed:true}`; contexto e `Idempotency-Key` obrigatórios. Retorna 201 com uma operação `SUCCEEDED` somente após reconciliar. A confirmação inicial cria situação **agendado**; a confirmação de presença posterior é outro fluxo. |
| A28 / R14 | GET `/operations/{operationKey}` | Recupera estado durável sem novo POST, inclusive depois que o contexto efêmero expirou. |

Sem correções, falhas ou troca de data: **6 chamadas para paciente novo; 7 para paciente existente**, além das verificações gerais de implantação e de eventual consulta da operação. As mensagens de conversa, perguntas e decisões não chamam a Realmed por si só. As chamadas internas Realmed → Stenci são responsabilidade da Realmed, não da Omnvye.

Exemplo de consulta de horários:

```http
POST /evaluations/availability
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
Content-Type: application/json

{"date":"2026-12-01","insuranceKey":"<key devolvida por catalogs>"}
```

Depois de identificar o paciente e validar nascimento quando solicitado:

```http
POST /evaluations/details
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
X-Booking-Context: <context recebido>
Content-Type: application/json

{"name":"Paciente de exemplo","birthDate":"1990-01-01","phone":"<celular real com DDD>","gender":"female","insuranceKey":"<key recebida>","cardNumber":"<quando exigido>"}
```

O exemplo de celular é um marcador, não um dado aceito para gravação. Usar o telefone real confirmado com o paciente. Campos opcionais de carteirinha vazios podem ser omitidos; nascimento/validade usam `AAAA-MM-DD`, horário `HH:mm`.

```http
POST /evaluations/quote
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
X-Booking-Context: <context recebido>
Content-Type: application/json

{"date":"2026-12-01","time":"09:00"}
```

Apresentar data, horário, unidade/endereço e eventual valor particular antes de perguntar se o paciente confirma. Não afirmar que uma consulta de vagas reservou horário.

```http
POST /evaluations/book
Authorization: Bearer <TOKEN_EXCLUSIVO_REALMED>
X-Booking-Context: <context recebido>
Idempotency-Key: omnvye-avaliacao-evento-123
Content-Type: application/json

{"quoteToken":"<token recebido em quote>","confirmed":true}
```

## Caminhos de falha e retorno

| Situação | Conduta |
|---|---|
| CPF inválido / nascimento divergente / dado obrigatório | Corrigir a pergunta correspondente; não revelar cadastro existente antes da validação. |
| `BOOKING_BIRTH_LIMIT` / 429 | Respeitar `Retry-After: 900`; oferecer recepção. |
| Contexto expirou / 410 antes da escrita | Reiniciar identificação e conferência. |
| Proposta expirou / preço ou configuração mudou | Pedir nova proposta e obter nova confirmação do paciente. |
| Sem vaga / `STENCI_SLOT_CONFLICT` antes da escrita | Oferecer outras datas; depois de uma operação iniciada, consultar sua chave e reiniciar o contexto para uma nova proposta segura. |
| `BOOKING_POSITION_REVIEW` / `BOOKING_PRICE_REVIEW` / `BOOKING_PATIENT_REVIEW` | Recepção confere grade, tabela ou cadastro. Não substituir preço, plano, profissional ou paciente silenciosamente. |
| `BOOKING_LOCATION_PENDING` / 503 | Administrador precisa preencher/conferir o endereço da avaliação em Configurações de agendamento. Nenhuma proposta confirmável é emitida com endereço vazio. |
| `SUCCEEDED` | Informar o agendamento com o resultado reconciliado. Repetição com a mesma chave/proposta/contexto recupera esse resultado. |
| Timeout, 502, operação `PENDING` ou `AMBIGUOUS` | Consultar `/operations/{operationKey}`. Não criar nova chave nem prometer agendamento. Espera limitada da Omnvye; depois, recepção com chave e contexto operacional. |
| Silêncio / desistência | Não gravar nada. Se voltar depois da expiração da proposta, consultar e revisar novamente. |

O contexto dura 30 minutos e fica somente em memória no servidor. Um reinício pode invalidá-lo. O registro da operação já iniciada é durável. A Omnvye deve guardar a chave da operação no atendimento, sem armazenar credenciais Stenci.

## Limite de concorrência encontrado

O HAR confirmou dois agendamentos diferentes aceitos no mesmo horário pelo Stenci. A Realmed usa trava local, consulta antes da escrita e conferência posterior. Essa proteção não equivale a uma reserva atômica no fornecedor. Se a recepção gravar em paralelo e produzir colisão, o resultado fica incerto para revisão; não há cancelamento automático de nenhum dos agendamentos.

Para avaliação, só é aceita uma posição real integral de 20 minutos. Grade fragmentada em minutos, múltiplos profissionais ambíguos ou preços agregados exigem recepção. A captura foi feita em posição de um minuto da agenda de teste e já permite validar a estrutura de cadastro, preço e agendamento. Não é necessário criar outra faixa ou mudar agendas para reconhecer esse contrato. A resposta real capturada passou pelas validações do conector; a colisão registrada no HAR foi corretamente recusada pela reconciliação.

Os testes locais verificaram paciente novo/existente, repetição da mesma chave, preço alterado, ocupação concorrente e recuperação de resultado incerto. O consumidor pode testar esses cenários chamando as APIs disponibilizadas, respeitando as agendas existentes e usando somente paciente/agenda de teste autorizados. Publicar a Realmed não conecta nem executa o software do parceiro; a publicação é registrada em deploy/README.md. Evidências em `STENCI_AVALIACAO_CONTRATOS.md`.

O portal público usa sua própria confirmação para pacientes. A Omnvye mantém o fluxo autenticado em `/evaluations/book`. Uma avaliação confirmada em qualquer canal cria um tratamento em Recepção, vinculado ao agendamento.
# Atualização de unidades — contrato 1.4.0 (26/11/2026)

O catálogo de avaliação inclui `locations: [{placeId,name,address,scheduleIds}]` para as unidades com agendas explicitamente configuradas. Cada plano informa `placeIds` válidos. Escolher a unidade antes do horário e enviar seu `placeId` em `/availability` e `/details`. Com múltiplas unidades, omitir uma escolha válida retorna `BOOKING_LOCATION_REQUIRED`; plano incompatível retorna `BOOKING_LOCATION_INSURANCE_INVALID`. `/quote` retorna a unidade e o endereço próprios e `/book` usa somente suas agendas. Sem endereço dessa unidade, `BOOKING_LOCATION_PENDING`. `address` legado serve exclusivamente à Matriz; `unitAddresses` registra os endereços por ID Stenci. O limite anterior à Matriz foi substituído pelo pedido do usuário de incluir Hauer e Tatuquara. Configuração efetiva e teste integrado devem ser conferidos separadamente, sem declarar unidades ativadas apenas porque o código passou a suportá-las.

