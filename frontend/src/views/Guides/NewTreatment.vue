<template>
  <PageShell
    title="Novo Tratamento"
    subtitle="Dados da recepção para iniciar o tratamento"
    >
    <form id="new-treatment-form" class="space-y-5" @submit.prevent="save()">
      <section class="panel">
        <h2 class="section-title">1. Paciente</h2>
        <label class="field patient-search"
          ><FieldLabel required>Paciente</FieldLabel
          ><SearchableSelect
            v-model="patientOption"
            :options="patients"
            label-key="full_name"
            key-key="external_id"
            :loading="searching"
            loading-text="Consultando o Stenci..."
            placeholder="Digite nome, CPF etc."
            :min-chars="2"
            remote
            @search="findPatients"
            ><template #option="{ option: patient }"
              ><b class="block">{{ patient.full_name }}</b
              ><span class="block text-xs text-gray-600"
                >CPF: {{ patient.cpf || '—' }} · Nasc.: {{ date(patient.birth_date) }} · Tel.:
                {{ patient.phone || '—' }}</span
              ><span v-if="patient.insurance" class="block text-xs text-gray-500"
                >{{ patient.insurance.name || '—' }} · {{ patient.insurance.plan || '—' }} ·
                Carteirinha: {{ patient.insurance.card_number || '—' }}</span
              ></template
            ></SearchableSelect
          ></label
        >
        <p v-if="searchError" class="mt-2 text-sm text-error-700">{{ searchError }}</p>
        <p v-if="importing" class="mt-2 text-sm font-semibold text-blue-700">
          Importando dados do Stenci...
        </p>
        <div
          v-if="selectedPatient"
          class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50 px-4 py-3"
        >
          <div>
            <span class="text-xs font-semibold uppercase text-blue-700">Paciente selecionado</span
            ><b class="block text-gray-800">{{ selectedPatient.full_name }}</b
            ><span class="text-sm text-gray-600"
              >{{ date(selectedPatient.birth_date) }} ·
              {{ selectedInsurance?.name || 'Sem convênio'
              }}<template v-if="selectedPlan"> / {{ selectedPlan.planName }}</template></span
            >
          </div>
          <button type="button" class="link" :disabled="saving || importing" @click="changePatient">Alterar paciente</button>
        </div>
        <RouterLink
          class="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline"
          to="/pacientes"
          >Paciente não encontrado? Cadastrar manualmente</RouterLink
        >
      </section>

      <section class="panel">
        <label class="legacy-continuation">
          <input v-model="legacyContinuation" type="checkbox" />
          <span>
            <b>Continuação de tratamento anterior ao uso do Realmed</b>
            <small>
              Marque somente quando o tratamento anterior não foi cadastrado no sistema. A avaliação
              anterior ficará dispensada e disponível apenas como referência histórica.
            </small>
          </span>
        </label>
        <label class="field max-w-sm"
          >{{ legacyContinuation ? 'Data da avaliação anterior' : 'Data da avaliação' }}<MaskedDateInput v-model="assessmentDate"
        /></label>
        <div class="mt-4">
          <label class="flex items-center gap-3 font-semibold">
            <input v-model="indicatedTreatment" type="checkbox" class="h-5 w-5 shrink-0" :disabled="saving" />
            Tratamento por indicação
          </label>
          <label v-if="indicatedTreatment" class="field mt-3 max-w-sm">
            <FieldLabel required>Fisioterapeuta que indicou</FieldLabel>
            <select v-model="referringPhysiotherapist" class="input" required :disabled="loadingReferrers || saving">
              <option value="" disabled>{{ loadingReferrers ? 'Carregando fisioterapeutas…' : 'Selecione o fisioterapeuta' }}</option>
              <option v-for="professional in referrers" :key="professional.id" :value="professional.id">{{ professional.full_name }}</option>
            </select>
          </label>
          <p v-if="indicatedTreatment && referrersError" role="alert" class="mt-2 text-sm text-error-700">
            {{ referrersError }}
            <button type="button" class="link" :disabled="loadingReferrers || saving" @click="loadReferrers">Tentar novamente</button>
          </p>
          <p v-else-if="indicatedTreatment && referrersLoaded && !referrers.length" class="mt-2 text-sm text-gray-600">
            Nenhum fisioterapeuta ativo disponível.
          </p>
        </div>
      </section>
      <section class="panel" aria-labelledby="new-treatment-attachments-title">
        <h2 id="new-treatment-attachments-title" class="section-title">Anexos</h2>
        <p id="new-treatment-attachments-help" class="mt-1 text-sm text-gray-600">
          PDF, JPG ou PNG. Até 20 arquivos e 10 MB no total.
        </p>
        <input
          ref="attachmentInput"
          type="file"
          class="hidden"
          aria-label="Arquivos do tratamento"
          aria-describedby="new-treatment-attachments-help"
          accept=".pdf,.jpg,.jpeg,.png"
          multiple
          :disabled="!selectedPatient || saving || importing"
          @change="selectAttachments"
        />
        <div class="mt-3 flex items-center gap-2">
          <TableActionToolbar label="Anexos do tratamento" :actions="[{
            icon: 'attach', label: 'Anexar arquivos', disabled: !selectedPatient || saving || importing,
            onClick: () => attachmentInput?.click(),
          }]" />
          <span v-if="!selectedPatient" class="text-sm text-gray-600">Selecione o paciente para anexar arquivos.</span>
        </div>
        <ul v-if="attachments.length" class="mt-2 divide-y divide-gray-200">
          <li v-for="(file, index) in attachments" :key="index" class="flex items-center justify-between gap-3 py-2 text-sm">
            <span class="min-w-0 break-all">{{ file.name }}</span>
            <TableActionToolbar label="Ações do anexo" :actions="[{
              icon: 'delete', label: 'Remover ' + file.name, disabled: saving,
              onClick: () => attachments.splice(index, 1),
            }]" />
          </li>
        </ul>
      </section>
      <p class="text-sm text-gray-600">
        <template v-if="legacyContinuation">
          A Avaliação ficará concluída em somente leitura. Como o tratamento anterior não estava no
          Realmed, nenhuma ficha será inventada; a tela mostrará a data informada e registrará que o
          documento digital anterior não está disponível.
        </template>
        <template v-else>
          A fisioterapeuta preencherá a avaliação e a agenda. A Central de Guias completará os dados e
          organizará os documentos depois.
        </template>
      </p>
      
      <button type="submit" class="btn" :disabled="saving || importing">
        {{ saving ? 'Salvando…' : 'Salvar tratamento' }}
      </button>
    </form>
    <ListDetailDialog :open="openTreatmentId !== null" title="Tem certeza?" @close="closeConfirmation">
      <p>Este paciente já tem um tratamento em aberto. Deseja criar um novo tratamento?</p>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="saving" @click="openExistingTreatment">
          Não, abrir tratamento existente
        </button>
        <button type="button" class="btn" :disabled="saving" @click="save(openTreatmentId ?? undefined)">
          {{ saving ? 'Salvando…' : 'Sim, criar novo tratamento' }}
        </button>
      </template>
    </ListDetailDialog>
  </PageShell>
</template>
<script setup lang="ts">
import { unref as unwrapNoticeValue } from 'vue'
import { useFeedback } from '@/composables/useNotifications'
import FieldLabel from '@/components/FieldLabel.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import MaskedDateInput from '@/components/MaskedDateInput.vue'
import { ref, watch, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import api from '@/plugins/axios'
import PageShell from '@/components/PageShell.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
import TableActionToolbar from '@/components/TableActionToolbar.vue'
const router = useRouter(),
  patientOption = ref<any>(null),
  selectedPatient = ref<any>(null),
  patients = ref<any[]>([]),
  selectedInsurance = ref<any>(null),
  selectedPlan = ref<any>(null),
  searching = ref(false),
  importing = ref(false),
  saving = ref(false),
  searchError = ref(''),
  error = ref(''),
  legacyContinuation = ref(false),
  assessmentDate = ref('')
const indicatedTreatment = ref(false)
const referringPhysiotherapist = ref<number | ''>('')
const referrers = ref<{ id: number; full_name: string }[]>([])
const loadingReferrers = ref(false)
const referrersLoaded = ref(false)
const referrersError = ref('')
const openTreatmentId = ref<number | null>(null)
const attachmentInput = ref<HTMLInputElement | null>(null)
const attachments = ref<File[]>([])
const maxAttachmentBytes = 10 * 1024 * 1024 - 64 * 1024
let timer: ReturnType<typeof setTimeout> | undefined,
  searchSequence = 0
const date = (value: string) =>
  value ? new Date(String(value).slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '—'
function findPatients(value: string) {
  clearTimeout(timer)
  const sequence = ++searchSequence
  patients.value = []
  searchError.value = ''
  if (value.trim().length < 2) return
  timer = setTimeout(async () => {
    searching.value = true
    try {
      const data = (
        await api.get('/integrations/stenci/patients/search', {
          params: { search: value.trim(), limit: 30, offset: 0 },
        })
      ).data
      if (sequence === searchSequence) patients.value = data.items
    } catch {
      if (sequence === searchSequence)
        searchError.value = 'Não foi possível consultar o Stenci no momento.'
    } finally {
      if (sequence === searchSequence) searching.value = false
    }
  }, 300)
}
watch(patientOption, async (patient) => {
  if (!patient) return
  importing.value = true
  searchError.value = ''
  try {
    selectedPatient.value = (
      await api.post(
        '/integrations/stenci/patients/' + encodeURIComponent(patient.external_id) + '/sync',
        { patient: patient.raw },
      )
    ).data.patient
    const linked = patient.insurance
    selectedInsurance.value = linked
      ? {
          externalId: linked.external_id,
          name: linked.name,
          planExternalId: linked.plan_id,
          planName: linked.plan,
          cardNumber: linked.card_number,
          cardExpiration: linked.card_expiration || null,
        }
      : null
    selectedPlan.value = linked?.plan ? { planName: linked.plan } : null
    patients.value = []
  } catch {
    patientOption.value = null
    searchError.value = 'Não foi possível importar o paciente do Stenci.'
  } finally {
    importing.value = false
  }
})
function changePatient() {
  selectedPatient.value = null
  patientOption.value = null
  selectedInsurance.value = null
  selectedPlan.value = null
  indicatedTreatment.value = false
  attachments.value = []
}
function selectAttachments(event: Event) {
  const input = event.target as HTMLInputElement
  const added = Array.from(input.files || [])
  input.value = ''
  if (!selectedPatient.value || saving.value || !added.length) return

  const files = [...attachments.value, ...added]
  if (added.some(file => !file.size || !/\.(pdf|jpe?g|png)$/i.test(file.name))) {
    error.value = 'Selecione arquivos PDF, JPG ou PNG válidos.'
    return
  }
  if (files.length > 20 || files.reduce((sum, file) => sum + file.size, 0) > maxAttachmentBytes) {
    error.value = 'Selecione até 20 anexos, com até 10 MB no total.'
    return
  }
  error.value = ''
  attachments.value = files
}
async function loadReferrers() {
  if (loadingReferrers.value || referrersLoaded.value) return
  loadingReferrers.value = true
  referrersError.value = ''
  try {
    const { data } = await api.get<{ professionals: typeof referrers.value }>('/guide-processes/reception-options')
    referrers.value = data.professionals
    referrersLoaded.value = true
  } catch {
    referrersError.value = 'Não foi possível carregar os fisioterapeutas.'
  } finally {
    loadingReferrers.value = false
  }
}
watch(indicatedTreatment, checked => {
  if (checked) void loadReferrers()
  else referringPhysiotherapist.value = ''
})
function closeConfirmation() {
  if (!saving.value) openTreatmentId.value = null
}
async function openExistingTreatment() {
  if (saving.value || openTreatmentId.value === null) return
  const treatmentId = openTreatmentId.value
  openTreatmentId.value = null
  await router.push('/central-de-guias/tratamentos/' + treatmentId)
}
async function save(confirmedOpenTreatmentId?: number) {
  if (saving.value || importing.value || (openTreatmentId.value !== null && openTreatmentId.value !== confirmedOpenTreatmentId)) return
  if (!selectedPatient.value) {
    error.value = 'Selecione um paciente.'
    return
  }
  if (indicatedTreatment.value && !referringPhysiotherapist.value) {
    error.value = 'Selecione o fisioterapeuta que indicou o tratamento.'
    return
  }
  saving.value = true
  error.value = ''
  let created = false
  try {
    const details = {
      patient_id: selectedPatient.value.id,
      ...(confirmedOpenTreatmentId !== undefined ? { confirmed_open_treatment_id: confirmedOpenTreatmentId } : {}),
      assessment_date: assessmentDate.value || null,
      legacy_continuation: legacyContinuation.value,
      ...(indicatedTreatment.value ? { referring_physiotherapist_id: referringPhysiotherapist.value } : {}),
      stenci: {
        insurance: selectedInsurance.value?.externalId && selectedInsurance.value?.name ? selectedInsurance.value : null,
      },
    }
    let submission: typeof details | FormData = details
    if (attachments.value.length) {
      const form = new FormData()
      form.append('treatment', JSON.stringify(details))
      for (const file of attachments.value) form.append('attachments', file, file.name)
      submission = form
    }
    const { data: treatment } = await api.post('/guide-processes', submission,
      attachments.value.length ? { timeout: 90000 } : undefined)
    created = true
    openTreatmentId.value = null
    await router.push({
      path: '/central-de-guias/tratamentos/' + treatment.id,
      query: { saved: '1' },
    })
  } catch (e: any) {
    const failure = e.response?.data
    if (e.response?.status === 409 && failure?.code === 'OPEN_TREATMENT_EXISTS' &&
        Number.isSafeInteger(failure.existing_treatment_id) && failure.existing_treatment_id > 0) {
      openTreatmentId.value = failure.existing_treatment_id
      return
    }
    openTreatmentId.value = null
    error.value = failure?.error || 'Não foi possível salvar o tratamento.'
  } finally {
    if (!created) saving.value = false
  }
}
onBeforeUnmount(() => {
  clearTimeout(timer)
  searchSequence++
})

useFeedback(() => unwrapNoticeValue(error), () => 'error')
</script>
<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.legacy-continuation {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  margin-bottom: 1rem;
  padding: 0.9rem;
  border: 1px solid #bfdbfe;
  border-radius: 0.75rem;
  background: #eff6ff;
}
.legacy-continuation input {
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.1rem;
  flex: none;
}
.legacy-continuation span,
.legacy-continuation small {
  display: block;
}
.legacy-continuation small {
  margin-top: 0.25rem;
  color: #475467;
}
</style>
