# Repasses aos fisioterapeutas

Em **Cadastros → Convênios → Repasse**, cada procedimento já vinculado ao convênio pode receber valor unitário negociado, percentual normal e **Adicional Indicação**, com vigência. Para calcular cada atendimento, vale o cadastro vigente na data da sessão. O cadastro permite informar uma vigência retroativa quando o valor daquele período estiver confirmado. Os códigos usados são os que constam no procedimento executado no Stenci.

Em **Novo Tratamento** ou na aba **Recepção** da Gestão de Tratamentos, marque **Tratamento por indicação** e escolha o fisioterapeuta que indicou. A indicação aparece na Recepção após a criação e é herdada pela continuação. O cadastro e as alterações posteriores ficam no histórico do tratamento. Na identificação do ciclo, o vínculo explícito da Auditoria tem prioridade. Sem esse vínculo, a identificação usa paciente, convênio e data quando há somente uma raiz compatível.

Em **Financeiro → Repasses**, selecione o período e o fisioterapeuta. Para cada item de um atendimento confirmado, multiplique o valor negociado pela quantidade registrada no Stenci e pelo percentual aplicável. O principal vai para quem executou. O adicional vai para quem indicou. Quando forem pessoas diferentes, o atendimento aparece nos dois relatórios, com a parcela de cada um. Quando for a mesma pessoa, o relatório soma as duas parcelas. Exemplo com um item de R$ 100,00, principal de 40% e adicional de 10%: R$ 40,00 para quem tratou e R$ 10,00 para quem indicou. O cálculo arredonda cada parcela de cada item para centavos.

O cálculo exige horário `finished` no Stenci e evolução `FINISHED` com vínculo confirmado para a mesma unidade, paciente, agenda, data e profissional. Evoluções registradas diretamente no Stenci podem aparecer como pendentes se o Realmed ainda não puder confirmar seu vínculo. Snapshots antigos sem quantidade só entram no cálculo após a coleta trazer esse dado. Se faltarem vínculo, procedimento ou valor vigente, o atendimento aparece como pendente e fica fora do total. A cobertura da coleta aparece no relatório quando houver dias sem dados completos.

Em **Configurações → Repasses**, a origem disponível é **Atendimento**. **Cobrança** e **Recebimento** aparecem como opções futuras. O relatório apura valores. A transferência bancária não faz parte do fluxo.

O relatório exige a permissão **Financeiro — Repasses**. O cadastro dos valores exige também acesso ao convênio e edição nos dois módulos. A indicação usa as permissões e a proteção da etapa Recepção. Configurar a origem exige perfil administrador.
