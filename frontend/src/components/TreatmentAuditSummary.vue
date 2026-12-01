<template>
  <section class="space-y-4" aria-label="Indicadores de auditoria">
    <div class="grid gap-4 sm:grid-cols-3">
      <button type="button" class="panel audit-metric" @click="selectAll('Alertas no período')"><p class="text-sm text-gray-500">Alertas no período</p><strong class="typography-metric">{{ summary.total || 0 }}</strong><span>Ver pendências →</span></button>
      <button type="button" class="panel audit-metric" @click="emit('select', { dimension: 'severity', value: 'critical', label: 'Críticos no período' })"><p class="text-sm text-gray-500">Críticos no período</p><strong class="typography-metric text-red-700">{{ summary.critical || 0 }}</strong><span>Ver pendências →</span></button>
      <button type="button" class="panel audit-metric" @click="selectAll('Pendências no período coletado')"><p class="text-sm text-gray-500">Cobertura atualizada</p><strong class="typography-metric">{{ coverage.currentDays || 0 }}</strong><span class="text-xs text-gray-500"> de {{ coverage.collectedDays || 0 }} dias coletados</span><small>Ver pendências →</small></button>
    </div>
    <div class="grid gap-4 xl:grid-cols-2">
      <AuditBars title="Erros por semana" :rows="summary.byWeek || []" @select="selectRow('week', 'Erros por semana', $event)" @select-all="selectAll('Erros por semana')" />
      <AuditBars title="Erros por tipo" :rows="summary.byType || []" @select="selectRow('type', 'Erros por tipo', $event)" @select-all="selectAll('Erros por tipo')" />
      <AuditBars title="Erros por etapa" :rows="summary.byStage || []" @select="selectRow('stage', 'Erros por etapa', $event)" @select-all="selectAll('Erros por etapa')" />
      <AuditBars title="Por usuário responsável" :rows="summary.byResponsibleUser || []" empty="Sem autoria identificada nos eventos coletados." @select="selectRow('responsibleUser', 'Por usuário responsável', $event)" @select-all="selectAll('Por usuário responsável')" />
      <AuditBars title="Por agenda de referência" :rows="summary.byAgenda || []" empty="Sem agenda de referência nos dados coletados." @select="selectRow('agenda', 'Por agenda de referência', $event)" @select-all="selectAll('Por agenda de referência')" />
    </div>
    <div v-if="limitations.length" class="panel border-amber-200 bg-amber-50">
      <h2 class="section-title">Limites de interpretação</h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-950"><li v-for="item in limitations" :key="item">{{ item }}</li></ul>
    </div>
  </section>
</template>
<script setup lang="ts">
import AuditBars, { type AuditBarRow } from './AuditBars.vue'
export type AuditSelection = { dimension: 'all' | 'severity' | 'week' | 'type' | 'stage' | 'responsibleUser' | 'agenda'; value?: string; label: string }
defineProps<{ summary: any; coverage: any; limitations: string[] }>()
const emit = defineEmits<{ select: [selection: AuditSelection] }>()
function selectAll(label: string) { emit('select', { dimension: 'all', label }) }
function selectRow(dimension: AuditSelection['dimension'], title: string, row: AuditBarRow) { emit('select', { dimension, value: row.key || row.label, label: `${title} — ${row.label}` }) }
</script>
<style scoped>
.audit-metric{text-align:left;transition:border-color .15s,box-shadow .15s}.audit-metric:hover,.audit-metric:focus-visible{border-color:#67e8f9;box-shadow:0 4px 12px rgba(8,145,178,.12);outline:2px solid transparent}.audit-metric:focus-visible{outline-color:#0891b2;outline-offset:2px}.audit-metric>span:not(.text-xs),.audit-metric>small{display:block;margin-top:6px;font-size:11px;font-weight:700;color:#0e7490}
</style>
