<template>
  <PageShell title="Gestão de eventos" list>
    <section class="panel">
      <label class="grid max-w-md gap-1 text-sm font-medium">
        Evento
        <select v-model="eventSlug" class="input w-full min-w-0" :disabled="loading || !events.length">
          <option value="">Selecione um evento</option>
          <option v-for="event in events" :key="event.slug" :value="event.slug">
            {{ event.name }} · {{ event.event_date.split('-').reverse().join('/') }}
          </option>
        </select>
      </label>
      <p v-if="loading" class="mt-2 text-sm text-gray-600" role="status">Carregando eventos…</p>
      <div v-else-if="error" class="mt-2 space-y-2">
        <p class="text-sm text-error-700" role="alert">{{ error }}</p>
        <button type="button" class="btn-secondary" @click="loadEvents">Tentar novamente</button>
      </div>
      <p v-else-if="!events.length" class="mt-2 text-sm text-gray-600">Nenhum evento cadastrado.</p>
    </section>
    <EventConfirmations v-if="eventSlug" :key="eventSlug" :event-slug="eventSlug" />
  </PageShell>
</template>

<script setup lang="ts">
import { isAxiosError } from 'axios'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import api from '@/plugins/axios'
import EventConfirmations from './EventConfirmations.vue'

type EventOption = { slug: string; name: string; event_date: string }

const events = ref<EventOption[]>([])
const eventSlug = ref('')
const loading = ref(true)
const error = ref('')
const controller = new AbortController()

async function loadEvents() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get<{ items: EventOption[] }>('/events', { signal: controller.signal })
    events.value = data.items
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = (isAxiosError(cause) && cause.response?.data?.error) || 'Não foi possível carregar os eventos.'
    }
  } finally {
    loading.value = false
  }
}

onMounted(loadEvents)
onBeforeUnmount(() => controller.abort())
</script>
