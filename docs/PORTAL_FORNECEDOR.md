# Portal do fornecedor

## Conta e isolamento

Configurações → Usuários permite criar o tipo **Fornecedor**. A conta é sempre local do Realmed, com senha própria, perfil técnico `user` e vínculo obrigatório a um fornecedor ativo do cadastro de estoque. O tipo de usuário e o tipo de autenticação não podem ser alterados depois da criação; o fornecedor associado pode ser atualizado por administrador e essa alteração fica na auditoria de usuários.

A conta de fornecedor não recebe matriz de permissões, setor, perfil de estoque ou vínculo de fisioterapeuta. Ao entrar, abre `/fornecedor/pedidos`; o menu mostra somente **Pedidos**, Meu Perfil e Sair. A API aceita para esse token somente `/api/supplier/*` e os endpoints da própria conta em `/api/auth/*`. Links ou chamadas diretas para estoque, tratamentos, faturamento, cadastros, integrações e configurações retornam 403 sem encerrar a sessão.

## Associação e visibilidade dos pedidos

Pedidos de compra ganham fornecedor opcional enquanto estão em rascunho. O comprador pode revisar setor, itens, quantidades, observações e fornecedor; ao usar **Enviar ao fornecedor**, o rascunho e o vínculo são salvos na mesma intenção antes do envio. Rascunhos nunca aparecem no portal.

O fornecedor visualiza somente pedidos enviados cujo `supplier_id` corresponde ao vínculo atual da sua conta. O escopo é revalidado no banco em cada lista, detalhe e gravação; ID de outro fornecedor retorna não encontrado. Pedidos antigos sem fornecedor permanecem preservados como rascunhos internos.

## Negociação e entrega

Para cada item, o fornecedor informa **Disponível**, **Sem estoque** ou **Sugerir substituição**. A substituição exige nome e quantidade sugerida; observação por item é opcional. A primeira resposta também exige previsão de entrega e pode ter observação geral. Ao enviar, o pedido passa para **Aguardando decisão da empresa**.

A empresa analisa cada substituição e escolhe **Aceitar** ou **Recusar**. Só é possível aprovar quando não há item indisponível e todas as substituições estão aceitas. Caso contrário, o comprador devolve o pedido com orientação; ele volta ao fornecedor para nova resposta. Cada nova resposta substitui a disponibilidade operacional anterior, sem apagar o histórico. A negociação também pode ser cancelada pela empresa.

Após a aprovação, o fornecedor atualiza **Em preparação**, **Enviado** e **Entregue**, sem retornar a uma etapa anterior. A previsão continua obrigatória e o código de rastreio é obrigatório ao marcar Enviado. Somente a empresa fecha um pedido entregue. O fechamento não lança nota fiscal, não recebe material e não movimenta saldo; a entrada física continua no fluxo de Notas Fiscais.

## Concorrência e auditoria

Todas as gravações usam a revisão do pedido e rejeitam uma tela desatualizada. O histórico registra autor, origem (empresa/fornecedor), evento, situação anterior/nova e os metadados operacionais necessários. Senhas, tokens e dados de pacientes não entram no histórico. A migration aditiva `20261123000006_supplier_purchase_portal` preserva pedidos, usuários, saldos e notas existentes.

## Verificação

- `deploy/test-inventory.cjs`: banco MySQL temporário; cadastro/vínculo, login local, isolamento, rascunho invisível, resposta, substituição, aprovação, preparação, envio, entrega, fechamento, auditoria e saldo inalterado.
- `backend/test/purchase-order-collaboration.test.js`: datas, textos e progressão monotônica do envio.
- `backend/test/supplier-isolation.test.js`: token de fornecedor limitado ao portal e à própria conta.
- `frontend/scripts/verify-supplier-portal.cjs`: cadastro administrativo, menu isolado, resposta com substituição, bloqueio de rota direta e layouts de 1024/390 px.

