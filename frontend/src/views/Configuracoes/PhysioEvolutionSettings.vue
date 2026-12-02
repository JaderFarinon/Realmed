<template>
  <PageShell
    title="Modo fisioterapeuta"
    subtitle="Defina quando o fisioterapeuta pode abrir um atendimento e registrar a evolução."
  >
    <ScopedParameterRules module="physio" :defaults="{ evolution_access_policy: savedPolicy }">
    <form class="panel access-settings" @submit.prevent="save">
      <label class="outside-hours-option" for="allow-evolution-outside-hours">
        <input
          id="allow-evolution-outside-hours"
          v-model="allowOutsideHours"
          type="checkbox"
          :disabled="loading || saving"
        />
        <span>Permitir evoluir paciente fora do horário</span>
      </label>
      <label v-if="allowOutsideHours" for="evolution-access-policy">Janela permitida</label>
      <select
        v-if="allowOutsideHours"
        id="evolution-access-policy"
        v-model="policy"
        class="input"
        :disabled="loading || saving"
      >
        <option v-for="option in outsideHoursOptions" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
      <p class="access-description">{{ selectedOption.description }}</p>
      <p class="access-note">
        A regra continua limitada ao usuário autenticado, ao fisioterapeuta vinculado e às agendas
        associadas a ele. A visualização administrativa permanece somente leitura.
      </p>
      <div class="access-actions">
        <button class="btn" :disabled="loading || saving || !dirty">
          {{ saving ? 'Salvando…' : 'Salvar configuração' }}
        </button>
      </div>
    </form>
    </ScopedParameterRules>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, unref as unwrapNoticeValue } from 'vue'
import PageShell from '@/components/PageShell.vue'
import ScopedParameterRules from '@/components/ScopedParameterRules.vue'
import api from '@/plugins/axios'
import { useFeedback } from '@/composables/useNotifications'
import type { PhysioEvolutionAccessPolicy } from '@/utils/physioAgenda'

const options: Array<{ value: PhysioEvolutionAccessPolicy; label: string; description: string }> = [
  { value: 'CURRENT_SESSION', label: 'Apenas do horário atual', description: 'Libera somente os pacientes da sessão que está em andamento.' },
  { value: 'CURRENT_AND_ADJACENT', label: 'Horário atual e os colados nele', description: 'Libera também a sessão imediatamente anterior e a posterior quando não há intervalo, na mesma agenda.' },
  { value: 'DAY', label: 'Do dia', description: 'Libera todos os atendimentos da data atual, conforme o relógio do servidor em São Paulo.' },
  { value: 'UNRESTRICTED', label: 'Sem restrição', description: 'Remove o limite de data e horário, preservando o vínculo do fisioterapeuta e das agendas.' },
]
const policy = ref<PhysioEvolutionAccessPolicy>('CURRENT_SESSION')
const previousOutsidePolicy = ref<PhysioEvolutionAccessPolicy>('UNRESTRICTED')
const outsideHoursOptions = options.filter(option => option.value !== 'CURRENT_SESSION')
const allowOutsideHours = computed({
  get: () => policy.value !== 'CURRENT_SESSION',
  set: (allowed: boolean) => {
    if (allowed) policy.value = previousOutsidePolicy.value
    else {
      if (policy.value !== 'CURRENT_SESSION') previousOutsidePolicy.value = policy.value
      policy.value = 'CURRENT_SESSION'
    }
  },
})
const savedPolicy = ref<PhysioEvolutionAccessPolicy>('CURRENT_SESSION')
const revision = ref(0)
const loading = ref(true)
const saving = ref(false)
const message = ref('')
const error = ref(false)
const selectedOption = computed(() => options.find(option => option.value === policy.value) || options[0])
const dirty = computed(() => policy.value !== savedPolicy.value)

async function load() {
  loading.value = true
  try {
    const { data } = await api.get('/physio/config/evolution-access')
    policy.value = data.evolution_access_policy
    if (policy.value !== 'CURRENT_SESSION') previousOutsidePolicy.value = policy.value
    savedPolicy.value = data.evolution_access_policy
    revision.value = data.revision
  } catch (cause: any) {
    error.value = true
    message.value = cause.response?.data?.error || 'Não foi possível carregar a configuração.'
  } finally {
    loading.value = false
  }
}
async function save() {
  if (!dirty.value || saving.value) return
  saving.value = true
  try {
    const { data } = await api.put('/physio/config/evolution-access', {
      evolution_access_policy: policy.value,
      revision: revision.value,
    })
    policy.value = data.evolution_access_policy
    savedPolicy.value = data.evolution_access_policy
    revision.value = data.revision
    error.value = false
    message.value = 'Restrição de evolução atualizada.'
  } catch (cause: any) {
    error.value = true
    message.value = cause.response?.data?.error || 'Não foi possível salvar a configuração.'
  } finally {
    saving.value = false
  }
}
onMounted(load)
useFeedback(() => unwrapNoticeValue(message), () => error.value ? 'error' : 'success')
</script>

<style scoped>
.access-settings { max-width: 760px; }
.access-settings > label { display: block; margin-bottom: 0.45rem; color: #344054; font-size: 0.875rem; font-weight: 600; }
.access-settings select { width: 100%; }
.access-settings > .outside-hours-option { display: flex; align-items: center; gap: 0.65rem; margin-bottom: 1rem; cursor: pointer; }
.outside-hours-option input { width: 20px; height: 20px; flex-shrink: 0; accent-color: #405eff; }
.access-description { margin-top: 0.75rem; color: #344054; font-size: 0.875rem; line-height: 1.55; }
.access-note { margin-top: 1rem; border-radius: 0.5rem; background: #f8fafc; padding: 0.8rem; color: #667085; font-size: 0.75rem; line-height: 1.55; }
.access-actions { display: flex; justify-content: flex-end; margin-top: 1.25rem; }
</style>
