# Alterações de 02/12/2026

## Gestão administrativa de solicitações de agenda

- Novo menu **Administração**, com a tela **Gestão de Agendas** para administradores e administradores principais.
- A tela lista as solicitações de ajustes enviadas pelos fisioterapeutas, com paginação, pesquisa, filtro por situação e detalhe completo.
- Solicitações pendentes podem ser autorizadas ou negadas tanto na nova tela quanto no sino de notificações.
- A negativa fica persistida com responsável, data e auditoria. Ela não executa alteração de agenda nem chama o Stenci.
- O backend continua revalidando conta administrativa ativa; nenhum endpoint novo recebe concessão automática para usuários ou contas API.
