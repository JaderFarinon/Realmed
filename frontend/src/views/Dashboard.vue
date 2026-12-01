<template>
  <PageShell title="Visão geral" subtitle="Indicadores operacionais da Central de Guias">
    <template #actions
      ><TableActionToolbar
        :actions="[
          {
            icon: 'refresh',
            label: 'Atualizar indicadores',
            disabled: loading,
            onClick: refreshCurrent,
          },
        ]"
    /></template>
    
    <nav class="treatment-tabs mt-4" role="tablist" aria-label="Indicadores de tratamentos">
      <button type="button" role="tab" class="treatment-tab" :class="{ 'is-active': activeTab === 'stages' }" :aria-selected="activeTab === 'stages'" @click="activeTab = 'stages'">Etapas</button>
      <button type="button" role="tab" class="treatment-tab" :class="{ 'is-active': activeTab === 'audit' }" :aria-selected="activeTab === 'audit'" @click="openAuditTab">Auditoria</button>
    </nav>
    <p v-if="loading && !loaded && activeTab === 'stages'" class="mt-4 text-gray-500" role="status">
      Carregando indicadores…
    </p>
    <div v-if="loaded && activeTab === 'stages'" class="mt-6 space-y-4">
      <GuideProcessStageChart :stages="stages" :total-unique="totalUnique" />
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <RouterLink
          v-for="stage in stages"
          :key="stage.key"
          :data-stage-card="stage.key"
          :to="{
            path: '/central-de-guias/tratamentos',
            query: { queue: 'ALL', process_stage: stage.key },
          }"
          class="rounded-2xl border bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow-md"
        >
          <p class="text-sm text-gray-500">{{ stage.label }}</p>
          <strong class="typography-metric mt-2 block text-gray-900">{{
            stage.value.toLocaleString('pt-BR')
          }}</strong>
          <span class="mt-2 block text-xs font-semibold text-brand-600">Ver fila →</span>
        </RouterLink>
      </div>
    </div>
    <div v-if="activeTab === 'audit'" class="mt-6">
      <form class="audit-period panel mb-4" @submit.prevent="loadAudit(true)">
        <label>Data inicial<input v-model="auditPeriod.from" class="input" type="date" required /></label>
        <label>Data final<input v-model="auditPeriod.to" class="input" type="date" required /></label>
        <button type="submit" class="btn-primary" :disabled="auditLoading">Aplicar período</button>
        <button type="button" class="btn-secondary" :disabled="auditLoading" @click="resetAuditPeriod">Hoje</button>
        <p>Critério: data do alerta ou da evidência que originou o erro.</p>
      </form>
      <p v-if="auditLoading && !auditLoaded" role="status" class="text-sm text-gray-500">Calculando indicadores de auditoria…</p>
      <TreatmentAuditSummary v-if="auditLoaded" :summary="audit.summary" :coverage="audit.coverage" :limitations="audit.limitations" @select="openAuditPending" />
      <RouterLink v-if="auditLoaded" :to="{ path: '/central-de-guias/auditoria', query: { date_from: auditPeriod.from, date_to: auditPeriod.to } }" class="btn-secondary mt-4 inline-flex">Abrir alertas da auditoria</RouterLink>
    </div>
    <ListDetailDialog :open="auditPendingOpen" :title="auditPendingTitle" wide @close="auditPendingOpen = false">
      <DataList :items="auditPendingRows" :columns="auditPendingColumns" row-key="id" :selectable="false" embedded empty-text="Nenhuma pendência encontrada nesta classificação." />
      <template #footer><button type="button" class="btn-secondary" @click="auditPendingOpen = false">Fechar</button><RouterLink :to="{ path: '/central-de-guias/auditoria', query: { date_from: auditPeriod.from, date_to: auditPeriod.to } }" class="btn">Abrir Auditoria</RouterLink></template>
    </ListDetailDialog>
  </PageShell>
</template>
<script setup lang="ts">
import { unref as unwrapNoticeValue } from 'vue'
import { useFeedback } from '@/composables/useNotifications'
defineOptions({ name: 'DashboardView' })
import { computed, onMounted, reactive, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import TableActionToolbar from '@/components/TableActionToolbar.vue'
import GuideProcessStageChart, { type ProcessStage } from '@/components/GuideProcessStageChart.vue'
import TreatmentAuditSummary, { type AuditSelection } from '@/components/TreatmentAuditSummary.vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import api from '@/plugins/axios'
const totalUnique = ref<number | undefined>()
const activeTab = ref<'stages' | 'audit'>('stages')
const auditLoading = ref(false), auditLoaded = ref(false), audit = ref<any>({ summary: {}, coverage: {}, limitations: [] })
const auditPeriod = reactive({ from: '', to: '' }), auditToday = ref('')
const auditPendingOpen = ref(false), auditPendingSelection = ref<AuditSelection>({ dimension: 'all', label: 'Pendências da auditoria' })
const auditStageLabels: Record<string, string> = { assessment: 'Aguardando avaliação', preparation: 'Central de Guias', ready: 'Pendente de liberação', authorizing: 'Encaminhado ao convênio', attendance: 'Em Atendimento' }
const auditPendingColumns = [
  { key: 'severity', label: 'Gravidade', format: (value: string) => value === 'critical' ? 'Crítico' : 'Atenção' },
  { key: 'stage', label: 'Etapa', format: (value: string) => auditStageLabels[value] || value },
  { key: 'patientName', label: 'Paciente' },
  { key: 'title', label: 'Pendência' },
  { key: 'responsibleUser', label: 'Usuário responsável', format: (value: string | null) => value || 'Não identificado' },
  { key: 'agendaReference', label: 'Agenda', format: (value: string | null) => value || 'Não informada' },
  { key: 'evidenceDate', label: 'Data', format: (value: string) => formatAuditDate(value) },
]
const stages = ref<ProcessStage[]>([]),
  loadError = ref(''),
  loading = ref(false),
  loaded = ref(false)
async function loadDashboard() {
  if (loading.value) return
  loading.value = true
  try {
    const response = (await api.get('/dashboard')).data
    if (!Array.isArray(response.stages)) throw new Error('Indicadores inválidos')
    stages.value = response.stages.map((stage: ProcessStage) => ({
      ...stage,
      value: Number(stage.value) || 0,
    }))
    totalUnique.value = response.total === undefined ? undefined : Number(response.total)
    loaded.value = true
    loadError.value = ''
  } catch {
    loadError.value = 'Não foi possível carregar os indicadores. Tente atualizar novamente.'
  } finally {
    loading.value = false
  }
}
onMounted(loadDashboard)
async function loadAudit(force = false) { if (auditLoading.value || (auditLoaded.value && !force)) return; auditLoading.value = true; try { audit.value = (await api.get('/treatment-audit', { params: { date_from: auditPeriod.from, date_to: auditPeriod.to } })).data; if (audit.value.period) { auditToday.value = audit.value.period.today; auditPeriod.from = audit.value.period.from; auditPeriod.to = audit.value.period.to } auditLoaded.value = true; loadError.value = '' } catch { loadError.value = 'Não foi possível carregar os indicadores de auditoria.' } finally { auditLoading.value = false } }
function openAuditTab() { activeTab.value = 'audit'; void loadAudit() }
function refreshCurrent() { if (activeTab.value === 'audit') void loadAudit(true); else void loadDashboard() }
function resetAuditPeriod() { auditPeriod.from = auditToday.value; auditPeriod.to = auditToday.value; void loadAudit(true) }
function auditWeek(value: string) { const date = new Date(`${value}T00:00:00.000Z`); if (Number.isNaN(date.getTime())) return ''; date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7)); return date.toISOString().slice(0, 10) }
function matchesAuditSelection(row: any, selection: AuditSelection) {
  if (selection.dimension === 'all') return true
  if (selection.dimension === 'severity') return row.severity === selection.value
  if (selection.dimension === 'week') return auditWeek(row.evidenceDate) === selection.value
  if (selection.dimension === 'type') return row.type === selection.value
  if (selection.dimension === 'stage') return row.stage === selection.value
  if (selection.dimension === 'responsibleUser') return selection.value === 'Não informado' ? !row.responsibleUser : row.responsibleUser === selection.value
  if (selection.dimension === 'agenda') return selection.value === 'Não informado' ? !row.agendaReference : row.agendaReference === selection.value
  return false
}
const auditPendingRows = computed(() => (Array.isArray(audit.value.alerts) ? audit.value.alerts : []).filter((row: any) => matchesAuditSelection(row, auditPendingSelection.value)))
const auditPendingTitle = computed(() => `${auditPendingSelection.value.label} (${auditPendingRows.value.length})`)
function openAuditPending(selection: AuditSelection) { auditPendingSelection.value = selection; auditPendingOpen.value = true }
function formatAuditDate(value: string) { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || ''); return match ? `${match[3]}/${match[2]}/${match[1]}` : '—' }

useFeedback(() => unwrapNoticeValue(loadError), () => 'error')
</script>
<style scoped>
.audit-period{display:flex;align-items:end;gap:12px;flex-wrap:wrap}.audit-period label{font-size:12px;color:#536174;min-width:160px}.audit-period .input{display:block;margin-top:5px}.audit-period p{flex:1 1 260px;font-size:12px;color:#667085;line-height:1.5}@media(max-width:640px){.audit-period label,.audit-period button{width:100%}}
</style>
