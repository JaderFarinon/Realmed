<template>
  <PageShell title="Atendimento WhatsApp" subtitle="Parâmetros fornecidos pelas APIs ao sistema de WhatsApp.">
    <ScopedParameterRules module="whatsapp" :defaults="{ conversionEnabled: enabled, conversionWaitingDays: waitingDays, conversionLookbackDays: lookbackDays }">
    <form class="panel settings-form" @submit.prevent="save">
      <h2>Lembrete após avaliação</h2>
      <label class="enabled-field"><input v-model="enabled" type="checkbox" :disabled="loading || saving" /> Contatar quem avaliou e ainda não começou</label>
      <div class="settings-fields">
        <label>Enviar a partir de quantos dias após a avaliação?
          <input v-model.number="waitingDays" type="number" min="1" max="90" required class="input" :disabled="loading || saving" />
        </label>
        <label>Consultar avaliações dos últimos quantos dias?
          <input v-model.number="lookbackDays" type="number" :min="waitingDays" max="180" required class="input" :disabled="loading || saving" />
        </label>
      </div>
      <p class="help-text">A lista inclui avaliações finalizadas e exclui pacientes com sessão posterior agendada, confirmada, iniciada ou finalizada. A integração só retorna a lista quando todo o período tiver sido coletado. A Omnvye consulta o endpoint diariamente e controla o envio de cada mensagem.</p>
      <h2 class="mt-4">Faltas e retomada</h2>
      <div class="settings-fields mt-4">
        <label>Quantidade de faltas consecutivas para contato
          <input v-model.number="absenceMinimumMisses" type="number" min="1" max="30" required class="input" :disabled="loading || saving" />
        </label>
        <label>Prazo sem resposta ao contato de faltas (horas)
          <input v-model.number="absenceResponseWaitingHours" type="number" min="1" max="720" required class="input" :disabled="loading || saving" />
        </label>
      </div>
      <p class="help-text">A API usa a quantidade configurada e consulta hoje quando nenhuma data é informada. O histórico disponível é conferido pela Realmed; comparecimento ou situação pendente interrompe a sequência. O prazo acima conta desde o primeiro envio registrado e define a entrada no relatório de faltas sem resposta; não cancela sessões automaticamente.</p>
      <p class="help-text">Confirmação de agenda: enquanto o paciente não responder, permanece sem resposta, sem prazo de expiração. A confirmação recebida atualiza o agendamento no Stenci.</p>
      <div class="actions"><button class="btn" :disabled="loading || saving || !dirty">{{ saving ? 'Salvando…' : 'Salvar configuração' }}</button></div>
    </form>
    <section class="panel settings-form mt-4">
      <h2>Endereços das unidades</h2>
      <p class="help-text">Os locais vêm das agendas Stenci. Informe o endereço que será enviado nas confirmações e lembretes.</p>
      <form v-for="location in locations" :key="location.placeId" class="location-form" @submit.prevent="saveLocation(location)">
        <label :for="'address-' + location.placeId">{{ location.name }}</label>
        <input :id="'address-' + location.placeId" v-model="location.address" class="input" maxlength="500" required placeholder="Endereço completo" :disabled="savingLocation === location.placeId" />
        <button class="btn-secondary" :disabled="savingLocation === location.placeId || !location.address?.trim()">Salvar endereço</button>
      </form>
      <p v-if="!loading && !locations.length" class="help-text">Nenhum local configurado nesta unidade Stenci.</p>
    </section>
    <WhatsAppAgendaModalities @dirty="agendaDirty=$event" />
    <WhatsAppNotificationSettings @dirty="notificationDirty=$event" />
    </ScopedParameterRules>
    <ListDetailDialog :open="leaving" title="Alterações não salvas" @close="finishLeave(false)">
      <p>Deseja descartar as alterações e sair desta tela?</p>
      <template #footer><button class="btn-secondary" @click="finishLeave(false)">Continuar editando</button><button class="btn" @click="finishLeave(true)">Descartar e sair</button></template>
    </ListDetailDialog>
  </PageShell>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import PageShell from '@/components/PageShell.vue'
import ScopedParameterRules from '@/components/ScopedParameterRules.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import WhatsAppAgendaModalities from '@/components/WhatsAppAgendaModalities.vue'
import WhatsAppNotificationSettings from '@/components/WhatsAppNotificationSettings.vue'
import api from '@/plugins/axios'
import { notify } from '@/composables/useNotifications'
const enabled = ref(false), waitingDays = ref(7), lookbackDays = ref(90), revision = ref(0)
const absenceMinimumMisses=ref(3),absenceResponseWaitingHours=ref(48)
const loading = ref(true), saving = ref(false), saved = ref('')
const agendaDirty=ref(false)
const notificationDirty=ref(false)
type Location = { placeId: string; name: string; address: string | null; revision: number }
const locations = ref<Location[]>([]), savingLocation = ref(''), savedLocations = ref('')
const snapshot = computed(() => JSON.stringify([enabled.value, waitingDays.value, lookbackDays.value,absenceMinimumMisses.value,absenceResponseWaitingHours.value]))
const dirty = computed(() => agendaDirty.value || notificationDirty.value || (!!saved.value && snapshot.value !== saved.value) || (!!savedLocations.value && JSON.stringify(locations.value) !== savedLocations.value))
async function load() {
  loading.value = true
  try {
    const { data } = await api.get('/whatsapp/settings')
    enabled.value = data.conversionEnabled; waitingDays.value = data.conversionWaitingDays; lookbackDays.value = data.conversionLookbackDays; revision.value = data.revision
    absenceMinimumMisses.value=data.absenceMinimumMisses;absenceResponseWaitingHours.value=data.absenceResponseWaitingHours
    saved.value = snapshot.value
    const response = await api.get('/whatsapp/locations'); locations.value = response.data.items; savedLocations.value = JSON.stringify(locations.value)
  } catch (error: any) { notify(error.response?.data?.error || 'Não foi possível carregar a configuração.', 'error') }
  finally { loading.value = false }
}
async function save() {
  saving.value = true
  try {
    const { data } = await api.put('/whatsapp/settings', { conversionEnabled: enabled.value, conversionWaitingDays: waitingDays.value, conversionLookbackDays: lookbackDays.value,absenceMinimumMisses:absenceMinimumMisses.value,absenceResponseWaitingHours:absenceResponseWaitingHours.value, revision: revision.value })
    revision.value = data.revision; saved.value = snapshot.value
    notify('Configuração do WhatsApp atualizada.', 'success')
  } catch (error: any) { notify(error.response?.data?.error || 'Não foi possível salvar. Os dados preenchidos foram mantidos.', 'error') }
  finally { saving.value = false }
}
async function saveLocation(location: Location) {
  savingLocation.value = location.placeId
  try {
    const { data } = await api.put('/whatsapp/locations', location)
    Object.assign(location, data)
    const previous = JSON.parse(savedLocations.value) as Location[]
    const index = previous.findIndex(item => item.placeId === location.placeId)
    if (index >= 0) previous[index] = { ...location }
    savedLocations.value = JSON.stringify(previous)
    notify('Endereço atualizado.', 'success')
  } catch (error: any) { notify(error.response?.data?.error || 'Não foi possível salvar o endereço.', 'error') }
  finally { savingLocation.value = '' }
}
onMounted(load)
const leaving = ref(false)
let leaveResolution: ((value: boolean) => void) | null = null
function finishLeave(value: boolean) { leaving.value = false; leaveResolution?.(value); leaveResolution = null }
onBeforeRouteLeave(() => !dirty.value || new Promise<boolean>(resolve => { leaveResolution = resolve; leaving.value = true }))
</script>
<style scoped>
.settings-form { max-width: 900px; }
.enabled-field { display: flex; align-items: center; gap: .6rem; margin: 1rem 0; }
.settings-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.settings-fields label { display: grid; gap: .4rem; font-size: .875rem; }
.help-text { margin-top: 1rem; color: #667085; font-size: .875rem; line-height: 1.6; }
.actions { display: flex; justify-content: flex-end; margin-top: 1.25rem; }
.location-form { display: grid; gap: .5rem; margin-top: 1.2rem; }
.location-form button { justify-self: end; }
@media (max-width: 640px) { .settings-fields { grid-template-columns: 1fr; } }
</style>
