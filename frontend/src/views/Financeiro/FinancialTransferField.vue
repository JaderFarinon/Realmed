<template>
  <form v-if="active" class="calculation-editor" @submit.prevent="submit" @keydown.esc.stop.prevent="emit('cancel')">
    <select v-if="rule" v-model="kind" class="input" aria-label="Tipo de regra" :disabled="busy" @change="draft = ''">
      <option value="percent">Percentual</option>
      <option value="fixed">Valor fixo</option>
    </select>
    <input ref="input" v-model="draft" class="input" :aria-label="label" inputmode="decimal" maxlength="16" :disabled="busy" />
    <button type="submit" :disabled="busy || parsed === null" :aria-label="'Salvar ' + label" title="Salvar">✓</button>
    <button type="button" :disabled="busy" :aria-label="'Cancelar edição de ' + label" title="Cancelar" @click="emit('cancel')">×</button>
  </form>
  <button v-else-if="editable" ref="trigger" type="button" class="calculation-value" :title="'Editar ' + label"
    :aria-label="'Editar ' + label + ': ' + display" :disabled="busy" @click="emit('begin')">{{ display }}</button>
  <span v-else class="font-medium">{{ display }}</span>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { hundredths } from '@/utils/transferAmounts'

type RuleKind = 'percent' | 'fixed'
const props = defineProps<{ label: string; display: string; initial: string; active: boolean; editable: boolean;
  busy: boolean; percent?: boolean; rule?: RuleKind; allowNegative?: boolean }>()
const emit = defineEmits<{ begin: []; cancel: []; save: [value: number, kind?: RuleKind] }>()
const input = ref<HTMLInputElement>(), trigger = ref<HTMLButtonElement>(), draft = ref(''), kind = ref<RuleKind>('percent')
const parsed = computed(() => {
  const text = draft.value.trim(), negative = text.startsWith('-')
  if (negative && (!props.allowNegative || props.percent || (props.rule && kind.value === 'percent'))) return null
  const absolute = hundredths(negative ? text.slice(1) : text)
  const max = props.percent || (props.rule && kind.value === 'percent') ? 10000 : 1_000_000_000_000
  return absolute === null || absolute > max ? null : negative ? -absolute : absolute
})
watch(() => props.active, async (active, wasActive) => {
  if (!active) {
    if (wasActive) { await nextTick(); trigger.value?.focus() }
    return
  }
  draft.value = props.initial
  kind.value = props.rule || 'percent'
  await nextTick()
  input.value?.focus()
  input.value?.select()
}, { immediate: true })
function submit() { if (parsed.value !== null && !props.busy) emit('save', parsed.value, props.rule ? kind.value : undefined) }
</script>

<style scoped>
.calculation-value { color: #1751a2; font-weight: 650; text-decoration: underline dotted; text-underline-offset: .2em; cursor: pointer; }
.calculation-value:hover { color: #143d7a; }
.calculation-value:focus-visible, .calculation-editor button:focus-visible { outline: 2px solid #465fff; outline-offset: 2px; }
.calculation-editor { display: inline-flex; align-items: center; flex-wrap: wrap; gap: .25rem; }
.calculation-editor .input { height: 32px; padding: .2rem .375rem; font-size: .8125rem; }
.calculation-editor input { width: 7rem; }
.calculation-editor button { width: 30px; height: 30px; border: 1px solid #d0d5dd; border-radius: .25rem; cursor: pointer; }
.calculation-editor button[type=submit] { color: #166534; border-color: #a7d7b6; background: #f0fdf4; }
.calculation-editor button:disabled { opacity: .45; cursor: default; }
</style>
