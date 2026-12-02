<template>
  <PageShell list :title="month ? `Repasse ${month.version || 'V2'} · ${transferMonth(month.referenceMonth)} · ${transferLabel(month)}` : 'Repasse mensal'">
    <template #actions>
      <span v-if="month" class="transfer-summary"><strong>{{ currency(monthTotal) }}</strong> · {{ monthRecordCount }} registros</span>
      <button v-if="month" type="button" class="btn-secondary transfer-compact-button" @click="coverageOpen = true">
        {{ incompleteCoverage ? 'Cobertura parcial' : 'Períodos' }}
      </button>
      <TableActionToolbar v-if="month && monthActions.length" :actions="monthActions" />
    </template>
    <p v-if="loadingMonth && !month" role="status">Carregando repasse…</p>
    <section v-if="month" class="transfer-workspace">
      <section aria-label="Profissionais" class="transfer-professionals">
        <DataList :items="visibleProfessionals" :columns="professionalColumns" :selected="professional" embedded
          :page="professionalPage" :server-total="month.professionals.length" :fixed-page-size="professionalsPerPage"
          :show-selection-label="false" :sort="professionalSort" empty-text="Nenhum profissional neste repasse."
          @update:selected="chooseProfessional" @update:page="professionalPage = $event" @update:sort="sortProfessionals" />
      </section>

      <section v-if="professional" aria-label="Atendimentos" class="transfer-attendances">
        <DataList :items="items" :columns="lineColumns" :actions="actions" :loading="loadingLines"
          :selectable="false" open-rows :server-total="total" :page="page" :initial-page-size="5" :sort="lineSort"
          :row-height="34" :measure-rows="false" :layout-key="month.version" bounded embedded
          empty-text="Nenhum atendimento deste profissional neste repasse."
          @update:page="changePage" @update:page-size="changeSize" @update:sort="sortLines" @row-dblclick="openCalculation">
          <template #actions>
            <span class="transfer-attendance-label" :title="professional.name">Atendimentos · {{ professional.name }}</span>
            <button v-if="selected.size" type="button" class="transfer-clear" :disabled="busy" @click="clearSelection"
              :title="'Limpar seleção'" :aria-label="'Limpar seleção de ' + selected.size + ' atendimentos'">{{ selected.size }} selecionados ×</button>
            <TableActionToolbar :actions="exportActions" :busy="downloading || busy"
              :label="month.version === 'V1' ? 'Exportações do profissional' : 'Exportações do repasse'" />
          </template>
          <template #header-check>
            <input type="checkbox" aria-label="Selecionar todos os atendimentos desta página" :checked="allPageSelected"
              :indeterminate="somePageSelected && !allPageSelected" :disabled="!items.length || loadingLines || busy"
              @change="selectPage(($event.target as HTMLInputElement).checked)" />
          </template>
          <template #cell-check="{ item }">
            <input type="checkbox" :checked="selected.has(item.id)" :disabled="busy || loadingLines"
              :aria-label="'Selecionar atendimento de ' + item.patient + ' em ' + transferDate(item.date)" @change="toggle(item)" />
          </template>
          <template #cell-patient="{ item }">
            <span>{{ item.patient }}</span>
            <span v-if="item.reviewAlerts?.length" class="mt-0.5 flex flex-wrap gap-x-2 text-xs font-semibold"
              :title="item.reviewAlerts.map((alert: ReviewAlert) => alert.message).join('\n')">
              <span v-if="item.reviewAlerts.some((alert: ReviewAlert) => alert.kind === 'DUPLICATE')" class="text-amber-800">Paciente repetido</span>
              <span v-if="item.reviewAlerts.some((alert: ReviewAlert) => alert.kind === 'PRICE')" class="text-red-800">Valor fora do padrão</span>
            </span>
          </template>
          <template #cell-origin="{ item }">{{ originLabel(item) }}</template>
          <template #cell-legacy="{ item }">
            <span class="transfer-procedure">
              <span v-if="item.issues.length || item.legacy?.alert" class="transfer-warning" :title="legacyWarning(item)"
                :aria-label="legacyWarning(item)">!</span>
              <span class="transfer-truncate" :title="procedureLabel(item)">{{ procedureLabel(item) }}</span>
            </span>
          </template>
          <template #cell-amountCents="{ item }">
            <div class="transfer-amount" @contextmenu.prevent="openContext($event, item)" @dblclick="openAmount($event, item)">
              <form v-if="editingLine?.id === item.id" class="transfer-edit" @submit.prevent="saveEdit" @keydown.esc.stop.prevent="cancelEdit">
                <input ref="amountInput" v-model="draftAmount" class="input transfer-edit-input" inputmode="decimal" maxlength="16"
                  :aria-label="'Valor do repasse (R$) de ' + item.patient" required :disabled="busy" />
                <button type="submit" aria-label="Salvar valor" title="Salvar valor" :disabled="busy || inputAmount === null">✓</button>
                <button type="button" aria-label="Cancelar edição" title="Cancelar edição" :disabled="busy" @click="cancelEdit">×</button>
              </form>
              <template v-else>
                <button v-if="canEdit" type="button" class="transfer-value" :class="{ 'is-adjusted': isAdjusted(item) }"
                  :aria-label="'Editar valor de ' + item.patient + ': ' + amountLabel(item.amountCents)"
                  :title="'Duplo clique para editar · ' + amountLabel(item.amountCents)" :disabled="busy || loadingLines"
                  @click="activateValue($event, item)" @dblclick.stop="startEdit(item)">{{ amountLabel(item.amountCents) }}</button>
                <span v-else class="transfer-value" :class="{ 'is-adjusted': isAdjusted(item) }">{{ amountLabel(item.amountCents) }}</span>
                <button v-if="item.hasValueHistory || isAdjusted(item)" type="button" class="transfer-info"
                  :aria-label="'Histórico do valor de ' + item.patient" title="Histórico do valor" @click="openHistory(item)">
                  <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="10" cy="10" r="8" /><path d="M10 9v5m0-8v1" />
                  </svg>
                </button>
              </template>
            </div>
          </template>
        </DataList>
      </section>
    </section>

    <ListDetailDialog :open="coverageOpen" title="Períodos e cobertura na geração" @close="coverageOpen = false">
      <p v-if="incompleteCoverage" class="mb-2 text-sm text-amber-800">O repasse foi gerado com cobertura parcial.</p>
      <ul class="space-y-1 text-sm">
        <li v-for="window in month?.coverage" :key="window.id">
          {{ window.name }} · {{ transferDate(window.from) }} a {{ transferDate(window.to) }}
          <template v-if="window.days !== undefined"> · {{ window.collected }} de {{ window.days }} dias coletados</template>
        </li>
      </ul>
    </ListDetailDialog>

    <Teleport to="body">
      <div v-if="context" class="fixed inset-0 z-[90]" @pointerdown.self="closeContext()" @contextmenu.self.prevent="closeContext()">
        <div class="fixed rounded-lg border border-gray-200 bg-white p-1 shadow-lg" :style="{ left: context.x + 'px', top: context.y + 'px' }"
          @keydown.esc.prevent="closeContext(true)">
          <button ref="contextButton" type="button" class="btn-secondary" @click="openHistory(context.item)">Histórico</button>
        </div>
      </div>
    </Teleport>

    <ListDetailDialog :open="Boolean(lineDialog)" title="Cálculo do atendimento" wide @close="closeCalculation">
      <div v-if="lineDialog" class="space-y-3 text-sm">
        <p><strong>{{ lineDialog.patient }}</strong> · {{ transferDate(lineDialog.date) }} · {{ lineDialog.insurance }}</p>
        <div class="calculation-summary">
          <span>Valor calculado: <strong>{{ amountLabel(calculatedAmount) }}</strong></span>
          <span>Valor atual:</span>
          <FinancialTransferField label="Valor atual do repasse" :display="amountLabel(lineDialog.amountCents)"
            :initial="decimalInput(lineDialog.amountCents ?? undefined)" :allow-negative="month?.version === 'V1'"
            :active="calculationField === 'payable'" :editable="canEditCalculation('payable')" :busy="busy"
            @begin="calculationField = 'payable'" @cancel="calculationField = ''" @save="value => saveCalculation('payable', value)" />
          <span v-if="lineDialog.hasCalculationAdjustment" class="text-gray-600">Original: {{ amountLabel(lineDialog.originalCents) }}</span>
          <button v-if="lineDialog.hasValueHistory || isAdjusted(lineDialog)" type="button" class="calculation-history" @click="openHistory(lineDialog)">Histórico</button>
        </div>
        <p v-if="lineDialog.issues.length" class="text-amber-800">{{ lineDialog.issues.join('; ') }}.</p>
        <ul v-if="lineDialog.reviewAlerts?.length" class="list-disc space-y-1 pl-5">
          <li v-for="alert in lineDialog.reviewAlerts" :key="alert.message"
            :class="alert.kind === 'PRICE' ? 'text-red-800' : 'text-amber-800'">{{ alert.message }}</li>
        </ul>
        <div v-if="lineDialog.legacy" class="space-y-2">
          <dl class="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div v-for="(value, field) in lineDialog.legacy.raw" :key="field">
              <dt>{{ field }}</dt>
              <dd>
                <FinancialTransferField v-if="legacyInputs[field]" :label="field" :display="legacyDisplay(field, value)"
                  :initial="legacyInput(value)" :rule="legacyInputs[field] === 'rule' ? legacyRule(value) : undefined"
                  :active="calculationField === field" :editable="canEditCalculation(field)" :busy="busy" allow-negative
                  @begin="calculationField = field" @cancel="calculationField = ''"
                  @save="(next, rule) => saveCalculation(legacyInputs[field], next, undefined, rule)" />
                <span v-else class="font-medium">{{ value ?? '—' }}</span>
              </dd>
            </div>
          </dl>
          <p v-if="lineDialog.legacy.alert" class="text-amber-800">{{ lineDialog.legacy.alert['Motivo do alerta'] }}</p>
        </div>
        <DataList v-if="lineDialog.procedures.length" :items="lineDialog.procedures.map((item, index) => ({ ...item, id: index }))"
          :columns="calculationColumns" :selectable="false" embedded all-rows>
          <template v-for="field in procedureInputs" :key="field.key" #[`cell-${field.key}`]="{ item }">
            <FinancialTransferField :label="field.label + ' · ' + (item.code || 'Procedimento') + ' (' + (item.id + 1) + ')'"
              :display="field.percent ? percentage(item[field.key] ?? null) : currency(item[field.key] ?? null)"
              :initial="decimalInput(item[field.key] ?? undefined)" :percent="field.percent" :busy="busy"
              :active="calculationField === field.key + ':' + item.id"
              :editable="Number.isInteger(item.quantity) && item.quantity > 0 && Number.isInteger(item[field.key]) && canEditCalculation(field.key + ':' + item.id)"
              @begin="calculationField = field.key + ':' + item.id" @cancel="calculationField = ''"
              @save="value => saveCalculation(field.key, value, item.id)" />
          </template>
        </DataList>
      </div>
    </ListDetailDialog>

    <ListDetailDialog :open="Boolean(historyLine)" title="Histórico do valor" @close="closeHistory">
      <p v-if="historyLine" class="mb-3 text-sm">{{ historyLine.patient }} · {{ transferDate(historyLine.date) }} · Valor calculado {{ amountLabel(historyLine.originalCents) }}</p>
      <p v-if="historyLoading" role="status">Carregando histórico…</p>
      <p v-else-if="!historyItems.length" class="text-sm">Nenhuma alteração registrada.</p>
      <ol v-else class="divide-y text-sm">
        <li v-for="entry in historyItems" :key="entry.id" class="py-2">
          <p><strong>{{ entry.changes?.length ? 'Cálculo ajustado' : eventLabels[entry.event] }}</strong> · {{ dateTime.format(new Date(entry.createdAt)) }} · {{ entry.actor || 'Usuário não localizado' }}</p>
          <p v-if="entry.event === 'EDIT'">{{ amountLabel(entry.beforeCents) }} → {{ amountLabel(entry.afterCents) }}</p>
          <ul v-if="entry.changes?.length" class="mt-1 space-y-1 text-gray-700">
            <li v-for="change in entry.changes" :key="change.label">
              {{ change.label }} · {{ auditValue(change.before, change.unit) }} → {{ auditValue(change.after, change.unit) }}
            </li>
          </ul>
          <p v-if="entry.toMonth">{{ transferMonth(entry.fromMonth) }}{{ entry.fromRun ? ' · ' + entry.fromRun : '' }} → {{ transferMonth(entry.toMonth) }}{{ entry.toRun ? ' · ' + entry.toRun : '' }}</p>
        </li>
      </ol>
    </ListDetailDialog>

    <ListDetailDialog :open="Boolean(batchAction)" :title="batchAction === 'DELETE' ? 'Excluir atendimentos do repasse' : 'Transferir atendimentos'" @close="closeBatch">
      <p class="mb-3 text-sm">{{ selected.size }} atendimento(s) selecionado(s).</p>
      <p v-if="batchAction === 'DELETE'" class="text-sm">Os registros serão retirados deste repasse e a exclusão ficará no histórico.</p>
      <label v-else class="block">Repasse de destino
        <select v-model.number="destinationId" class="input mt-1 w-full" :disabled="busy || destinationsLoading">
          <option :value="0">{{ destinationsLoading ? 'Carregando…' : 'Selecione o repasse de destino' }}</option>
          <option v-for="destination in destinations" :key="destination.id" :value="destination.id">{{ transferMonth(destination.referenceMonth) }} · {{ transferLabel(destination) }}</option>
        </select>
        <span v-if="!destinationsLoading && !destinations.length" class="mt-2 block text-sm">Gere outro repasse para receber os registros.</span>
      </label>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="busy" @click="closeBatch">Cancelar</button>
        <button type="button" class="btn-primary" :disabled="busy || (batchAction === 'TRANSFER' && !destinationId)" @click="saveBatch">
          {{ batchAction === 'DELETE' ? 'Excluir selecionados' : 'Transferir selecionados' }}
        </button>
      </template>
    </ListDetailDialog>

    <FinancialTransferGeneration v-if="editingMonth && month" :version="month.version || 'V2'" :month-id="month.id"
      @close="editingMonth = false" @saved="finishRecalculation" />
    <FinancialTransferDelete v-if="deletingMonth && month" :transfer="month"
      @close="deletingMonth = false" @deleted="afterDeleteMonth" />
  </PageShell>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DataList, { type ListColumn, type ListSort } from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import PageShell from '@/components/PageShell.vue'
import TableActionToolbar from '@/components/TableActionToolbar.vue'
import { useAuthUser } from '@/composables/useAuthUser'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { transferDate, transferError, transferMonth, transferLabel, type TransferVersion } from '@/utils/financialTransferPeriods'
import { currency, decimalInput, hundredths, percentage } from '@/utils/transferAmounts'
import FinancialTransferField from './FinancialTransferField.vue'
import FinancialTransferGeneration from './FinancialTransferGeneration.vue'
import FinancialTransferDelete from './FinancialTransferDelete.vue'

type Professional = { id: number; name: string; total: number; totalCents: number; pending: number }
type Month = { id: number; revision: number; label?: string; referenceMonth: string; version?: TransferVersion; professionals: Professional[];
  coverage: { id: number; name: string; from: string; to: string; days?: number; collected?: number }[] }
type Procedure = { code: string; description: string; quantity: number; unitCents: number | null; regularBps?: number | null; indicationBps?: number | null; regularCents: number | null; indicationCents: number | null }
type Legacy = { raw: Record<string, string | number | null>; alert: Record<string, string | number | null> | null }
type ReviewAlert = { kind: 'DUPLICATE' | 'PRICE'; message: string }
type Line = { id: number; professionalId: number; patient: string; insurance: string | null; date: string;
  amountCents: number | null; originalCents: number | null; revision: number; executor: boolean; receivesIndication: boolean;
  issues: string[]; procedures: Procedure[]; legacy?: Legacy; hasValueHistory?: boolean; hasCalculationAdjustment?: boolean;
  calculatedCents?: number | null; reviewAlerts?: ReviewAlert[] }
type AuditChange = { label: string; unit: 'money' | 'percent' | 'text'; before: number | string | null; after: number | string | null }
type HistoryEntry = { id: number; event: string; beforeCents: number | null; afterCents: number | null; fromMonth: string; toMonth: string | null; fromRun?: string; toRun?: string; actor: string; createdAt: string; changes?: AuditChange[] }
type BatchAction = 'DELETE' | 'TRANSFER'

const route = useRoute()
const router = useRouter()
const { canOperational } = useAuthUser()
const canEdit = computed(() => canOperational('financial_transfers', 'canEdit'))
const canDelete = computed(() => canOperational('financial_transfers', 'canDelete'))
const canSelect = computed(() => canEdit.value || canDelete.value)
const endpoint = '/financial-transfer-months'
const url = computed(() => endpoint + '/' + route.params.id)
const month = ref<Month | null>(null), professionalId = ref(0)
const editingMonth = ref(false)
const deletingMonth = ref(false)
const loadingMonth = ref(false), loadingLines = ref(false), items = ref<Line[]>([]), total = ref(0), page = ref(1), size = ref(5)
const professionalsPerPage = 4
const professionalPage = ref(1)
const professionalSort = ref<ListSort>({ key: 'name', direction: 'asc' })
const lineSort = ref<ListSort>({ key: 'date', direction: 'desc' })
const selected = ref(new Map<number, number>()), busy = ref(false)
const lineDialog = ref<Line | null>(null), editingLine = ref<Line | null>(null), draftAmount = ref('')
const calculationField = ref('')
const amountInput = ref<HTMLInputElement>()
const coverageOpen = ref(false)
const historyLine = ref<Line | null>(null), historyItems = ref<HistoryEntry[]>([]), historyLoading = ref(false)
const context = ref<{ item: Line; x: number; y: number; trigger: HTMLElement | null } | null>(null)
const contextButton = ref<HTMLButtonElement>()
const batchAction = ref<BatchAction | null>(null), destinationId = ref(0), destinationsLoading = ref(false)
const destinations = ref<{ id: number; referenceMonth: string; label?: string }[]>([])
const downloading = ref(false)
const inputAmount = computed(() => {
  const value = draftAmount.value.trim()
  if (month.value?.version === 'V1' && value.startsWith('-')) {
    const unsigned = hundredths(value.slice(1))
    return unsigned === null ? null : -unsigned
  }
  return hundredths(value)
})
const professional = computed<Professional | undefined>(() => month.value?.professionals.find(row => row.id === professionalId.value))
const monthTotal = computed(() => month.value?.professionals.reduce((sum, row) => sum + row.totalCents, 0) || 0)
const monthRecordCount = computed(() => month.value?.professionals.reduce((sum, row) => sum + row.total, 0) || 0)
const incompleteCoverage = computed(() => month.value?.coverage.some(window => window.days !== undefined && (window.collected ?? 0) < window.days))
const sortedProfessionals = computed(() => {
  const { key, direction } = professionalSort.value
  const numeric = key as 'total' | 'pending' | 'totalCents'
  const names = (a: Professional, b: Professional) => a.name.localeCompare(b.name, 'pt-BR')
  return [...(month.value?.professionals || [])].sort((a, b) => {
    const comparison = key === 'name' ? names(a, b) : a[numeric] - b[numeric]
    return comparison * (direction === 'asc' ? 1 : -1) || names(a, b) || a.id - b.id
  })
})
const visibleProfessionals = computed(() => {
  const start = (professionalPage.value - 1) * professionalsPerPage
  return sortedProfessionals.value.slice(start, start + professionalsPerPage)
})
const somePageSelected = computed(() => items.value.some(item => selected.value.has(item.id)))
const allPageSelected = computed(() => items.value.length > 0 && items.value.every(item => selected.value.has(item.id)))
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
const amountLabel = (value: number | null) => value === null ? 'Pendente' : currency(value)
const calculatedAmount = computed(() => lineDialog.value?.calculatedCents === undefined ? lineDialog.value?.originalCents ?? null : lineDialog.value.calculatedCents)
const originLabel = (line: Line) => line.executor && line.receivesIndication ? 'Atendimento e indicação' : line.executor ? 'Atendimento' : 'Indicação'
const procedureLabel = (line: Line) => [line.legacy?.raw['Código'], line.legacy?.raw.Procedimento].filter(Boolean).join(' · ')
const legacyWarning = (line: Line) => [line.issues.length && 'Erro de acerto', line.legacy?.alert && 'Alerta de preço'].filter(Boolean).join(' · ')
const isAdjusted = (line: Line) => line.amountCents !== line.originalCents
const eventLabels: Record<string, string> = { EDIT: 'Valor alterado', DELETE: 'Excluído', TRANSFER: 'Transferido',
  RECALCULATE: 'Recalculado', OMIT: 'Removido pelo recálculo', RESTORE: 'Reincluído pelo recálculo' }
const legacyInputs: Readonly<Record<string, string>> = Object.freeze({
  'Valor bruto R$': 'gross', 'Valor convênio R$': 'insurance', 'Valor líquido R$': 'net',
  'Instituição R$': 'institution', 'Regra executante': 'rule', 'Acerto executante R$': 'payable',
})
const procedureInputs = [
  { key: 'unitCents', label: 'Valor unitário', percent: false },
  { key: 'regularBps', label: 'Percentual principal', percent: true },
  { key: 'indicationBps', label: 'Percentual de indicação', percent: true },
]
const professionalColumns: ListColumn[] = [
  { key: 'name', label: 'Profissional', width: '46%', sortable: true }, { key: 'total', label: 'Registros', sortable: true },
  { key: 'pending', label: 'Pendências', sortable: true }, { key: 'totalCents', label: 'Total', sortable: true, format: currency },
]
const lineColumns = computed<ListColumn[]>(() => [
  ...(canSelect.value ? [{ key: 'check', label: 'Seleção', width: '2.5rem' }] : []),
  { key: 'patient', label: 'Paciente', sortable: true }, { key: 'date', label: 'Atendimento', width: '7.25rem', sortable: true, format: transferDate },
  { key: 'insurance', label: 'Convênio', width: '17%', sortable: true },
  month.value?.version === 'V1' ? { key: 'legacy', label: 'Procedimento', width: '23%', sortable: true } : { key: 'origin', label: 'Parcela', width: '16%', sortable: true, format: (_, item) => originLabel(item) },
  { key: 'amountCents', label: 'Repasse', width: '8.5rem', sortable: true, format: amountLabel },
])
const calculationColumns: ListColumn[] = [
  { key: 'code', label: 'Código' }, { key: 'description', label: 'Procedimento' },
  { key: 'quantity', label: 'Quantidade' }, { key: 'unitCents', label: 'Valor unitário', format: currency },
  { key: 'regularBps', label: '% principal' }, { key: 'indicationBps', label: '% indicação' },
  { key: 'regularCents', label: 'Principal', format: currency }, { key: 'indicationCents', label: 'Indicação', format: currency },
]
const actions = computed(() => [
  ...(canEdit.value ? [{ icon: 'open', label: 'Transferir selecionados', disabled: !selected.value.size || busy.value || !!editingLine.value, onClick: () => openBatch('TRANSFER') }] : []),
  ...(canDelete.value ? [{ icon: 'delete', label: 'Excluir selecionados', disabled: !selected.value.size || busy.value || !!editingLine.value, onClick: () => openBatch('DELETE') }] : []),
  { icon: 'refresh', label: 'Atualizar atendimentos', disabled: busy.value || !!editingLine.value, onClick: refresh },
])
const monthActions = computed(() => [
  ...(canEdit.value ? [{ icon: 'edit', label: 'Editar repasse', disabled: busy.value || !!editingLine.value,
    onClick: () => { editingMonth.value = true } }] : []),
  ...(canDelete.value ? [{ icon: 'delete', label: 'Excluir repasse', disabled: busy.value || !!editingLine.value,
    onClick: () => { deletingMonth.value = true } }] : []),
])
function afterDeleteMonth(id: number) {
  if (month.value?.id !== id) return
  deletingMonth.value = false
  void router.replace({ path: '/financeiro/repasses', query: { version: month.value.version || 'V2' } })
}
const exportActions = computed(() => [
  { icon: 'filePdf', label: 'Abrir PDF', title: month.value?.version === 'V1' ? 'Abrir PDF do profissional em nova aba' : 'Abrir PDF do mês em nova aba', onClick: () => openReport('pdf') },
  ...(month.value?.version === 'V1' ? [{ icon: 'fileExcel', label: 'Baixar Excel', title: 'Baixar planilha de conferência (Excel)', onClick: () => openReport('xlsx') }] : []),
])

async function loadMonth() {
  const requestUrl = url.value
  loadingMonth.value = true
  try {
    const { data } = await api.get<Month>(requestUrl)
    if (requestUrl !== url.value) return
    month.value = data
    if (!data.professionals.some(row => row.id === professionalId.value)) {
      professionalId.value = data.professionals.find(row => row.total)?.id || data.professionals[0]?.id || 0
      page.value = 1
      locateProfessional()
    }
    professionalPage.value = Math.min(professionalPage.value, Math.max(1, Math.ceil(data.professionals.length / professionalsPerPage)))
  } catch (error) {
    if (requestUrl === url.value) notify(transferError(error, 'Não foi possível carregar o repasse.'), 'error')
  } finally { if (requestUrl === url.value) loadingMonth.value = false }
}
let lineVersion = 0
async function loadLines() {
  const version = ++lineVersion
  const requestUrl = url.value
  if (!professionalId.value) {
    items.value = []
    total.value = 0
    loadingLines.value = false
    return
  }
  loadingLines.value = true
  try {
    const { data } = await api.get<{ items: Line[]; total: number; page: number }>(requestUrl + '/lines', {
      params: { professionalId: professionalId.value, page: page.value, pageSize: size.value, sort: lineSort.value.key, direction: lineSort.value.direction },
    })
    if (version !== lineVersion || requestUrl !== url.value) return
    items.value = data.items
    total.value = data.total
    page.value = data.page
  } catch (error) {
    if (version === lineVersion && requestUrl === url.value) notify(transferError(error, 'Não foi possível carregar os atendimentos.'), 'error')
  } finally { if (version === lineVersion) loadingLines.value = false }
}
function locateProfessional() {
  const index = sortedProfessionals.value.findIndex(row => row.id === professionalId.value)
  professionalPage.value = index < 0 ? 1 : Math.floor(index / professionalsPerPage) + 1
}
function sortProfessionals(sort: ListSort) {
  professionalSort.value = sort
  locateProfessional()
}
function chooseProfessional(item: Professional | null) {
  if (!item || professionalId.value === item.id || !canLeaveEdit()) return
  professionalId.value = item.id
  page.value = 1
  items.value = []
  total.value = 0
  void loadLines()
}
function changePage(value: number) {
  if (value === page.value || !canLeaveEdit()) return
  page.value = value
  void loadLines()
}
let deferredSize: number | null = null
function changeSize(value: number) {
  if (value === size.value) { deferredSize = null; return }
  if (editingLine.value) { deferredSize = value; return }
  page.value = 1
  size.value = value
  void loadLines()
}
function sortLines(sort: ListSort) {
  if (!canLeaveEdit()) return
  lineSort.value = sort
  page.value = 1
  void loadLines()
}
function toggle(item: Line) {
  if (selected.value.has(item.id)) selected.value.delete(item.id)
  else selected.value.set(item.id, item.revision)
}
function selectPage(checked: boolean) {
  for (const item of items.value) {
    if (checked) selected.value.set(item.id, item.revision)
    else selected.value.delete(item.id)
  }
}
function clearSelection() { selected.value.clear() }
async function refresh() {
  clearSelection()
  await loadMonth()
  await loadLines()
}
function finishRecalculation() {
  editingMonth.value = false
  void refresh()
}
function canLeaveEdit() {
  if (!editingLine.value && !busy.value) return true
  if (editingLine.value && !busy.value) notify('Salve ou cancele a edição do valor primeiro.', 'warning')
  return false
}
function openCalculation(item: Line) {
  if (canLeaveEdit()) { calculationField.value = ''; lineDialog.value = item }
}
function closeCalculation() { if (!busy.value) { calculationField.value = ''; lineDialog.value = null } }
function canEditCalculation(field: string) { return canEdit.value && (!calculationField.value || calculationField.value === field) }
function legacyInput(value: string | number | null) {
  const number = String(value ?? '').replace(/R\$|RS|%|\s/gi, '')
  return number.includes(',') ? number.replace(/\./g, '') : number.replace('.', ',')
}
function legacyRule(value: string | number | null) { return /r\$|rs$/i.test(String(value ?? '')) ? 'fixed' : 'percent' }
function legacyDisplay(field: string, value: string | number | null) {
  if (legacyInputs[field] === 'rule' && legacyRule(value) === 'fixed') {
    const input = legacyInput(value)
    if (/^-?\d+(,\d+)?$/.test(input)) {
      const cents = Number(input.replace(',', '.')) * 100
      if (Number.isFinite(cents)) return currency(cents)
    }
  } else if (typeof value === 'number' && legacyInputs[field] !== 'rule') return currency(Math.round(value * 100))
  return String(value ?? '—')
}
function auditValue(value: AuditChange['before'], unit: AuditChange['unit']) {
  if (value === null) return '—'
  if (typeof value === 'number' && unit === 'money') return currency(value)
  if (typeof value === 'number' && unit === 'percent') return percentage(value)
  return String(value)
}
async function saveCalculation(field: string, value: number, procedureIndex?: number, kind?: 'fixed' | 'percent') {
  const line = lineDialog.value
  if (!line || !canEdit.value || busy.value) return
  const selection = [{ id: line.id, revision: line.revision }]
  const body = field === 'payable' ? { action: 'EDIT', items: selection, amountCents: value }
    : { action: 'RECALCULATE', items: selection, adjustment: { field, value, procedureIndex, kind } }
  await mutate(body, result => {
    calculationField.value = ''
    if (result.line) {
      selected.value.delete(line.id)
      lineDialog.value = { ...result.line, reviewAlerts: line.reviewAlerts }
    }
  }, 'Valor salvo.')
}
function activateValue(event: MouseEvent, item: Line) {
  if (event.detail === 0 || matchMedia('(pointer: coarse)').matches) void startEdit(item)
}
function openAmount(event: MouseEvent, item: Line) {
  if (!canEdit.value || (event.target as HTMLElement).closest('button, input')) return
  event.stopPropagation()
  if (!editingLine.value) void startEdit(item)
}
async function startEdit(item: Line) {
  if (!canEdit.value || loadingLines.value || !canLeaveEdit()) return
  editingLine.value = item
  draftAmount.value = decimalInput(item.amountCents ?? undefined)
  await nextTick()
  amountInput.value?.focus()
  amountInput.value?.select()
}
function finishEdit() {
  editingLine.value = null
  if (deferredSize !== null) {
    size.value = deferredSize
    deferredSize = null
    page.value = 1
    return true
  }
  return false
}
function cancelEdit() {
  if (!busy.value && finishEdit()) void loadLines()
}
async function saveEdit() {
  const line = editingLine.value
  const amountCents = inputAmount.value
  if (!line || busy.value || amountCents === null || !canEdit.value) return
  if (amountCents === line.amountCents) { cancelEdit(); return }
  await mutate({ action: 'EDIT', items: [{ id: line.id, revision: line.revision }], amountCents }, () => {
    selected.value.delete(line.id)
    finishEdit()
  }, 'Valor salvo.')
}
async function openBatch(action: BatchAction) {
  if (!selected.value.size || busy.value) return
  batchAction.value = action
  destinationId.value = 0
  destinations.value = []
  if (action === 'DELETE') return
  destinationsLoading.value = true
  try {
    const { data } = await api.get<typeof destinations.value>(endpoint, { params: { version: month.value?.version || 'V2' } })
    destinations.value = data.filter(row => row.id !== month.value?.id)
  } catch (error) { notify(transferError(error, 'Não foi possível carregar os destinos.'), 'error') }
  finally { destinationsLoading.value = false }
}
function closeBatch() { if (!busy.value) batchAction.value = null }
async function saveBatch() {
  if (!batchAction.value || busy.value || !selected.value.size) return
  const action = batchAction.value
  const items = [...selected.value].map(([id, revision]) => ({ id, revision }))
  await mutate({ action, items, destinationId: destinationId.value }, () => {
    clearSelection()
    batchAction.value = null
  }, action === 'DELETE' ? 'Atendimentos excluídos do repasse.' : 'Atendimentos transferidos.')
}
async function mutate(body: object, onSuccess: (result: { changed: number; line?: Line }) => void, message: string) {
  const requestUrl = url.value
  busy.value = true
  try {
    const { data } = await api.post<{ changed: number; line?: Line }>(requestUrl + '/lines/actions', body)
    if (requestUrl !== url.value) return
    onSuccess(data)
    if (data.changed) notify(message, 'success')
    await loadMonth()
    await loadLines()
  } catch (error) { notify(transferError(error, 'Não foi possível salvar a alteração no repasse.'), 'error') }
  finally { busy.value = false }
}
async function openContext(event: MouseEvent, item: Line) {
  context.value = { item, x: Math.max(0, Math.min(event.clientX, innerWidth - 140)),
    y: Math.max(0, Math.min(event.clientY, innerHeight - 55)), trigger: document.activeElement as HTMLElement | null }
  await nextTick()
  contextButton.value?.focus()
}
function closeContext(restoreFocus = false) {
  const trigger = context.value?.trigger
  context.value = null
  if (restoreFocus) trigger?.focus()
}
let historyVersion = 0
async function openHistory(item: Line) {
  closeContext(true)
  const version = ++historyVersion
  historyLine.value = item
  historyItems.value = []
  historyLoading.value = true
  try {
    const { data } = await api.get<HistoryEntry[]>(url.value + '/lines/' + item.id + '/history')
    if (version === historyVersion) historyItems.value = data
  } catch (error) {
    if (version === historyVersion) {
      closeHistory()
      notify(transferError(error, 'Não foi possível consultar o histórico.'), 'error')
    }
  } finally { if (version === historyVersion) historyLoading.value = false }
}
function closeHistory() { historyVersion++; historyLine.value = null; historyLoading.value = false }
async function openReport(format: 'pdf' | 'xlsx') {
  if (!month.value || downloading.value || busy.value) return
  const legacy = month.value.version === 'V1'
  const professionalId = professional.value?.id
  if (legacy ? !professionalId : format !== 'pdf') return
  const reportPath = legacy ? `/professionals/${professionalId}/${format}` : '/pdf'
  const filename = legacy ? `repasse-v1-${month.value.referenceMonth}-${month.value.id}-${professionalId}.${format}`
    : `repasse-v2-${month.value.referenceMonth}-${month.value.id}.pdf`
  const requestUrl = url.value
  // Reserve the tab during the click, before the authenticated request.
  const preview = format === 'pdf' ? window.open('about:blank', '_blank') : null
  let objectUrl: string | undefined
  downloading.value = true
  try {
    if (preview) {
      preview.opener = null
      preview.document.title = 'Relatório de repasse'
      preview.document.body.textContent = 'Carregando PDF…'
    }
    const { data } = await api.get<Blob>(requestUrl + reportPath, {
      responseType: 'blob', timeout: 60000,
    })
    if (requestUrl !== url.value) { preview?.close(); return }
    if (preview?.closed) return
    const fileUrl = URL.createObjectURL(format === 'pdf' ? data.slice(0, data.size, 'application/pdf') : data)
    objectUrl = fileUrl
    if (preview) {
      preview.location.replace(fileUrl)
      const cleanup = window.setInterval(() => {
        if (!preview.closed) return
        window.clearInterval(cleanup)
        URL.revokeObjectURL(fileUrl)
      }, 1000)
      return
    }
    const link = document.createElement('a')
    link.href = fileUrl
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(fileUrl), 1000)
    if (format === 'pdf') notify('O navegador bloqueou a nova aba. O PDF foi baixado.', 'warning')
  } catch (error) {
    preview?.close()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    if (requestUrl === url.value) notify(transferError(error, 'Não foi possível abrir o relatório do repasse.'), 'error')
  } finally { downloading.value = false }
}
watch(url, async () => {
  lineVersion++
  editingMonth.value = false
  deletingMonth.value = false
  month.value = null
  professionalId.value = 0
  professionalPage.value = 1
  professionalSort.value = { key: 'name', direction: 'asc' }
  lineSort.value = { key: 'date', direction: 'desc' }
  page.value = 1
  items.value = []
  total.value = 0
  lineDialog.value = null
  calculationField.value = ''
  editingLine.value = null
  deferredSize = null
  coverageOpen.value = false
  batchAction.value = null
  closeContext()
  closeHistory()
  await refresh()
}, { immediate: true })
</script>

<style scoped>
.calculation-summary { display: flex; align-items: center; flex-wrap: wrap; gap: .25rem .55rem; }
.calculation-history { color: #1751a2; text-decoration: underline; }
:global(.page-shell:has(> .transfer-workspace)) { gap: .625rem; }
:global(.page-shell:has(> .transfer-workspace) .page-heading) { gap: .5rem; }
:global(.page-shell:has(> .transfer-workspace) .page-heading h1) { font-size: 1rem; line-height: 1.35; }
:global(.page-shell:has(> .transfer-workspace) .page-heading-actions) { align-items: center; gap: .375rem; }
.transfer-workspace { display: flex; flex: 1; flex-direction: column; gap: .75rem; min-height: 0; min-width: 0; }
.transfer-professionals { flex: none; min-width: 0; }
.transfer-attendances { display: flex; flex: 1; min-height: 0; min-width: 0; }
.transfer-workspace :deep(.list-results) { gap: .375rem; }
.transfer-workspace :deep(.list-table) { min-width: 0; table-layout: fixed; }
.transfer-workspace :deep(.list-table th), .transfer-workspace :deep(.list-table td) {
  height: 34px;
  padding: .125rem .5rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.transfer-workspace :deep(.list-table tbody tr) { user-select: none; }
.transfer-workspace :deep(.list-table td:has(input[type='checkbox'])),
.transfer-workspace :deep(.list-table th:has(input[type='checkbox'])) { text-align: center; }
.transfer-workspace input[type='checkbox'] { width: 1rem; height: 1rem; vertical-align: middle; cursor: pointer; }
.transfer-attendances :deep(.list-actions) { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
.transfer-workspace :deep(.table-action-toolbar) { min-height: 30px; gap: .25rem; flex-wrap: nowrap; }
.transfer-workspace :deep(.table-action-button) { width: 30px; height: 30px; }
.transfer-workspace :deep(.table-action-button svg) { width: 16px; height: 16px; }
.transfer-workspace :deep(.table-pagination) { gap: .375rem; }
.transfer-workspace :deep(.table-pagination button) { min-width: 28px; height: 28px; }
.transfer-workspace :deep(.list-table tr:has(input:checked)) { background: #eff6ff; }
.transfer-attendances :deep(.list-table tbody tr:has(.transfer-value):hover) { background: #f1f5fb; }
.transfer-attendances :deep(.list-table tbody tr[tabindex]) { cursor: pointer; touch-action: manipulation; }
.transfer-compact-button { min-height: 30px; padding: .25rem .55rem; font-size: .75rem; }
.transfer-summary { font-size: .75rem; color: #475467; white-space: nowrap; }
.transfer-attendance-label { font-size: .8125rem; font-weight: 650; flex: 1; min-width: 8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.transfer-clear { color: #3641aa; font-size: .75rem; cursor: pointer; white-space: nowrap; }
.transfer-amount, .transfer-procedure { display: flex; align-items: center; gap: .3rem; }
.transfer-amount { min-height: 26px; }
.transfer-value { padding: 0 .2rem; border-radius: .25rem; font-weight: 600; white-space: nowrap; }
button.transfer-value { cursor: text; }
button.transfer-value:hover { text-decoration: underline dotted; text-underline-offset: .2em; }
.transfer-value.is-adjusted { background: #fef3c7; color: #78350f; }
.transfer-info, .transfer-warning { display: inline-grid; place-items: center; flex: none; }
.transfer-info { width: 24px; height: 24px; border-radius: 50%; color: #1751a2; cursor: pointer; }
.transfer-info:hover { background: #dbeafe; }
.transfer-info svg { width: 16px; height: 16px; }
.transfer-warning { width: 16px; height: 16px; background: #fef3c7; color: #92400e; border-radius: 50%; font-weight: 700; font-size: .6875rem; }
.transfer-truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.transfer-edit { display: flex; min-width: 0; width: 100%; align-items: center; gap: .15rem; }
.transfer-edit .transfer-edit-input { min-width: 0; flex: 1; width: 0; height: 26px; min-height: 26px; padding: .125rem .25rem; font-size: .8125rem; }
.transfer-edit button { width: 23px; height: 24px; flex: none; border: 1px solid #d0d5dd; border-radius: .25rem; cursor: pointer; }
.transfer-edit button[type='submit'] { color: #166534; border-color: #a7d7b6; background: #f0fdf4; }
.transfer-edit button:disabled { opacity: .45; cursor: default; }
.transfer-edit button:focus-visible, .transfer-value:focus-visible, .transfer-info:focus-visible, .transfer-clear:focus-visible { outline: 2px solid #465fff; outline-offset: 1px; }
@media (max-width: 767px) {
  .transfer-workspace { gap: .5rem; }
  .transfer-professionals :deep(.list-table) { min-width: 320px; }
  .transfer-professionals :deep(.list-table th:first-child) { width: 38% !important; }
  .transfer-professionals :deep(.list-table th), .transfer-professionals :deep(.list-table td) { padding-inline: .25rem; font-size: .75rem; }
  .transfer-attendances :deep(.list-table) { min-width: 650px; }
  .transfer-attendances :deep(.list-table th:last-child), .transfer-attendances :deep(.list-table td[data-label='Repasse']) {
    position: sticky;
    right: 0;
    box-shadow: -2px 0 0 #dbe2ea;
  }
  .transfer-attendances :deep(.list-table td[data-label='Repasse']) { background: #fff; }
  .transfer-attendances :deep(.list-table tr:has(input:checked) td[data-label='Repasse']) { background: #eff6ff; }
  .transfer-compact-button { min-height: 34px; }
}
</style>
