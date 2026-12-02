<template>
  <PageShell title="Gestão de Tratamentos" subtitle="Regras para a liberação de guias">
    <ScopedParameterRules module="treatments" :defaults="{ validate_authorization_date_order: saved?.validate_authorization_date_order ?? true }">
    <form class="panel grid max-w-3xl gap-4" @submit.prevent="save">
      <h2>Liberação de guias</h2>
      <label class="flex items-start gap-2 font-medium">
        <input v-model="enabled" type="checkbox" class="mt-1" :disabled="loading || saving || !saved" />
        <span>Validar a ordem das datas de liberação</span>
      </label>
      <p class="text-sm text-gray-600">
        Com esta opção ligada, a data da autorização deve ser igual ou posterior à criação do tratamento
        e ao encaminhamento ao convênio. Desligue para registrar liberações retroativas.
      </p>
      <div class="flex justify-end gap-2">
        <button v-if="!saved && !loading" type="button" class="btn-secondary" @click="load">Tentar novamente</button>
        <button type="submit" class="btn-primary" :disabled="loading || saving || !dirty">
          {{ saving ? 'Salvando…' : 'Salvar configuração' }}
        </button>
      </div>
    </form>
    </ScopedParameterRules>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import ScopedParameterRules from '@/components/ScopedParameterRules.vue'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'

interface Settings {
  validate_authorization_date_order: boolean
  revision: number
}

const saved = ref<Settings | null>(null)
const enabled = ref(true)
const loading = ref(true)
const saving = ref(false)
const dirty = computed(() => saved.value !== null && enabled.value !== saved.value.validate_authorization_date_order)
const endpoint = '/treatment-settings'

function useSettings(settings: Settings) {
  saved.value = settings
  enabled.value = settings.validate_authorization_date_order
}

async function load() {
  loading.value = true
  try {
    const { data } = await api.get<Settings>(endpoint)
    useSettings(data)
  } catch {
    notify('Não foi possível carregar a configuração de Gestão de Tratamentos.', 'error')
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!saved.value || !dirty.value || saving.value) return
  saving.value = true
  try {
    const { data } = await api.put<Settings>(endpoint, {
      validate_authorization_date_order: enabled.value,
      revision: saved.value.revision,
    })
    useSettings(data)
    notify('Configuração de liberação atualizada.', 'success')
  } catch (cause) {
    const response = (cause as { response?: { status?: number; data?: { error?: string } } }).response
    notify(response?.data?.error || 'Não foi possível salvar a configuração.', 'error')
    if (response?.status === 409) {
      saved.value = null
      await load()
    }
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
