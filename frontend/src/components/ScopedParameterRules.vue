<template>
  <DataList v-model:selected="selected" :items="rows" :columns="columns" :actions="actions"
    :loading="loading" selection-key="name" empty-text="Nenhuma regra cadastrada." @row-dblclick="open">
    <template #cell-status="{ item }">{{ status(item) }}</template>
  </DataList>
  <div v-show="showDefault" class="space-y-4">
    <h2 class="text-base font-semibold">Configuração padrão</h2>
    <slot />
  </div>

  <ListDetailDialog :open="!!draft" :title="draft?.id ? 'Editar regra' : 'Nova regra'" wide @close="close">
    <form v-if="draft" id="parameter-rule-editor" class="space-y-4" @submit.prevent="save">
      <label class="block">Nome da regra
        <input v-model.trim="draft.name" class="input mt-1 w-full" maxlength="100" required :disabled="saving" />
      </label>
      <div class="grid gap-3 sm:grid-cols-3">
        <label>Unidade
          <select v-model="draft.placeId" class="input mt-1 w-full" :disabled="saving">
            <option :value="null">Todas as unidades</option>
            <option v-for="place in places" :key="place.id" :value="place.id">{{ place.name }}</option>
          </select>
        </label>
        <label>Data de início
          <input v-model="draft.startsOn" class="input mt-1 w-full" type="date" required :disabled="saving" />
        </label>
        <label>Data de fim
          <input v-model="draft.endsOn" class="input mt-1 w-full" type="date" :min="draft.startsOn" :disabled="saving" />
        </label>
      </div>
      <p class="text-sm text-gray-600">A data de fim é inclusiva. Deixe em branco para uma regra sem data final.</p>
      <TransferSelection v-model="draft.professionalIds" title="Fisioterapeutas" search-label="Pesquisar fisioterapeuta"
        :options="professionalChoices" :disabled="saving" />
      <p class="text-sm text-gray-600">Com a seleção vazia, a regra vale para todos os profissionais do escopo.</p>

      <fieldset :disabled="saving" class="space-y-3 rounded-lg border border-gray-200 p-3">
        <legend class="px-1 font-semibold">{{ editorLabel }}</legend>
        <template v-if="module === 'whatsapp'">
          <label class="flex items-center gap-2"><input v-model="draft.parameters.conversionEnabled" type="checkbox" /> Contatar quem avaliou e ainda não começou</label>
          <div class="grid gap-3 sm:grid-cols-2">
            <label>Dias de espera após a avaliação
              <input v-model.number="draft.parameters.conversionWaitingDays" class="input mt-1 w-full" type="number" min="1" max="90" required />
            </label>
            <label>Janela de consulta em dias
              <input v-model.number="draft.parameters.conversionLookbackDays" class="input mt-1 w-full" type="number" :min="Number(draft.parameters.conversionWaitingDays)" max="180" required />
            </label>
          </div>
        </template>
        <template v-else-if="module === 'evaluation'">
          <label class="flex items-center gap-2"><input v-model="draft.parameters.enabled" type="checkbox" /> Disponibilizar horários no agendamento público</label>
          <label class="block">Período disponível em dias
            <input v-model.number="draft.parameters.horizonDays" class="input mt-1 block w-28" type="number" min="1" max="90" required />
          </label>
          <p class="text-sm text-gray-600">A regra se aplica às agendas de avaliação habilitadas na configuração padrão e respeita o limite geral do agendamento.</p>
        </template>
        <template v-else-if="module === 'physio'">
          <label class="block">Janela permitida para evolução
            <select v-model="draft.parameters.evolution_access_policy" class="input mt-1 block w-full">
              <option value="CURRENT_SESSION">Apenas do horário atual</option>
              <option value="CURRENT_AND_ADJACENT">Horário atual e os colados nele</option>
              <option value="DAY">Do dia</option>
              <option value="UNRESTRICTED">Sem restrição de horário</option>
            </select>
          </label>
        </template>
        <template v-else-if="module === 'treatments'">
          <label class="flex items-center gap-2"><input v-model="draft.parameters.validate_authorization_date_order" type="checkbox" /> Validar a ordem das datas de liberação</label>
          <p class="text-sm text-gray-600">A unidade vem do vínculo de agenda confirmado no tratamento.</p>
        </template>
        <template v-else>
          <div class="grid gap-3 sm:grid-cols-2">
            <label>Percentual do imposto
              <input v-model.number="taxPercent" class="input mt-1 w-full" type="number" min="0" max="100" step="0.01" required />
            </label>
            <label>Base de cálculo
              <select v-model="draft.parameters.taxBase" class="input mt-1 w-full">
                <option value="GROSS">Valor bruto do procedimento</option>
                <option value="PROFESSIONAL_NET">Valor do repasse do fisioterapeuta</option>
              </select>
            </label>
          </div>
          <p class="text-sm text-gray-600">O imposto calculado sobre a base escolhida é descontado do repasse. A vigência segue a data do atendimento.</p>
          <p class="text-sm text-gray-600">A V1 usa regras por profissional e vigência quando o demonstrativo não informa unidade.</p>
        </template>
      </fieldset>
    </form>
    <template #footer>
      <button type="button" class="btn-secondary" :disabled="saving" @click="close">Cancelar</button>
      <button type="submit" form="parameter-rule-editor" class="btn-primary" :disabled="saving">{{ saving ? 'Salvando…' : 'Salvar regra' }}</button>
    </template>
  </ListDetailDialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import DataList, { type ListColumn } from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import TransferSelection from '@/views/Financeiro/TransferSelection.vue'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'

type Module = 'whatsapp' | 'evaluation' | 'physio' | 'treatments' | 'transfers'
type Parameters = Record<string, boolean | number | string>
type Rule = { id: number; name: string; placeId: string | null; startsOn: string; endsOn: string | null;
  professionalIds: number[]; parameters: Parameters; revision: number }
type Named<T> = { id: T; name: string }
type RuleIndex = { items: Rule[]; professionals: Named<number>[]; places: Named<string>[]; today: string }
const props = defineProps<{ module: Module; defaults?: Parameters }>()
const endpoint = '/parameter-rules/' + props.module
const definitions = {
  whatsapp: { label: 'Lembrete após avaliação', values: { conversionEnabled: false, conversionWaitingDays: 7, conversionLookbackDays: 90 } },
  evaluation: { label: 'Disponibilidade de avaliações', values: { enabled: true, horizonDays: 30 } },
  physio: { label: 'Janela de evolução', values: { evolution_access_policy: 'CURRENT_SESSION' } },
  treatments: { label: 'Liberação de guias', values: { validate_authorization_date_order: true } },
  transfers: { label: 'Imposto do repasse', values: { taxBps: 0, taxBase: 'PROFESSIONAL_NET' } },
}
const editorLabel = definitions[props.module].label
const defaultRow: Rule = { id: 0, name: 'Configuração padrão', placeId: null, startsOn: '', endsOn: null,
  professionalIds: [], parameters: {}, revision: 0 }
const items = ref<Rule[]>([]), places = ref<Named<string>[]>([]), professionals = ref<Named<number>[]>([])
const selected = ref<Rule | null>(null), draft = ref<Rule | null>(null)
const today = ref(''), loading = ref(true), saving = ref(false), showDefault = ref(false)
const taxPercent = ref<number | ''>('')
const rows = computed(() => [defaultRow, ...items.value])
const professionalChoices = computed(() => [
  ...professionals.value.map(person => ({ id: person.id, label: person.name })),
  ...(draft.value?.professionalIds || []).filter(id => !professionals.value.some(person => person.id === id))
    .map(id => ({ id, label: 'Profissional #' + id + ' (inativo)' })),
])
const named = <T,>(list: Named<T>[], id: T) => list.find(entry => entry.id === id)?.name || '#' + id
const displayDate = (value?: string) => value ? value.split('-').reverse().join('/') : '—'
const columns: ListColumn[] = [
  { key: 'name', label: 'Regra' },
  { key: 'placeId', label: 'Unidade', format: value => value ? named(places.value, value) : 'Todas' },
  { key: 'professionalIds', label: 'Fisioterapeutas', format: (value: number[]) => value.length ? value.map(id => named(professionals.value, id)).join(', ') : 'Todos' },
  { key: 'startsOn', label: 'Início', format: displayDate },
  { key: 'endsOn', label: 'Fim', format: displayDate },
  { key: 'status', label: 'Situação' },
]
const actions = computed(() => [
  { icon: 'add', label: 'Novo', disabled: loading.value || !today.value, onClick: create },
  { icon: 'edit', label: 'Abrir configuração', disabled: !selected.value, onClick: () => open(selected.value) },
  { icon: 'refresh', label: 'Atualizar regras', onClick: load },
])
function status(row: Rule) {
  if (!row.id) return 'Padrão'
  if (row.startsOn > today.value) return 'Programada'
  if (row.endsOn && row.endsOn < today.value) return 'Encerrada'
  return 'Vigente'
}
const errorMessage = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error

async function load() {
  loading.value = true
  try {
    const { data } = await api.get<RuleIndex>(endpoint)
    items.value = data.items
    places.value = data.places
    professionals.value = data.professionals
    today.value = data.today
  } catch (error) {
    notify(errorMessage(error) || 'Não foi possível carregar as regras.', 'error')
  } finally { loading.value = false }
}

function create() {
  const parameters = { ...definitions[props.module].values, ...props.defaults }
  taxPercent.value = ''
  draft.value = { id: 0, name: '', placeId: null, startsOn: today.value, endsOn: null, professionalIds: [], parameters, revision: 0 }
}

function open(rule: Rule | null) {
  if (!rule) return
  if (rule.id === 0) {
    showDefault.value = !showDefault.value
    return
  }
  taxPercent.value = Number(rule.parameters.taxBps || 0) / 100
  draft.value = { ...rule, professionalIds: [...rule.professionalIds], parameters: { ...rule.parameters } }
}
function close() { if (!saving.value) draft.value = null }

async function save() {
  if (!draft.value || saving.value) return
  const { id, ...input } = draft.value
  if (props.module === 'transfers') input.parameters.taxBps = Math.round(Number(taxPercent.value) * 100)
  const body = { ...input, endsOn: input.endsOn || null }
  saving.value = true
  try {
    if (id) await api.put(`${endpoint}/${id}`, body)
    else await api.post(endpoint, body)
    draft.value = null
    notify('Regra salva.', 'success')
    await load()
  } catch (error) {
    notify(errorMessage(error) || 'Não foi possível salvar a regra.', 'error')
  } finally { saving.value = false }
}
onMounted(load)
</script>
