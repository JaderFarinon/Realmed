<template>
  <article class="panel audit-bars">
    <h2 class="section-title"><button type="button" class="audit-bars-heading" @click="emit('select-all')">{{ title }}</button></h2>
    <p v-if="!rows.length" class="text-sm text-gray-500">{{ empty }}</p>
    <ol v-else class="mt-3 space-y-2">
      <li v-for="row in rows" :key="row.key || row.label">
        <button type="button" class="audit-bar-row grid w-full grid-cols-[minmax(110px,180px)_1fr_42px] items-center gap-3 text-left text-sm" :aria-label="`${row.label}: ${row.value} pendência(s)`" @click="emit('select', row)">
          <span class="truncate" :title="row.label">{{ row.label }}</span>
          <span class="h-4 overflow-hidden rounded bg-slate-100"><i class="block h-full rounded bg-cyan-500" :style="{ width: `${Math.max(3, row.value * 100 / maximum)}%` }" /></span>
          <b class="text-right tabular-nums">{{ row.value }}</b>
        </button>
      </li>
    </ol>
  </article>
</template>
<script setup lang="ts">
import { computed } from 'vue'
export type AuditBarRow = { key?: string; label: string; value: number }
const props = withDefaults(defineProps<{ title: string; rows: AuditBarRow[]; empty?: string }>(), { empty: 'Nenhum alerta neste recorte.' })
const emit = defineEmits<{ select: [row: AuditBarRow]; 'select-all': [] }>()
const maximum = computed(() => Math.max(1, ...props.rows.map(row => row.value)))
</script>
<style scoped>
.audit-bars-heading{border-radius:6px;text-align:left}.audit-bars-heading:hover,.audit-bars-heading:focus-visible{color:#0f7890;text-decoration:underline}.audit-bar-row{border-radius:8px;padding:4px}.audit-bar-row:hover,.audit-bar-row:focus-visible{background:#ecfeff;outline:2px solid transparent}.audit-bar-row:focus-visible{outline-color:#0891b2;outline-offset:2px}
</style>
