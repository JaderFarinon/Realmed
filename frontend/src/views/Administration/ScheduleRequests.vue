<template>
  <PageShell title="Gestão de Agendas" subtitle="Solicitações de ajustes enviadas pelos fisioterapeutas" list>
    <DataList
      v-model:selected="selected"
      :items="items"
      :columns="columns"
      :actions="actions"
      :loading="loading"
      :server-total="total"
      :page="page"
      :page-size-options="[10, 20, 50]"
      selection-key="professionalName"
      bounded
      empty-text="Nenhuma solicitação de ajuste encontrada."
      @update:page="changePage"
      @update:page-size="changePageSize"
      @row-dblclick="openDetail"
    >
      <template #filters>
        <form class="list-filter-grid" @submit.prevent="applyFilters">
          <label class="filter-search">Fisioterapeuta ou agenda<input v-model="filters.search" class="input" maxlength="120" placeholder="Pesquisar" /></label>
          <label>Situação<select v-model="filters.status" class="input"><option value="">Todas</option><option value="PENDING">Pendente</option><option value="APPROVED">Autorizada com planejamento</option><option value="APPROVED_MANUAL">Autorizada para execução manual</option><option value="REJECTED">Negada</option></select></label>
          <button type="submit" class="btn-primary">Aplicar</button>
          <button type="button" class="btn-secondary" @click="clearFilters">Limpar</button>
        </form>
      </template>
      <template #actions><small class="text-gray-500">Selecione uma solicitação para conferir os detalhes e registrar a decisão.</small></template>
      <template #cell-professionalName="{ item }"><strong>{{ item.professionalName }}</strong></template>
      <template #cell-status="{ value }"><span :class="statusClass(value)">{{ statusLabels[value] || value }}</span></template>
    </DataList>

    <ListDetailDialog :open="detailOpen" title="Solicitação de ajuste de agenda" @close="closeDetail">
      <p v-if="detailLoading" role="status">Carregando solicitação…</p>
      <div v-else-if="detail" class="schedule-request-detail">
        <dl>
          <dt>Fisioterapeuta</dt><dd>{{ detail.professionalName }}</dd>
          <dt>Agenda</dt><dd>{{ detail.scheduleName || 'Não informada' }}</dd>
          <dt>Tipo</dt><dd>{{ detail.kind === 'pontual' ? 'Pontual' : 'Definitivo' }} · {{ actionLabels[detail.action] || detail.action }}</dd>
          <dt>Data / vigência</dt><dd>{{ physioDate(detail.date) }}<span v-if="detail.days.length"> · {{ detail.days.map(day => weekdays[day]).join(', ') }}</span></dd>
          <template v-if="detail.current"><dt>Horário atual</dt><dd>{{ period(detail.current) }}</dd></template>
          <template v-if="detail.requested"><dt>Horário solicitado</dt><dd>{{ period(detail.requested) }}</dd></template>
          <dt>Motivo</dt><dd class="whitespace-pre-wrap break-words">{{ detail.reason }}</dd>
          <dt>Solicitada em</dt><dd>{{ dateTime(detail.createdAt) }}</dd>
          <dt>Situação</dt><dd>{{ statusLabels[detail.status] || detail.status }}</dd>
          <template v-if="detail.decidedBy"><dt>Decisão por</dt><dd>{{ detail.decidedBy }}</dd></template>
          <template v-if="decisionAt"><dt>Decisão em</dt><dd>{{ dateTime(decisionAt) }}</dd></template>
        </dl>
        <p v-if="detail.status === 'PENDING' && detail.approvalAvailable" class="rounded-lg bg-blue-50 p-3 text-sm">
          {{ detail.automaticBlock ? 'Autorizar inicia o planejamento. Se houver pacientes, o bloqueio aguardará a resolução dos casos.' : 'Autorizar registra o pedido para execução manual pela administração.' }}
        </p>
        <p v-if="detail.warning" class="text-sm text-amber-800" role="status">{{ detail.warning }}</p>
        <p v-if="detail.plan" class="rounded-lg bg-blue-50 p-3 text-sm" role="status">
          {{ planLabels[detail.plan.status] || 'Planejamento criado' }} · {{ detail.plan.resolvedTotal }} de {{ detail.plan.impactedTotal }} casos resolvidos.
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="Boolean(deciding)" @click="closeDetail">Fechar</button>
        <RouterLink v-if="detail?.plan" :to="{ path: '/atendimento-whatsapp', query: { tab: 'blocks' } }" class="btn-secondary">Abrir bloqueios de agenda</RouterLink>
        <button v-if="detail?.status === 'PENDING'" type="button" class="btn-secondary text-red-700" :disabled="Boolean(deciding)" @click="decide('reject')">{{ deciding === 'reject' ? 'Negando…' : 'Negar solicitação' }}</button>
        <button v-if="detail?.status === 'PENDING' && detail.approvalAvailable" type="button" class="btn-primary" :disabled="Boolean(deciding)" @click="decide('approve')">{{ deciding === 'approve' ? 'Autorizando…' : 'Autorizar solicitação' }}</button>
      </template>
    </ListDetailDialog>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import PageShell from '@/components/PageShell.vue'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { physioDate } from '@/utils/physioAgenda'

type Period = { start: string; end: string; nextDay: boolean }
type ScheduleRequest = { id: number; professionalName: string; scheduleName: string; kind: string; action: string; date: string; days: number[]; current: Period | null; requested: Period | null; reason: string; status: string; createdAt: string; approvedAt?: string | null; rejectedAt?: string | null; decidedBy?: string | null; approvalAvailable?: boolean; automaticBlock?: boolean; warning?: string; plan?: { status: string; resolvedTotal: number; impactedTotal: number } | null }
type Filters = { search: string; status: string }

const statusLabels: Record<string, string> = { PENDING: 'Pendente', APPROVED: 'Autorizada com planejamento', APPROVED_MANUAL: 'Autorizada para execução manual', REJECTED: 'Negada' }
const actionLabels: Record<string, string> = { alterar: 'Alterar horário', adicionar: 'Adicionar horário', bloquear: 'Bloquear horário' }
const planLabels: Record<string, string> = { AWAITING_PATIENTS: 'Aguardando resolução dos pacientes', READY_TO_BLOCK: 'Pronto para bloquear', BLOCKED: 'Bloqueio confirmado no Stenci', RELEASED: 'Bloqueio removido' }
const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const columns = [
  { key: 'professionalName', label: 'Fisioterapeuta' },
  { key: 'scheduleName', label: 'Agenda' },
  { key: 'action', label: 'Ajuste', format: (value: string) => actionLabels[value] || value },
  { key: 'date', label: 'Data / vigência', format: physioDate },
  { key: 'status', label: 'Situação' },
  { key: 'createdAt', label: 'Solicitada em', format: (value: string) => dateTime(value) },
]
const items = ref<ScheduleRequest[]>([]), selected = ref<ScheduleRequest | null>(null), detail = ref<ScheduleRequest | null>(null)
const loading = ref(false), detailLoading = ref(false), detailOpen = ref(false), deciding = ref<'' | 'approve' | 'reject'>('')
const total = ref(0), page = ref(1), pageSize = ref(10), filters = reactive<Filters>({ search: '', status: '' }), applied = ref<Filters>({ ...filters })
let disposed = false, version = 0, controller: AbortController | undefined

const decisionAt = computed(() => detail.value?.approvedAt || detail.value?.rejectedAt || '')
const dateTime = (value: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(value))
const period = (value: Period) => `${value.start} – ${value.end}${value.nextDay ? ' (+1 dia)' : ''}`
const statusClass = (status: string) => status === 'PENDING' ? 'text-amber-800' : status === 'REJECTED' ? 'text-red-700' : 'text-green-700'
const actions = computed(() => [
  { icon: 'eye', label: 'Ver solicitação', disabled: !selected.value, onClick: () => openDetail() },
  { icon: 'refresh', label: 'Atualizar solicitações', onClick: () => load() },
])

async function load() {
  const current = ++version
  controller?.abort()
  controller = new AbortController()
  loading.value = true
  try {
    const { data } = await api.get('/notifications/schedule-requests', { params: { ...applied.value, page: page.value, pageSize: pageSize.value }, signal: controller.signal })
    if (disposed || current !== version) return
    items.value = data.items
    total.value = data.pagination.total
    page.value = data.pagination.page
    if (selected.value) selected.value = items.value.find(item => item.id === selected.value?.id) || null
  } catch (error: any) {
    if (!disposed && error.code !== 'ERR_CANCELED') notify(error.response?.data?.error || 'Não foi possível carregar as solicitações.', 'error')
  } finally {
    if (current === version) loading.value = false
  }
}
function applyFilters() { applied.value = { ...filters }; page.value = 1; void load() }
function clearFilters() { Object.assign(filters, { search: '', status: '' }); applyFilters() }
function changePage(value: number) { if (value !== page.value) { page.value = value; void load() } }
function changePageSize(value: number) { if (value !== pageSize.value) { pageSize.value = value; page.value = 1; void load() } }
async function openDetail(item = selected.value) {
  if (!item) return
  selected.value = item
  detail.value = null
  detailOpen.value = true
  detailLoading.value = true
  try {
    const { data } = await api.get<ScheduleRequest>(`/notifications/schedule-requests/${item.id}`)
    if (detailOpen.value && selected.value?.id === item.id) detail.value = data
  } catch (error: any) {
    notify(error.response?.data?.error || 'Não foi possível abrir a solicitação.', 'error')
    detailOpen.value = false
  } finally { detailLoading.value = false }
}
function closeDetail() { if (!deciding.value) { detailOpen.value = false; detail.value = null } }
async function decide(action: 'approve' | 'reject') {
  if (!detail.value || detail.value.status !== 'PENDING' || deciding.value) return
  deciding.value = action
  try {
    const { data } = await api.post<ScheduleRequest>(`/notifications/schedule-requests/${detail.value.id}/${action}`, { confirmed: true }, action === 'approve' ? { timeout: 120000 } : undefined)
    detail.value = data
    const matchesDecision = action === 'approve'
      ? ['APPROVED', 'APPROVED_MANUAL'].includes(data.status)
      : data.status === 'REJECTED'
    if (matchesDecision) {
      notify(action === 'approve' ? 'Solicitação de ajuste autorizada.' : 'Solicitação de ajuste negada.', 'success')
    } else {
      notify('A solicitação já tem uma decisão registrada.', 'info')
    }
    await load()
  } catch (error: any) {
    notify(error.response?.data?.error || (action === 'approve' ? 'Não foi possível autorizar a solicitação.' : 'Não foi possível negar a solicitação.'), 'error')
  } finally { deciding.value = '' }
}

onMounted(load)
onBeforeUnmount(() => { disposed = true; controller?.abort() })
</script>

<style scoped>
.schedule-request-detail{display:grid;gap:14px}.schedule-request-detail dl{display:grid;grid-template-columns:minmax(8rem,auto) minmax(0,1fr);gap:8px 16px}.schedule-request-detail dt{color:#667085;font-size:12px}.schedule-request-detail dd{overflow-wrap:anywhere}@media(max-width:639px){.schedule-request-detail dl{grid-template-columns:1fr;gap:3px}.schedule-request-detail dd{margin-bottom:8px}}
</style>
