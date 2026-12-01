<template>
  <PageShell title="Repasses">
    <form class="panel max-w-xl space-y-4" @submit.prevent="save">
      <label class="block">
        Origem do repasse
        <select v-model="origin" class="input mt-1" :disabled="loading || saving">
          <option value="ATTENDANCE">Atendimento</option>
          <option value="BILLING" disabled>Cobrança</option>
          <option value="RECEIPT" disabled>Recebimento</option>
        </select>
      </label>
      <p class="text-sm text-gray-600">Atendimento considera as sessões finalizadas com evolução confirmada. Cobrança e Recebimento ficam disponíveis quando esses fluxos forem integrados aos repasses.</p>
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <button type="submit" class="btn-primary" :disabled="loading || saving || origin !== 'ATTENDANCE'">
        {{ saving ? 'Salvando…' : 'Salvar configuração' }}
      </button>
    </form>
  </PageShell>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import api from '@/plugins/axios'
import { notify } from '@/composables/useNotifications'

const endpoint = '/financial-transfer-settings'
const origin = ref(''), loading = ref(true), saving = ref(false), error = ref('')
onMounted(async () => {
  try { origin.value = (await api.get(endpoint)).data.origin }
  catch { error.value = 'Não foi possível carregar a configuração de repasses.' }
  finally { loading.value = false }
})
async function save() {
  if (loading.value || saving.value || origin.value !== 'ATTENDANCE') return
  saving.value = true
  error.value = ''
  try {
    origin.value = (await api.put(endpoint, { origin: origin.value })).data.origin
    notify('Configuração de repasses salva.', 'success')
  } catch { error.value = 'Não foi possível salvar a configuração de repasses.' }
  finally { saving.value = false }
}
</script>
