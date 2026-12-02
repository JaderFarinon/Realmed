<template>
  <ListDetailDialog :key="pending ? 'overlaps' : 'generation'" open
    :title="pending ? 'Incluir itens de outros repasses?' : title" :wide="!pending" @close="close">
    <div v-if="pending" class="space-y-3 text-sm">
      <p>Quer trazer {{ overlapCount }} {{ overlapCount === 1 ? 'item' : 'itens' }} para este repasse?</p>
      <ul class="list-disc space-y-1 pl-5">
        <li v-for="source in pending.overlaps" :key="source.id">
          {{ transferLabel(source) }} · {{ transferMonth(source.referenceMonth) }} · {{ source.items.length }}
          {{ source.items.length === 1 ? 'item' : 'itens' }}
        </li>
      </ul>
      <p>Ao confirmar, os itens sairão dos repasses de origem e manterão seus valores, ajustes e histórico.</p>
    </div>
    <p v-else-if="loading" role="status">Carregando profissionais e convênios…</p>
    <form v-else-if="options" id="generate-month-transfer" class="space-y-4" @submit.prevent="submit">
      <div class="flex flex-wrap items-end gap-4">
        <label>Mês de referência
          <input v-model="month" type="month" min="2000-01" :max="options.to.slice(0, 7)" class="input mt-1 block"
            required :disabled="saving || !!monthId" />
        </label>
        <label class="min-w-[12rem] flex-1 sm:max-w-sm">Identificação
          <input v-model.trim="label" type="text" maxlength="100" class="input mt-1 block w-full"
            placeholder="Ex.: Unidade Hauer" :disabled="saving" />
        </label>
      </div>
      <p v-if="sameMonth" role="status" class="text-sm text-amber-900">
        Já existe um repasse para {{ transferMonth(month) }}.
        {{ allowMultiplePerMonth ? 'Você pode gerar outro para o mesmo mês.' : 'A configuração permite um fechamento por versão e mês.' }}
      </p>
      <p v-if="unavailable" role="status" class="text-sm text-amber-900">{{ unavailable }} seleção(ões) anterior(es) indisponível(is). Confira os profissionais e convênios antes de recalcular.</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <TransferSelection v-model="professionalIds" :title="version === 'V1' ? 'Profissionais' : 'Fisioterapeutas'" search-label="Pesquisar profissional"
          :options="professionalChoices" :disabled="saving" />
        <TransferSelection v-model="insuranceIds" title="Convênios" search-label="Pesquisar convênio"
          :options="insuranceChoices" :disabled="saving" />
      </div>
      <details v-if="selectedInsurers.length && month" open class="text-sm">
        <summary class="cursor-pointer font-semibold">Períodos que serão usados</summary>
        <ul class="mt-2 space-y-1">
          <li v-for="insurer in selectedInsurers" :key="insurer.id">{{ insurer.name }} · {{ transferRange(month, insurer.period) }}</li>
        </ul>
      </details>
      <p v-if="monthId" class="text-sm text-gray-600">O recálculo usa a seleção acima. Os ajustes dos atendimentos mantidos e as transferências e exclusões manuais são preservados.</p>
      <p v-else-if="version === 'V1'" class="text-sm text-gray-600">O mês selecionado é o mês-base do demonstrativo por conta do Stenci. A geração pode levar alguns minutos.</p>
      <p v-if="options.generationAvailable === false" class="text-sm text-amber-900" role="status">Entre com sua conta Stenci no Realmed para processar a V1.</p>
      <p v-else-if="version === 'V2' && options.origin !== 'ATTENDANCE'" class="text-sm text-amber-900" role="status">
        O gatilho {{ configuredV2Origin }} aguarda a integração das datas com os atendimentos. Para gerar agora, selecione Atendimento em Configurações → Repasses.
      </p>
    </form>
    <p v-else class="text-sm">Não foi possível carregar as opções do repasse.</p>
    <template v-if="pending" #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Manter nas origens</button>
      <button type="button" class="btn-primary" :disabled="saving" @click="includeOverlaps">
        {{ saving ? 'Transferindo…' : 'Sim, incluir itens' }}
      </button>
    </template>
    <template v-else #footer>
      <div class="flex w-full flex-col gap-3">
        <div v-if="saving" class="space-y-1">
          <p role="status" class="text-sm font-medium">{{ processingLabel }}</p>
          <progress :aria-label="processingLabel" class="block h-2 w-full accent-brand-600"></progress>
        </div>
        <div class="flex justify-end gap-3">
          <button type="button" class="btn-secondary" :disabled="saving" @click="close">Cancelar</button>
          <button type="submit" form="generate-month-transfer" class="btn-primary" :disabled="!canSubmit">{{ buttonLabel }}</button>
        </div>
      </div>
    </template>
  </ListDetailDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import { useAuthUser } from '@/composables/useAuthUser'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { transferError, transferLabel, transferMonth, transferOriginLabels, transferRange, type TransferInsurer, type TransferOrigin, type TransferVersion } from '@/utils/financialTransferPeriods'
import TransferSelection from './TransferSelection.vue'

type PersonId = string | number
type Selection = { referenceMonth: string; label: string | null; revision: number; professionalIds: (PersonId | null)[]; insuranceIds: number[] }
type Options = { professionals: { id: PersonId; full_name: string; active: boolean }[]; insurers: TransferInsurer[];
  to: string; origin: TransferOrigin | 'STENCI_ACCOUNT'; allowMultiplePerMonth: boolean; generationAvailable?: boolean; selection?: Selection | null }
type Overlap = { id: number; label: string | null; referenceMonth: string; items: { id: number; revision: number }[] }
type Processing = { id: number; total: number; skipped: number; jobId?: string; status?: string; error?: string; code?: string;
  overlaps?: Overlap[]; revision?: number }
const props = defineProps<{ version: TransferVersion; monthId?: number; existingMonths?: string[] }>()
const emit = defineEmits<{ close: []; saved: [result: Processing] }>()
const endpoint = '/financial-transfer-months'
const { canOperational } = useAuthUser()
const loading = ref(true), saving = ref(false), options = ref<Options | null>(null)
const month = ref(''), label = ref(''), professionalIds = ref<PersonId[]>([]), insuranceIds = ref<number[]>([])
const noticeMonth = ref(''), unavailable = ref(0)
const pending = ref<Processing | null>(null)
const overlapCount = computed(() => pending.value?.overlaps?.reduce((sum, source) => sum + source.items.length, 0) || 0)
let disposed = false

const title = computed(() => props.monthId ? 'Editar repasse' : props.version === 'V1' ? 'Gerar repasse V1' : 'Gerar repasse mensal')
const processingLabel = computed(() => props.monthId ? 'Recalculando repasse…' : 'Gerando repasse…')
const sameMonth = computed(() => !props.monthId && !!month.value && (noticeMonth.value === month.value || props.existingMonths?.includes(month.value)))
const allowMultiplePerMonth = computed(() => options.value?.allowMultiplePerMonth !== false)
const configuredV2Origin = computed(() => {
  const origin = options.value?.origin
  return origin && origin !== 'STENCI_ACCOUNT' ? transferOriginLabels[origin] : 'configurado'
})
const buttonLabel = computed(() => {
  if (props.monthId) return saving.value ? 'Recalculando…' : 'Recalcular repasse'
  if (saving.value) return 'Gerando…'
  return sameMonth.value && allowMultiplePerMonth.value ? 'Gerar outro repasse' : 'Gerar repasse'
})
const professionalChoices = computed(() => (options.value?.professionals || []).map(item => ({
  id: item.id, label: item.full_name + (item.active ? '' : ' (inativo)'),
})))
const insuranceChoices = computed(() => (options.value?.insurers || []).map(item => ({ id: item.id, label: item.name })))
const selectedInsurers = computed(() => (options.value?.insurers || []).filter(item => insuranceIds.value.includes(item.id)))
const canSubmit = computed(() => options.value?.generationAvailable !== false &&
  options.value?.origin === (props.version === 'V1' ? 'STENCI_ACCOUNT' : 'ATTENDANCE') && !saving.value && !loading.value &&
  !!month.value && professionalIds.value.length > 0 && insuranceIds.value.length > 0 && (!props.monthId || !!options.value?.selection) &&
  (!sameMonth.value || allowMultiplePerMonth.value))

onMounted(async () => {
  try {
    const { data } = await api.get<Options>(endpoint + '/options', { params: { version: props.version, monthId: props.monthId }, timeout: 45000 })
    if (disposed) return
    options.value = data
    const saved = data.selection
    month.value = saved?.referenceMonth || data.to.slice(0, 7)
    if (saved) {
      label.value = saved.label || ''
      const knownProfessionals = new Set(data.professionals.map(item => item.id))
      const knownInsurers = new Set(data.insurers.map(item => item.id))
      professionalIds.value = saved.professionalIds.filter((id): id is PersonId => id !== null && knownProfessionals.has(id))
      insuranceIds.value = saved.insuranceIds.filter(id => knownInsurers.has(id))
      unavailable.value = saved.professionalIds.length + saved.insuranceIds.length - professionalIds.value.length - insuranceIds.value.length
    } else if (props.version === 'V1') {
      const [year, current] = month.value.split('-').map(Number)
      month.value = new Date(Date.UTC(year, current - 3, 1)).toISOString().slice(0, 7)
    }
  } catch (error) {
    if (!disposed) notify(transferError(error, 'Não foi possível carregar as opções do repasse.'), 'error')
  } finally { loading.value = false }
})
function close() {
  if (saving.value) return
  if (pending.value) finish(pending.value)
  else emit('close')
}

function finish(result: Processing) {
  const action = props.monthId ? 'recalculado' : 'gerado'
  notify(`Repasse ${props.version} ${action} com ${result.total} registro(s).`, 'success')
  if (result.skipped) notify(`${result.skipped} registro(s) ficaram fora deste repasse.`, 'info')
  emit('saved', result)
}

async function includeOverlaps() {
  const result = pending.value
  if (saving.value || !result?.overlaps?.length || !result.revision) return
  saving.value = true
  try {
    const sources = result.overlaps.map(({ id, items }) => ({ id, items }))
    const { data } = await api.post<{ changed: number }>(`${endpoint}/${result.id}/overlaps/transfer`, {
      revision: result.revision, sources,
    })
    if (!disposed) finish({ ...result, total: result.total + data.changed, skipped: result.skipped - data.changed })
  } catch (error) {
    if (!disposed) notify(transferError(error, 'Não foi possível incluir os itens.'), 'error')
  } finally {
    saving.value = false
  }
}

async function submit() {
  if (!canSubmit.value) return
  saving.value = true
  const referenceMonth = month.value
  const resource = props.monthId ? `${endpoint}/${props.monthId}/recalculate` : endpoint
  const feedback = (message?: string, code?: string) => {
    if (code === 'TRANSFER_SAME_MONTH' || code === 'TRANSFER_SAME_MONTH_DISABLED') {
      noticeMonth.value = referenceMonth
      if (options.value) options.value.allowMultiplePerMonth = code === 'TRANSFER_SAME_MONTH'
    }
    else notify(message || 'Não foi possível processar o repasse.', 'error')
  }
  try {
    const { data } = await api.post<Processing>(resource, {
      version: props.version, referenceMonth, professionalIds: professionalIds.value, insuranceIds: insuranceIds.value,
      ...(label.value || props.monthId ? { label: label.value } : {}),
      ...(sameMonth.value ? { allowSameMonth: true } : {}),
      ...(props.monthId ? { revision: options.value?.selection?.revision } : {}),
    }, { timeout: 120000 })
    let result = data
    while (data.jobId && result.status === 'RUNNING' && !disposed) {
      await new Promise(resolve => setTimeout(resolve, 2500))
      if (disposed) return
      result = (await api.get<Processing>(endpoint + '/v1-jobs/' + data.jobId)).data
    }
    if (disposed) return
    if (result.status === 'FAILED') { feedback(result.error, result.code); return }
    if (result.revision && result.overlaps?.length && canOperational('financial_transfers', 'canEdit')) {
      pending.value = result
    } else finish(result)
  } catch (error) {
    if (!disposed) feedback(transferError(error, 'Não foi possível confirmar o repasse. Confira a lista antes de tentar novamente.'),
      (error as { response?: { data?: { code?: string } } })?.response?.data?.code)
  } finally { saving.value = false }
}
onBeforeUnmount(() => { disposed = true })
</script>
