<template>
  <PageShell title="Repasses" subtitle="Valores por atendimento com evolução finalizada" list>
    <DataList :items="report?.items || []" :columns="columns" :actions="actions" :selected="selected" :loading="loading"
      :server-total="report?.total || 0" :page="page" selection-key="patient" bounded
      :empty-text="applied ? 'Nenhum atendimento encontrado para este profissional no período.' : 'Selecione o período e o fisioterapeuta para consultar.'"
      @update:selected="selected = $event" @update:page="changePage" @update:page-size="changeSize">
      <template #tabs>
        <form class="list-filter-grid" @submit.prevent="run">
          <label>Data inicial<input v-model="from" class="input" type="date" :max="to || today" required /></label>
          <label>Data final<input v-model="to" class="input" type="date" :min="from" :max="today" required /></label>
          <label><span id="transfer-professional-label">Fisioterapeuta</span><select v-model="professionalId" class="input" required
            aria-labelledby="transfer-professional-label" :disabled="optionsLoading">
            <option value="">Selecione</option>
            <option v-for="item in professionals" :key="item.id" :value="String(item.id)">{{ item.full_name }}{{ item.active ? '' : ' (inativo)' }}</option>
          </select></label>
          <button class="btn-primary" :disabled="loading || optionsLoading || !professionalId">Consultar</button>
        </form>
        <p v-if="error" role="alert" class="mt-3 text-sm text-red-700">{{ error }}</p>
        <div v-if="report" class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm" role="status">
          <span><strong>{{ currency(report.totalCents) }}</strong> a repassar</span>
          <span>{{ currency(report.regularCents) }} principal</span>
          <span>{{ currency(report.indicationCents) }} indicação</span>
          <span>{{ report.patients }} pacientes · {{ report.total }} atendimentos</span>
          <span v-if="report.pending" class="text-amber-800">{{ report.pending }} com pendências</span>
          <span v-if="report.coverage.collected < report.coverage.days" class="text-amber-800">Agenda coletada em {{ report.coverage.collected }} de {{ report.coverage.days }} dias</span>
        </div>
      </template>
      <template #cell-date="{ item }">{{ dateLabel(item.date) }}</template>
      <template #cell-role="{ item }">{{ roleLabel(item) }}</template>
      <template #cell-regularCents="{ item }">{{ item.executor ? currency(item.regularCents) : '—' }}</template>
      <template #cell-indicationCents="{ item }">{{ item.receivesIndication ? currency(item.indicationCents) : '—' }}</template>
      <template #cell-amountCents="{ item }">
        <span v-if="item.amountCents === null" class="text-amber-800">Pendente</span><strong v-else>{{ currency(item.amountCents) }}</strong>
      </template>
    </DataList>
    <ListDetailDialog :open="Boolean(detail)" title="Detalhes do repasse" wide @close="detail = null">
      <div v-if="detail" class="space-y-4">
        <div>
          <p class="font-semibold">{{ detail.patient }} · {{ dateLabel(detail.date) }}</p>
          <p class="text-sm text-gray-700">{{ detail.insurance || 'Convênio sem identificação' }} · {{ roleLabel(detail) }}</p>
          <p class="text-sm text-gray-700">Executado por {{ detail.executorName || 'profissional não identificado' }}<template v-if="detail.referrer"> · Indicado por {{ detail.referrer }}</template></p>
        </div>
        <section v-if="detail.issues.length" class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <h3 class="font-semibold">Pendências do atendimento</h3>
          <ul class="list-disc pl-5"><li v-for="issue in detail.issues" :key="issue">{{ issue }}</li></ul>
        </section>
        <div v-if="detail.procedures.length" class="overflow-x-auto">
          <table class="list-table">
            <thead><tr><th scope="col">Procedimento</th><th scope="col">Quantidade</th><th scope="col">Valor unitário</th>
              <th v-if="detail.executor" scope="col">Principal</th><th v-if="detail.receivesIndication" scope="col">Adicional Indicação</th></tr></thead>
            <tbody><tr v-for="(item, index) in detail.procedures" :key="index">
              <td>{{ item.code || 'Sem código' }}<template v-if="item.description"> · {{ item.description }}</template></td>
              <td>{{ item.quantity ?? '—' }}</td><td>{{ currency(item.unitCents) }}</td>
              <td v-if="detail.executor">{{ percentage(item.regularBps) }}<template v-if="detail.amountCents !== null"> · {{ currency(item.regularCents) }}</template></td>
              <td v-if="detail.receivesIndication">{{ percentage(item.indicationBps) }}<template v-if="detail.amountCents !== null"> · {{ currency(item.indicationCents) }}</template></td>
            </tr></tbody>
          </table>
        </div>
        <p v-if="detail.amountCents !== null" class="font-semibold">Total a repassar {{ currency(detail.amountCents) }}</p>
      </div>
      <template #footer><button class="btn-secondary" type="button" @click="detail = null">Fechar</button></template>
    </ListDetailDialog>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import DataList, { type ListColumn } from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import api from '@/plugins/axios'
import { currency, percentage } from '@/utils/transferAmounts'

interface Procedure { code: string | null; quantity: number | null; description: string | null; unitCents: number | null;
  regularBps: number | null; indicationBps: number | null; regularCents: number | null; indicationCents: number | null }
interface Attendance { id: string; patient: string; date: string; insurance: string | null; executorName: string | null;
  executor: boolean; receivesIndication: boolean; referrer: string | null; amountCents: number | null;
  regularCents: number | null; indicationCents: number | null; issues: string[]; procedures: Procedure[] }
interface Report { items: Attendance[]; total: number; page: number; totalCents: number; regularCents: number; indicationCents: number;
  pending: number; patients: number; coverage: { days: number; collected: number } }
const endpoint = '/financial-transfers'
const professionals = ref<Array<{ id: number; full_name: string; active: boolean }>>([])
const from = ref(''), to = ref(''), today = ref(''), professionalId = ref('')
const optionsLoading = ref(true), loading = ref(false), error = ref('')
const report = ref<Report | null>(null), selected = ref<Attendance | null>(null), detail = ref<Attendance | null>(null)
const applied = ref<{ date_from: string; date_to: string; professional_id: string } | null>(null)
const page = ref(1), size = ref(10)
const dateLabel = (value: string) => value.split('-').reverse().join('/')
const roleLabel = (item: Attendance) => item.executor && item.receivesIndication ? 'Atendimento e indicação' : item.executor ? 'Atendimento' : 'Indicação'
const columns: ListColumn[] = [
  { key: 'patient', label: 'Paciente' }, { key: 'date', label: 'Atendimento' }, { key: 'insurance', label: 'Convênio' },
  { key: 'role', label: 'Origem do valor' }, { key: 'regularCents', label: 'Principal' },
  { key: 'indicationCents', label: 'Adicional Indicação' }, { key: 'amountCents', label: 'Repasse' },
]
const actions = computed(() => [{ icon: 'eye', label: 'Ver detalhes do repasse', disabled: !selected.value,
  onClick: () => { detail.value = selected.value } }])
onMounted(async () => {
  try {
    const { data } = await api.get(`${endpoint}/options`)
    professionals.value = data.professionals
    from.value = data.from
    today.value = to.value = data.to
  } catch { error.value = 'Não foi possível carregar o período e os profissionais.' }
  finally { optionsLoading.value = false }
})
let request = 0
async function load() {
  if (!applied.value) return
  const version = ++request
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<Report>(endpoint, { params: { ...applied.value, page: page.value, page_size: size.value } })
    if (version !== request) return
    report.value = data
    page.value = data.page
  } catch (e) {
    if (version === request) error.value = (e as { response?: { data?: { error?: string } } }).response?.data?.error || 'Não foi possível consultar os repasses.'
  } finally { if (version === request) loading.value = false }
}
function run() {
  if (!from.value || !to.value || !professionalId.value || loading.value) return
  applied.value = { date_from: from.value, date_to: to.value, professional_id: professionalId.value }
  report.value = null
  selected.value = null
  page.value = 1
  void load()
}
function changePage(value: number) {
  if (value === page.value) return
  page.value = value
  void load()
}
function changeSize(value: number) {
  if (value === size.value) return
  size.value = value
  page.value = 1
  void load()
}
</script>
