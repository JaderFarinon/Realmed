<template>
  <DataList :items="rows" :columns="columns" :actions="actions" :selected="selected" :loading="loading" embedded
    selection-key="description" @update:selected="selected = $event">
    <template #cell-status="{ item }">{{ item.active ? 'Ativo' : 'Inativo' }}</template>
  </DataList>
  <p v-if="error && !editing" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>
  <ListDetailDialog :open="Boolean(editing)" title="Repasse do procedimento" @close="close">
    <form v-if="editing" id="insurance-transfer-rate" class="grid gap-4 sm:grid-cols-2" @submit.prevent="save">
      <p class="font-medium sm:col-span-2">{{ editing.code }} · {{ editing.description }}</p>
      <label>Vigência a partir de<input v-model="effectiveFrom" type="date" class="input mt-1" :disabled="saving" required /></label>
      <label>Valor negociado (R$)<input v-model="amount" inputmode="decimal" class="input mt-1" :disabled="saving" required /></label>
      <label>Percentual normal (%)<input v-model="regular" inputmode="decimal" class="input mt-1" :disabled="saving" required /></label>
      <label>Adicional Indicação (%)<input v-model="indication" inputmode="decimal" class="input mt-1" :disabled="saving" required /></label>
      <p class="text-sm text-gray-600 sm:col-span-2">Os dois percentuais incidem sobre o valor negociado. O adicional é pago ao fisioterapeuta que indicou o tratamento.</p>
      <div v-if="editing.rates.length" class="sm:col-span-2">
        <h3 class="text-sm font-semibold">Valores por vigência</h3>
        <ul class="mt-2 space-y-1 text-sm">
          <li v-for="rate in editing.rates" :key="rate.effective_from">
            <button type="button" class="link text-left" :disabled="saving" @click="effectiveFrom = rate.effective_from">
              {{ dateLabel(rate.effective_from) }} · {{ currency(rate.amount_cents) }} · {{ percentage(rate.regular_bps) }} normal · {{ percentage(rate.indication_bps) }} indicação
            </button>
          </li>
        </ul>
      </div>
      <p v-if="error" role="alert" class="text-sm text-red-700 sm:col-span-2">{{ error }}</p>
    </form>
    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Fechar</button>
      <button type="submit" form="insurance-transfer-rate" class="btn-primary" :disabled="saving">{{ saving ? 'Salvando…' : 'Salvar repasse' }}</button>
    </template>
  </ListDetailDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DataList, { type ListColumn } from './DataList.vue'
import ListDetailDialog from './ListDetailDialog.vue'
import api from '@/plugins/axios'
import { currency, decimalInput, hundredths, percentage } from '@/utils/transferAmounts'
import { notify } from '@/composables/useNotifications'

interface Rate { effective_from: string; amount_cents: number; regular_bps: number; indication_bps: number; revision: number }
interface Procedure { id: number; description: string; code: string; active: boolean; rates: Rate[] }
const props = defineProps<{ providerId: number; canEdit: boolean }>()
const emit = defineEmits<{ 'busy-change': [value: boolean] }>()
const endpoint = computed(() => `/insurance-providers/${props.providerId}/transfer-rates`)
const rows = ref<Procedure[]>([]), selected = ref<Procedure | null>(null), editing = ref<Procedure | null>(null)
const loading = ref(false), saving = ref(false), error = ref(''), today = ref('')
const effectiveFrom = ref(''), amount = ref(''), regular = ref(''), indication = ref('')
const current = (item: Procedure) => item.rates.find(rate => rate.effective_from <= today.value)
const dateLabel = (value: string) => value.split('-').reverse().join('/')
const columns: ListColumn[] = [
  { key: 'code', label: 'Código' }, { key: 'description', label: 'Procedimento' },
  { key: 'amount', label: 'Valor negociado', format: (_, item) => currency(current(item)?.amount_cents ?? null) },
  { key: 'regular', label: 'Percentual normal', format: (_, item) => percentage(current(item)?.regular_bps ?? null) },
  { key: 'indication', label: 'Adicional Indicação', format: (_, item) => percentage(current(item)?.indication_bps ?? null) },
  { key: 'status', label: 'Situação' },
]
const actions = computed(() => [
  ...(props.canEdit ? [{ icon: 'edit', label: 'Editar repasse selecionado', disabled: !selected.value, onClick: open }] : []),
  { icon: 'refresh', label: 'Atualizar repasses', onClick: load },
])
let request = 0
async function load() {
  const version = ++request
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<{ today: string; items: Procedure[] }>(endpoint.value)
    if (version !== request) return
    today.value = data.today
    rows.value = data.items
  } catch {
    if (version === request) error.value = 'Não foi possível carregar os valores do convênio.'
  } finally { if (version === request) loading.value = false }
}
function applyRate(rate?: Rate) {
  amount.value = decimalInput(rate?.amount_cents)
  regular.value = decimalInput(rate?.regular_bps)
  indication.value = decimalInput(rate?.indication_bps)
}
function open() {
  if (!selected.value || !props.canEdit) return
  const rate = current(selected.value)
  editing.value = selected.value
  effectiveFrom.value = today.value
  applyRate(rate)
  error.value = ''
}
function close() {
  if (saving.value) return
  editing.value = null
  error.value = ''
}
watch(effectiveFrom, value => {
  const existing = editing.value?.rates.find(rate => rate.effective_from === value)
  if (existing) applyRate(existing)
})
watch(() => props.providerId, load, { immediate: true })
watch(saving, value => emit('busy-change', value))
async function save() {
  const item = editing.value
  if (!item || !props.canEdit || saving.value) return
  const payload = { effective_from: effectiveFrom.value, amount_cents: hundredths(amount.value), regular_bps: hundredths(regular.value),
    indication_bps: hundredths(indication.value), revision: item.rates.find(rate => rate.effective_from === effectiveFrom.value)?.revision || 0 }
  if (payload.amount_cents === null || payload.regular_bps === null || payload.indication_bps === null) {
    error.value = 'Preencha o valor e os dois percentuais com até duas casas decimais.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await api.put(`${endpoint.value}/${item.id}`, payload)
    editing.value = null
    notify('Repasse do procedimento salvo.', 'success')
    await load()
  } catch (e) {
    error.value = (e as { response?: { data?: { error?: string } } }).response?.data?.error || 'Não foi possível salvar o repasse.'
  } finally { saving.value = false }
}
</script>
