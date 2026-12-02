<template>
  <PageShell title="Repasses" subtitle="Fechamentos por mês de referência" list>
    <DataList v-model:selected="selected" :items="items" :columns="columns" :actions="actions" :loading="loading" bounded
      selection-key="id" empty-text="Nenhum repasse gerado." @row-dblclick="open">
      <template #tabs>
        <nav class="flex flex-wrap gap-2" aria-label="Versão do repasse">
          <RouterLink v-for="option in versions" :key="option" :to="{ path: '/financeiro/repasses', query: { version: option } }"
            :class="option === version ? 'btn-primary' : 'btn-secondary'" :aria-current="option === version ? 'page' : undefined">Repasse {{ option }}</RouterLink>
        </nav>
      </template>
      <template #cell-referenceMonth="{ item }"><strong>{{ transferMonth(item.referenceMonth) }}</strong></template>
      <template #cell-pending="{ value }"><span :class="{ 'text-amber-800': value }">{{ value }}</span></template>
    </DataList>

    <FinancialTransferGeneration v-if="generating" :version="version" :existing-months="items.map(item => item.referenceMonth)"
      @close="generating = false" @saved="result => open(result)" />
    <FinancialTransferDelete v-if="deleting" :transfer="deleting" @close="deleting = null" @deleted="afterDelete" />
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DataList, { type ListColumn } from '@/components/DataList.vue'
import PageShell from '@/components/PageShell.vue'
import { useAuthUser } from '@/composables/useAuthUser'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { transferError, transferMonth, transferLabel, type TransferVersion } from '@/utils/financialTransferPeriods'
import { currency } from '@/utils/transferAmounts'
import FinancialTransferGeneration from './FinancialTransferGeneration.vue'
import FinancialTransferDelete from './FinancialTransferDelete.vue'

type Month = { id: number; revision: number; label?: string; referenceMonth: string; total: number; totalCents: number; pending: number; createdAt: string; createdBy: string }
const endpoint = '/financial-transfer-months'
const router = useRouter()
const route = useRoute()
const versions: TransferVersion[] = ['V1', 'V2']
const version = computed<TransferVersion>(() => route.query.version === 'V2' ? 'V2' : 'V1')
const { canOperational } = useAuthUser()
const items = ref<Month[]>([]), selected = ref<Month | null>(null), loading = ref(false)
const generating = ref(false)
const deleting = ref<Month | null>(null)
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
const columns: ListColumn[] = [
  { key: 'referenceMonth', label: 'Mês de referência', format: transferMonth },
  { key: 'label', label: 'Identificação', format: (_, item) => transferLabel(item) },
  { key: 'total', label: 'Registros' },
  { key: 'pending', label: 'Pendências' },
  { key: 'totalCents', label: 'Total a repassar', format: currency },
  { key: 'createdAt', label: 'Gerado em', format: (value: string) => dateTime.format(new Date(value)) },
  { key: 'createdBy', label: 'Gerado por' },
]
const actions = computed(() => [
  ...(canOperational('financial_transfers', 'canCreate') ? [{ icon: 'add', label: 'Gerar repasse', onClick: () => { generating.value = true } }] : []),
  { icon: 'eye', label: 'Abrir repasse', disabled: !selected.value, onClick: () => open(selected.value) },
  ...(canOperational('financial_transfers', 'canDelete') ? [{
    icon: 'delete', label: 'Excluir repasse', disabled: !selected.value || loading.value,
    onClick: () => { deleting.value = selected.value },
  }] : []),
  { icon: 'refresh', label: 'Atualizar repasses', onClick: load },
])

let loadVersion = 0
let disposed = false
async function load() {
  const request = ++loadVersion
  loading.value = true
  try {
    const { data } = await api.get<Month[]>(endpoint, { params: { version: version.value } })
    if (request === loadVersion && !disposed) items.value = data
  } catch (error) {
    if (request === loadVersion && !disposed) notify(transferError(error, 'Não foi possível carregar os repasses.'), 'error')
  } finally { if (request === loadVersion) loading.value = false }
}
function open(item: { id: number } | null) {
  if (item) void router.push('/financeiro/repasses/' + item.id)
}
function afterDelete(id: number) {
  deleting.value = null
  if (selected.value?.id === id) selected.value = null
  items.value = items.value.filter(item => item.id !== id)
  void load()
}
watch(version, () => {
  items.value = []
  selected.value = null
  generating.value = false
  deleting.value = null
  void load()
}, { immediate: true })
onBeforeUnmount(() => { disposed = true })
</script>
