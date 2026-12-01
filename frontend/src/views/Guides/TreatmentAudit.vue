<template>
  <PageShell title="Auditoria de Tratamentos" subtitle="Lista operacional de erros e orientações para correção" list>
    <p v-if="loading && !loaded" role="status" class="text-sm text-gray-500">Calculando auditoria…</p>
    <template v-if="loaded">
      <DataList v-model:selected="selected" :items="visibleAlerts" :columns="columns" :actions="actions" :loading="loading" selection-key="patientName" bounded :empty-text="emptyText">
        <template #tabs>
          <nav class="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Etapas da auditoria">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              type="button"
              role="tab"
              class="shrink-0 whitespace-nowrap rounded-xl border px-4 py-2.5 text-sm font-semibold"
              :class="activeStage === tab.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-200 bg-white text-gray-600'"
              :aria-selected="activeStage === tab.key"
              @click="selectStage(tab.key)"
            >
              {{ tab.label }} <span class="ml-1 opacity-80">({{ stageCount(tab.key) }})</span>
            </button>
          </nav>
        </template>
        <template #filters><div class="list-filter-grid">
          <label class="filter-search">Pesquisar<input v-model="filters.search" class="input" placeholder="Paciente, alerta, convênio, responsável ou agenda" @keyup.enter="load()" /></label>
          <label>Data inicial<input v-model="filters.date_from" class="input" type="date" @keyup.enter="load()" /></label>
          <label>Data final<input v-model="filters.date_to" class="input" type="date" @keyup.enter="load()" /></label>
          <label>Gravidade<select v-model="filters.severity" class="input" @change="load()"><option value="">Todas</option><option value="critical">Crítico</option><option value="warning">Atenção</option></select></label>
          <button type="button" class="btn-primary" @click="load()">Aplicar</button>
          <button type="button" class="btn-secondary" @click="clear">Limpar</button>
        </div></template>
        <template #cell-title="{ item, value }"><RouterLink v-if="item.processId" class="link" :to="`/central-de-guias/tratamentos/${item.processId}`">{{ value }}</RouterLink><span v-else>{{ value }}</span><p class="mt-1 text-xs text-gray-500">{{ item.detail }}</p></template>
      </DataList>
    </template>
    <ListDetailDialog :open="correctionOpen" :title="selected?.lifecycleStatus === 'corrected' ? 'Correção identificada' : 'Plano de ação para correção'" wide @close="closeCorrection">
      <template v-if="selected">
        <div class="correction-heading">
          <div><span class="correction-severity" :class="{ 'is-corrected': selected.lifecycleStatus === 'corrected' }">{{ selected.lifecycleStatus === 'corrected' ? 'Corrigido' : selected.severity === 'critical' ? 'Crítico' : 'Atenção' }}</span><h3>{{ selected.title }}</h3><p>{{ selected.patientName }} · {{ stageLabels[selected.stage] || selected.stage }}</p></div>
          <span v-if="selected.lifecycleStatus !== 'corrected'" class="correction-mode">{{ correctionMode(selected.correction?.mode) }}</span>
        </div>
        <section v-if="selected.lifecycleStatus === 'corrected'" class="correction-section"><h4>Novo agendamento encontrado no histórico</h4><p><strong>Ocorrência original:</strong> {{ formatDateTime(selected.occurredAt) }}</p><p><strong>Criado em:</strong> {{ formatDateTime(selected.correctedAt) }}</p><p><strong>Data do novo atendimento:</strong> {{ formatDateTime(selected.correctionAppointmentAt) }}</p><p><strong>Agenda:</strong> {{ selected.correctionSchedule || 'Não informada' }}</p><p><strong>Profissional:</strong> {{ selected.correctionProfessional || 'Não informado' }}</p></section>
        <section v-else-if="selected.stage === 'capacity'" class="correction-section"><h4>Capacidade da agenda</h4><p><strong>Data e horário:</strong> {{ formatDateTime(selected.occurredAt) }}</p><p><strong>Agenda:</strong> {{ selected.evidence?.schedule || selected.agendaReference || 'Não informada' }}</p><p v-if="selected.type === 'SESSION_OVER_CAPACITY'"><strong>Sessão:</strong> {{ selected.evidence?.sessionStart }}–{{ selected.evidence?.sessionEnd }} · {{ selected.evidence?.patientCount }} pacientes (limite {{ selected.evidence?.limit }})</p><p v-else><strong>Status:</strong> {{ selected.evidence?.status || 'Não informado' }} · encaixe marcado explicitamente pelo Stenci</p></section>
        <section v-else class="correction-section"><h4>O que precisa ser corrigido</h4><p>{{ selected.correction?.summary || selected.detail }}</p></section>
        <section class="correction-section"><h4>Autoria e referência</h4><p><strong>Usuário identificado:</strong> {{ selected.responsibleUser || 'Não identificável nos eventos coletados' }}</p><p v-if="selected.responsibilityBasis">{{ selected.responsibilityBasis }}<span v-if="selected.type !== 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT' && selected.responsibilityAt"> · {{ formatDateTime(selected.responsibilityAt) }}</span></p><template v-if="selected.type === 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT'"><p><strong>Agenda no Stenci:</strong> {{ selected.evidence?.schedule || 'Não informada' }}</p><p><strong>Profissional de referência:</strong> {{ selected.agendaReference || 'Não informado' }}</p><p><strong>Atendimento que foi remarcado:</strong> {{ formatDateTime(selected.occurredAt) }}</p><p><strong>Remarcação lançada em:</strong> {{ selected.responsibilityAt ? formatDateTime(selected.responsibilityAt) : 'Não identificável nos eventos coletados' }}</p></template><p v-else><strong>Agenda de referência:</strong> {{ selected.agendaReference || 'Não informada' }}</p></section>
        <section v-if="selected.lifecycleStatus !== 'corrected'" class="correction-section"><h4>Plano de ação</h4><ol><li v-for="(step, index) in selected.correction?.steps || []" :key="index">{{ step }}</li></ol></section>
        <section v-if="selected.lifecycleStatus !== 'corrected'" class="correction-capability" :class="{ 'is-manual': !selected.correction?.action }">
          <strong>{{ selected.correction?.canAutoCorrect ? 'Correção automática disponível' : 'A correção exige ação humana' }}</strong>
          <p>{{ capabilityText(selected.correction) }}</p>
        </section>
        <section v-if="scheduleLoading || suggestion" class="correction-section schedule-suggestion" aria-live="polite">
          <h4>Sugestão pelo histórico do paciente</h4>
          <p v-if="scheduleLoading">Consultando histórico e disponibilidade atual no Stenci…</p>
          <template v-else-if="suggestion">
            <div class="schedule-summary">
              <p><strong>Padrão identificado:</strong> {{ usualDaysText }}<span v-if="suggestion.preferredTime">, por volta de {{ suggestion.preferredTime }}</span></p>
              <p><strong>Próxima data sugerida:</strong> {{ formatDate(suggestion.suggestedDate) }}</p>
              <p><strong>Profissional e agenda:</strong> {{ suggestion.professionalName || 'Profissional identificado no Stenci' }} · {{ suggestion.scheduleName || selected.agendaReference }}</p>
            </div>
            <label v-if="suggestion.normalSlots?.length" class="schedule-field">Horário normal disponível<select v-model="selectedSlotKey" class="input" @change="bookingConfirmed = false"><option value="">Selecione o horário</option><option v-for="slot in suggestion.normalSlots" :key="slot.startDate" :value="slot.startDate">{{ slot.time }}</option></select></label>
            <div v-else-if="suggestion.fitIn" class="fit-in-box"><strong>Profissional lotado nessa data</strong><p>Não foi encontrado horário normal compatível. O Stenci permite criar um encaixe às {{ suggestion.fitIn.time }}.</p></div>
            <p v-else class="schedule-empty">Não existe vaga normal nem posição segura para encaixe nessa data. Atualize depois que a agenda for ajustada.</p>
            <label v-if="selectedBooking" class="schedule-confirm"><input v-model="bookingConfirmed" type="checkbox" /> Confirmo a data, o horário e a criação {{ selectedBookingMode === 'FIT_IN' ? 'como encaixe' : 'como agendamento normal' }} no Stenci.</label>
          </template>
        </section>
      </template>
      <template #footer><button type="button" class="btn-secondary" :disabled="bookingLoading" @click="closeCorrection">Fechar</button><button v-if="selected?.correction?.action === 'SUGGEST_APPOINTMENT' && !suggestion" type="button" class="btn" :disabled="scheduleLoading" @click="loadSuggestion">{{ scheduleLoading ? 'Consultando…' : selected.correction.actionLabel }}</button><button v-else-if="selectedBooking" type="button" class="btn" :disabled="!bookingConfirmed || bookingLoading" @click="confirmScheduling">{{ bookingLoading ? 'Criando…' : selectedBookingMode === 'FIT_IN' ? 'Criar encaixe' : 'Criar agendamento' }}</button><button v-else-if="selected?.correction?.action && selected.correction.action !== 'SUGGEST_APPOINTMENT'" type="button" class="btn" @click="openCorrectionTarget">{{ selected.correction.actionLabel }}</button></template>
    </ListDetailDialog>
  </PageShell>
</template>
<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { unref as unwrapNoticeValue } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/plugins/axios'
import PageShell from '@/components/PageShell.vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import { useFeedback } from '@/composables/useNotifications'
const router = useRouter(), route = useRoute()
const loading = ref(false), loaded = ref(false), error = ref(''), success = ref(''), info = ref(''), selected = ref<any>(null), correctionOpen = ref(false), activeStage = ref('assessment')
const scheduleLoading = ref(false), bookingLoading = ref(false), suggestion = ref<any>(null), selectedSlotKey = ref(''), bookingConfirmed = ref(false), bookingKey = ref('')
const queryDate = (value: unknown) => typeof value === 'string' ? value : ''
const filters = reactive({ search: '', severity: '', date_from: queryDate(route.query.date_from), date_to: queryDate(route.query.date_to) })
const serverToday = ref('')
const data = reactive<any>({ alerts: [], correctedAlerts: [], summary: {}, coverage: {}, limitations: [] })
const stageLabels: Record<string, string> = { assessment: 'Aguardando avaliação', preparation: 'Central de Guias', ready: 'Pendente de liberação', authorizing: 'Encaminhado ao convênio', attendance: 'Em Atendimento', capacity: 'Agenda e Encaixes' }
const tabs = [
  { key: 'assessment', label: 'Aguardando Avaliação' },
  { key: 'preparation', label: 'Aguardando Central de Guias' },
  { key: 'ready', label: 'Pendente de Liberação' },
  { key: 'authorizing', label: 'Encaminhados ao Convênio' },
  { key: 'attendance', label: 'Em Atendimento' },
  { key: 'capacity', label: 'Agenda e Encaixes' },
  { key: 'corrected', label: 'Corrigidos' },
]
const visibleAlerts = computed(() => activeStage.value === 'corrected' ? data.correctedAlerts : data.alerts.filter((item: any) => item.stage === activeStage.value))
const baseColumns = [
  { key: 'severity', label: 'Gravidade', format: (value: string) => value === 'critical' ? 'Crítico' : 'Atenção' },
  { key: 'stage', label: 'Etapa', format: (value: string) => stageLabels[value] || value },
  { key: 'patientName', label: 'Paciente' }, { key: 'title', label: 'Alerta' },
  { key: 'responsibleUser', label: 'Usuário responsável', format: (value: string | null) => value || 'Não identificado' },
  { key: 'agendaReference', label: 'Agenda de referência', format: (value: string | null) => value || 'Não informada' },
  { key: 'evidenceDate', label: 'Data do alerta', format: (value: string) => formatDate(value) },
]
const columns = computed(() => activeStage.value === 'corrected'
  ? [...baseColumns, { key: 'correctedAt', label: 'Corrigido em', format: (value: string) => formatDateTime(value) }]
  : baseColumns)
const emptyText = computed(() => activeStage.value === 'corrected'
  ? 'Nenhum alerta corrigido foi identificado para o período selecionado.'
  : 'Nenhum alerta encontrado nesta etapa para os filtros atuais.')
const actions = computed(() => [
  { icon: activeStage.value === 'corrected' ? 'eye' : 'edit', label: activeStage.value === 'corrected' ? 'Ver correção' : 'Corrigir', title: activeStage.value === 'corrected' ? 'Ver correção identificada' : 'Corrigir alerta selecionado', disabled: !selected.value, onClick: openCorrection },
  { icon: 'refresh', label: 'Atualizar auditoria', disabled: loading.value, onClick: refresh },
])
async function load(forceHistory = false) { if (loading.value) return; loading.value = true; try { const response = (await api.get('/treatment-audit', { params: { ...filters, ...(forceHistory ? { refresh_history: '1' } : {}) } })).data; Object.assign(data, response); if (response.period) { serverToday.value = response.period.today; filters.date_from = response.period.from; filters.date_to = response.period.to } loaded.value = true; selected.value = null; error.value = ''; info.value = Array.isArray(response.limitations) ? response.limitations.join(' ') : '' } catch (e: any) { error.value = e.response?.data?.error || 'Não foi possível carregar a auditoria.' } finally { loading.value = false } }
function refresh() { void load(true) }
function clear() { filters.search = ''; filters.severity = ''; filters.date_from = serverToday.value; filters.date_to = serverToday.value; void load() }
function formatDate(value: string) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '—'; const [year, month, day] = value.split('-'); return `${day}/${month}/${year}` }
function formatDateTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(date) }
function stageCount(stage: string) { return stage === 'corrected' ? data.correctedAlerts.length : data.alerts.filter((item: any) => item.stage === stage).length }
function selectStage(stage: string) { activeStage.value = stage; selected.value = null }
function correctionMode(mode: string) { return ({ REALMED_ASSISTED: 'Assistida pelo Realmed', EXTERNAL_ASSISTED: 'Convênio + Realmed', MANUAL_STENCI: 'Manual no Stenci', ORIENTATION_ONLY: 'Somente orientação' } as Record<string, string>)[mode] || 'Somente orientação' }
function capabilityText(correction: any) {
  if (correction?.action === 'SUGGEST_APPOINTMENT') return 'O Realmed consulta o histórico e a agenda atual. A criação só ocorre depois da escolha e confirmação explícita do usuário.'
  if (correction?.mode === 'REALMED_ASSISTED') return 'O Realmed abre diretamente a tela adequada, mas não conclui etapas, cria tratamentos ou altera status sem sua conferência.'
  if (correction?.mode === 'EXTERNAL_ASSISTED') return 'O contato com o convênio é externo. O Realmed abre a Liberação para registrar somente o resultado comprovado.'
  if (correction?.mode === 'MANUAL_STENCI') return 'A integração atual é somente leitura para esta operação. Faça a alteração no Stenci; uma coleta posterior permitirá que a auditoria confira o resultado.'
  return 'O sistema apresenta a orientação e volta a verificar a evidência quando a auditoria for atualizada.'
}
const usualDaysText = computed(() => suggestion.value?.usualDays?.map((item: any) => item.label).join(', ') || 'padrão não identificado')
const selectedBooking = computed(() => {
  if (!suggestion.value) return null
  if (suggestion.value.normalSlots?.length) return suggestion.value.normalSlots.find((item: any) => item.startDate === selectedSlotKey.value) || null
  return suggestion.value.fitIn || null
})
const selectedBookingMode = computed(() => suggestion.value?.normalSlots?.length ? 'NORMAL' : 'FIT_IN')
function resetScheduling() { scheduleLoading.value = false; bookingLoading.value = false; suggestion.value = null; selectedSlotKey.value = ''; bookingConfirmed.value = false; bookingKey.value = '' }
function resetSuggestionOnly() { suggestion.value = null; selectedSlotKey.value = ''; bookingConfirmed.value = false; bookingKey.value = '' }
function openCorrection() { resetScheduling(); correctionOpen.value = true }
function closeCorrection() { if (bookingLoading.value) return; correctionOpen.value = false; resetScheduling() }
async function loadSuggestion() {
  if (!selected.value?.appointmentId || scheduleLoading.value) return
  scheduleLoading.value = true; error.value = ''; resetSuggestionOnly()
  try {
    suggestion.value = (await api.get(`/treatment-audit/appointments/${selected.value.appointmentId}/suggestion`, { params: { alert_type: selected.value.type } })).data
    if (suggestion.value.normalSlots?.length === 1) selectedSlotKey.value = suggestion.value.normalSlots[0].startDate
  } catch (e: any) { error.value = e.response?.data?.error || 'Não foi possível consultar a próxima data no Stenci.' }
  finally { scheduleLoading.value = false }
}
async function confirmScheduling() {
  const target = selectedBooking.value
  if (!target || !bookingConfirmed.value || bookingLoading.value || !selected.value?.appointmentId) return
  bookingLoading.value = true; error.value = ''; success.value = ''
  if (!bookingKey.value) bookingKey.value = `audit-${crypto.randomUUID()}`
  try {
    await api.post(`/treatment-audit/appointments/${selected.value.appointmentId}/schedule`, { alertType: selected.value.type, mode: selectedBookingMode.value, scheduleId: target.scheduleId, professionalId: target.professionalId, startDate: target.startDate, endDate: target.endDate }, { headers: { 'Idempotency-Key': bookingKey.value } })
    success.value = `${selectedBookingMode.value === 'FIT_IN' ? 'Encaixe' : 'Agendamento'} criado e conferido no Stenci. O histórico será atualizado e a ocorrência irá para Corrigidos.`
    correctionOpen.value = false; resetScheduling()
    await load(true)
  } catch (e: any) { error.value = e.response?.data?.error || 'Não foi possível criar o agendamento no Stenci.' }
  finally { bookingLoading.value = false }
}
async function openCorrectionTarget() {
  const action = selected.value?.correction?.action
  if (action === 'NEW_TREATMENT') await router.push('/central-de-guias/novo')
  else if (selected.value?.processId) await router.push({ path: `/central-de-guias/tratamentos/${selected.value.processId}`, query: action === 'OPEN_CENTRAL' ? { documents: '1' } : { authorization: '1' } })
}
void load()
useFeedback(() => unwrapNoticeValue(error), () => 'error')
useFeedback(() => unwrapNoticeValue(success), () => 'success')
useFeedback(() => unwrapNoticeValue(info), () => 'info')
</script>
<style scoped>
.correction-heading{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding-bottom:16px;border-bottom:1px solid #e5e7eb}.correction-heading h3{font-size:18px;font-weight:700;margin:5px 0}.correction-heading p,.correction-section p,.correction-capability p{color:#5f6b7a;font-size:13px;line-height:1.6}.correction-severity,.correction-mode{display:inline-flex;border-radius:999px;padding:4px 9px;font-size:11px;font-weight:700;background:#fff1f0;color:#b42318}.correction-severity.is-corrected{background:#ecfdf3;color:#067647}.correction-mode{background:#eef2ff;color:#4f46a5;white-space:nowrap}.correction-section{margin-top:18px}.correction-section h4,.correction-capability strong{font-size:13px;font-weight:700}.correction-section ol{list-style:decimal;margin:9px 0 0 20px;color:#394657;font-size:13px;line-height:1.7}.correction-section li+li{margin-top:5px}.correction-capability{margin-top:20px;padding:13px 15px;border:1px solid #c7d7fe;border-radius:10px;background:#f5f8ff}.correction-capability.is-manual{border-color:#f5d7a1;background:#fff9ed}.correction-capability p{margin-top:4px}.schedule-suggestion{border-top:1px solid #e5e7eb;padding-top:18px}.schedule-summary{margin-top:9px;padding:12px 14px;border-radius:10px;background:#f8fafc}.schedule-summary p+p{margin-top:4px}.schedule-field{display:block;margin-top:14px;font-size:13px;font-weight:700}.schedule-field .input{margin-top:6px}.fit-in-box{margin-top:14px;padding:13px 15px;border:1px solid #f5d7a1;border-radius:10px;background:#fff9ed}.fit-in-box p,.schedule-empty{margin-top:5px;color:#5f6b7a;font-size:13px}.schedule-confirm{display:flex;align-items:flex-start;gap:9px;margin-top:14px;padding:12px;border:1px solid #c7d7fe;border-radius:10px;font-size:13px;line-height:1.5}.schedule-confirm input{margin-top:3px}.schedule-empty{padding:12px;border-radius:10px;background:#f8fafc}@media(max-width:640px){.correction-heading{flex-direction:column}.correction-mode{white-space:normal}}
</style>
