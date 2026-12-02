<template>
  <PageShell title="Configurações" subtitle="Administração de usuários e acessos">
    <nav class="grid gap-4 sm:grid-cols-2" aria-label="Opções de configurações">
      <RouterLink to="/configuracoes/whatsapp" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Atendimento WhatsApp</h2><p class="mt-2 text-gray-500">Definir tipos das agendas, endereços e regras de faltas e de lembrete após avaliação.</p>
      </RouterLink>
      <RouterLink to="/configuracoes/agendamento-online" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Agendamento online</h2><p class="mt-2 text-gray-500">Selecionar agendas de avaliação da Matriz, convênios e informações para o paciente.</p>
      </RouterLink>
      <RouterLink to="/usuarios" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Usuários</h2><p class="mt-2 text-gray-500">Cadastrar contas da equipe, fornecedores e API, com os respectivos acessos.</p>
      </RouterLink>
      <RouterLink to="/configuracoes/permissoes" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Permissões</h2><p class="mt-2 text-gray-500">Definir os acessos e as ações permitidas para cada usuário.</p>
      </RouterLink>
      <RouterLink to="/configuracoes/modo-fisioterapeuta" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Modo fisioterapeuta</h2><p class="mt-2 text-gray-500">Permitir ou bloquear a evolução de pacientes fora do horário na agenda do tablet.</p>
      </RouterLink>
      <RouterLink to="/configuracoes/gestao-de-tratamentos" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Gestão de Tratamentos</h2><p class="mt-2 text-gray-500">Configurar a validação de datas na liberação de guias.</p>
      </RouterLink>
      <RouterLink to="/configuracoes/repasses" class="panel block hover:border-brand-300 focus-visible:outline-brand-500">
        <h2>Repasses</h2><p class="mt-2 text-gray-500">Configurar os períodos de referência por convênio.</p>
      </RouterLink>
    </nav>
  </PageShell>
</template>
<script setup lang="ts">
import PageShell from '@/components/PageShell.vue'
</script>
