<template>
  <PageShell title="Configuração de repasses" subtitle="Geração de repasses e períodos por convênio">
    <ScopedParameterRules module="transfers">
    <section class="panel max-w-3xl">
      <form class="flex flex-wrap items-center justify-between gap-3" @submit.prevent="saveSettings">
        <div class="space-y-3">
          <label class="block text-sm font-medium">Gatilho do repasse V2
            <select v-model="draftOrigin" class="input mt-1 block w-full max-w-xs" :disabled="!settings || savingSettings"
              aria-describedby="transfer-origin-description">
              <option v-for="(name, value) in transferOriginLabels" :key="value" :value="value">{{ name }}</option>
            </select>
          </label>
          <p id="transfer-origin-description" class="text-sm"
            :class="draftOrigin === 'ATTENDANCE' ? 'text-gray-600' : 'text-amber-900'">
            {{ draftOrigin === 'ATTENDANCE'
              ? 'O período da V2 é aplicado pela data do atendimento.'
              : transferOriginLabels[draftOrigin] + ' ficará disponível para gerar a V2 quando as datas estiverem integradas aos atendimentos.' }}
          </p>
          <label class="flex items-center gap-2 text-sm font-medium">
            <input v-model="allowMultiplePerMonth" type="checkbox" :disabled="!settings || savingSettings"
              aria-describedby="transfer-month-policy-scope" />
            Permitir gerar mais de um repasse no mesmo mês
          </label>
          <p id="transfer-month-policy-scope" class="text-sm text-gray-600">Aplica-se à V1 e à V2.</p>
          <label class="block text-sm font-medium">Tolerância para valor fora do padrão (%)
            <input v-model.number="priceDeviationPercent" type="number" min="0" max="100" step="1" required
              class="input mt-1 block w-28" :disabled="!settings || savingSettings" aria-describedby="transfer-price-tolerance" />
          </label>
          <p id="transfer-price-tolerance" class="text-sm text-gray-600">Sinaliza valores acima ou abaixo da referência para o mesmo código e convênio.</p>
        </div>
        <button type="submit" class="btn-primary" :disabled="!settingsChanged || savingSettings">
          {{ savingSettings ? 'Salvando…' : 'Salvar configuração' }}
        </button>
      </form>
    </section>
    <section class="panel max-w-3xl space-y-4">
      <div class="flex flex-wrap gap-2" aria-label="Versão do repasse">
        <button v-for="option in versions" :key="option" type="button" :disabled="saving"
          :class="option === version ? 'btn-primary' : 'btn-secondary'" :aria-pressed="option === version"
          @click="version = option">Repasse {{ option }}</button>
      </div>
      <p v-if="version === 'V1'" class="text-sm text-gray-600">A V1 usa o período de conta do demonstrativo do Stenci. Os padrões correspondem ao calendário do n8n.</p>
      <form v-if="!loading && insurers.length" class="space-y-4" @submit.prevent="save">
        <label class="block max-w-md"><span id="transfer-period-insurer">Convênio</span>
          <select v-model.number="selectedId" class="input mt-1 w-full" aria-labelledby="transfer-period-insurer" :disabled="saving" @change="selectInsurer">
            <option :value="0">Selecione um convênio</option>
            <option v-for="insurer in insurers" :key="insurer.id" :value="insurer.id">{{ insurer.name }}</option>
          </select>
        </label>
        <div v-if="selectedId" class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <fieldset v-for="side in sides" :key="side.name" class="space-y-2 rounded-lg border border-gray-200 p-3">
              <legend class="px-1 font-medium">{{ side.name }}</legend>
              <label class="block text-sm"><span :id="'transfer-period-' + side.offset">{{ side.monthLabel }}</span>
                <select v-model.number="draft[side.offset]" class="input mt-1 w-full" :aria-labelledby="'transfer-period-' + side.offset" :disabled="saving">
                  <option v-for="offset in monthOffsets" :key="offset.value" :value="offset.value">{{ offset.label }}</option>
                </select>
              </label>
              <label class="block text-sm"><span :id="'transfer-period-' + side.day">{{ side.dayLabel }}</span>
                <select v-model="draft[side.day]" class="input mt-1 w-full" :aria-labelledby="'transfer-period-' + side.day" :disabled="saving">
                  <option v-for="day in 31" :key="day" :value="day">{{ day }}</option>
                  <option :value="null">Último dia</option>
                </select>
              </label>
            </fieldset>
          </div>
          <p class="text-sm text-gray-600">As datas são inclusivas. Dias acima do tamanho do mês correspondem ao último dia daquele mês.</p>
          <div class="flex flex-wrap items-end gap-3">
            <label class="text-sm">Prévia para o mês
              <input v-model="previewMonth" class="input mt-1 block" type="month" />
            </label>
            <p role="status" class="py-2 text-sm font-medium">{{ preview }}</p>
          </div>
          <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? 'Salvando…' : 'Salvar período do convênio' }}</button>
        </div>
      </form>
      <p v-else-if="loading" role="status" class="text-sm">Carregando convênios…</p>
      <p v-else class="text-sm text-gray-600">Nenhum convênio vinculado ao Stenci disponível.</p>
    </section>
    </ScopedParameterRules>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PageShell from '@/components/PageShell.vue'
import ScopedParameterRules from '@/components/ScopedParameterRules.vue'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { monthOffsets, transferError, transferOriginLabels, transferRange, type TransferInsurer, type TransferOrigin, type TransferPeriod, type TransferVersion } from '@/utils/financialTransferPeriods'

const endpoint = '/financial-transfer-settings'
const versions: TransferVersion[] = ['V1', 'V2']
const route = useRoute()
const version = ref<TransferVersion>(route.query.version === 'V2' ? 'V2' : 'V1')
type Settings = { origin: TransferOrigin; allowMultiplePerMonth: boolean; priceDeviationPercent: number }
const settings = ref<Settings | null>(null), allowMultiplePerMonth = ref(false), savingSettings = ref(false)
const draftOrigin = ref<TransferOrigin>('ATTENDANCE')
const priceDeviationPercent = ref<number | ''>('')
const settingsChanged = computed(() => settings.value !== null && typeof priceDeviationPercent.value === 'number' &&
  Number.isInteger(priceDeviationPercent.value) && priceDeviationPercent.value >= 0 && priceDeviationPercent.value <= 100 &&
  (draftOrigin.value !== settings.value.origin || allowMultiplePerMonth.value !== settings.value.allowMultiplePerMonth ||
    priceDeviationPercent.value !== settings.value.priceDeviationPercent))
const sides = [
  { name: 'Início', monthLabel: 'Mês inicial', dayLabel: 'Dia inicial', offset: 'startOffset', day: 'startDay' },
  { name: 'Fim', monthLabel: 'Mês final', dayLabel: 'Dia final', offset: 'endOffset', day: 'endDay' },
] as const
const loading = ref(true), saving = ref(false), insurers = ref<TransferInsurer[]>([])
const selectedId = ref(0), draft = ref<TransferPeriod>({ startOffset: 0, startDay: 1, endOffset: 0, endDay: null, revision: 0 })
const previewMonth = ref(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7))
const preview = computed(() => transferRange(previewMonth.value, draft.value))

function selectInsurer() {
  const insurer = insurers.value.find(row => row.id === selectedId.value)
  if (insurer) draft.value = { ...insurer.period }
}
function applySettings(data: Settings) {
  settings.value = data
  draftOrigin.value = data.origin
  allowMultiplePerMonth.value = data.allowMultiplePerMonth
  priceDeviationPercent.value = data.priceDeviationPercent
}
onMounted(async () => {
  try { applySettings((await api.get<Settings>(endpoint)).data) }
  catch (error) { notify(transferError(error, 'Não foi possível carregar a configuração de geração.'), 'error') }
})
async function saveSettings() {
  if (!settings.value || savingSettings.value || !settingsChanged.value) return
  savingSettings.value = true
  try {
    const { data } = await api.put<Settings>(endpoint, { origin: draftOrigin.value,
      allowMultiplePerMonth: allowMultiplePerMonth.value, priceDeviationPercent: priceDeviationPercent.value })
    applySettings(data)
    notify('Configuração de geração salva.', 'success')
  } catch (error) {
    notify(transferError(error, 'Não foi possível salvar a configuração de geração.'), 'error')
  } finally { savingSettings.value = false }
}
let loadId = 0
watch(version, async current => {
  const request = ++loadId
  loading.value = true
  selectedId.value = 0
  insurers.value = []
  try {
    const { data } = await api.get<TransferInsurer[]>(endpoint + '/periods', { params: { version: current } })
    if (request !== loadId) return
    insurers.value = data
  } catch (error) {
    if (request === loadId) notify(transferError(error, 'Não foi possível carregar a configuração de repasses.'), 'error')
  } finally { if (request === loadId) loading.value = false }
}, { immediate: true })
async function save() {
  const insurer = insurers.value.find(row => row.id === selectedId.value)
  if (!insurer || saving.value) return
  saving.value = true
  try {
    const { data } = await api.put<TransferPeriod>(endpoint + '/periods/' + insurer.id, draft.value, { params: { version: version.value } })
    insurer.period = data
    draft.value = { ...data }
    notify('Período do convênio salvo.', 'success')
  } catch (error) {
    notify(transferError(error, 'Não foi possível salvar o período do convênio.'), 'error')
  } finally { saving.value = false }
}
</script>
