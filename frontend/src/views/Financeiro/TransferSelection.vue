<template>
  <fieldset class="min-w-0 space-y-2">
    <legend class="font-semibold">{{ title }}</legend>
    <label class="sr-only" :for="inputId">{{ searchLabel }}</label>
    <input :id="inputId" v-model="search" type="search" class="input w-full" :placeholder="searchLabel" :disabled="disabled" />
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" class="btn-secondary" :disabled="disabled || !filtered.length" @click="selectVisible">Selecionar exibidos</button>
      <button type="button" class="btn-secondary" :disabled="disabled || !model.length" @click="model = []">Limpar</button>
      <span>{{ model.length }} selecionados</span>
    </div>
    <div class="max-h-52 overflow-auto rounded-lg border border-gray-200 p-2">
      <label v-for="option in filtered" :key="option.id" class="flex items-start gap-2 p-1.5 text-sm">
        <input v-model="model" type="checkbox" class="mt-1" :value="option.id" :disabled="disabled" /> {{ option.label }}
      </label>
      <p v-if="!filtered.length" class="p-1.5 text-sm text-gray-500">Nenhum resultado.</p>
    </div>
  </fieldset>
</template>

<script setup lang="ts" generic="T extends string | number">
import { computed, ref, useId } from 'vue'

const props = defineProps<{ title: string; searchLabel: string; options: { id: T; label: string }[]; disabled?: boolean }>()
const model = defineModel<T[]>({ required: true })
const inputId = useId()
const search = ref('')
const normalize = (text: string) => text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')
const filtered = computed(() => props.options.filter(option => normalize(option.label).includes(normalize(search.value.trim()))))
function selectVisible() {
  model.value = [...new Set([...model.value, ...filtered.value.map(option => option.id)])]
}
</script>
