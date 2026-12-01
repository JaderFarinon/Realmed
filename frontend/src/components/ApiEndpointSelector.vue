<template>
  <section class="endpoint-selector" aria-label="Permissões por endpoint">
    <div class="endpoint-tools">
      <label>Pesquisar endpoint<input v-model="search" class="input" placeholder="Método, caminho ou finalidade" :disabled="disabled" /></label>
      <span>{{ modelValue.length }} de {{ catalog.length }} selecionados</span>
      <button type="button" class="btn-secondary" :disabled="disabled || !visible.length" @click="selectVisible(true)">Selecionar exibidos</button>
      <button type="button" class="btn-secondary" :disabled="disabled || !visible.length" @click="selectVisible(false)">Limpar exibidos</button>
    </div>
    <div class="endpoint-list">
      <fieldset v-for="group in groups" :key="group">
        <legend>{{ group }}</legend>
        <label v-for="endpoint in visible.filter(e => e.group === group)" :key="endpoint.key" class="endpoint-row">
          <input type="checkbox" :checked="modelValue.includes(endpoint.key)" :disabled="disabled" @change="toggle(endpoint.key, ($event.target as HTMLInputElement).checked)" />
          <span><code>{{ endpoint.method }} {{ endpoint.fullPath }}</code><small>{{ endpoint.label }}</small></span>
        </label>
      </fieldset>
      <p v-if="!visible.length">Nenhum endpoint encontrado.</p>
    </div>
    <p class="endpoint-note">Cada método e caminho é uma permissão independente. Endpoints novos começam sem acesso. Sem seleção, a conta pode obter um token, mas não pode consultar nem alterar dados.</p>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ApiEndpoint } from '@/services/usuarios'
const props = defineProps<{ modelValue: string[]; catalog: ApiEndpoint[]; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
const search = ref('')
const visible = computed(() => props.catalog.filter(e => `${e.key} ${e.label} ${e.group}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())))
const groups = computed(() => [...new Set(visible.value.map(e => e.group))])
function toggle(key: string, checked: boolean) { emit('update:modelValue', checked ? [...new Set([...props.modelValue, key])] : props.modelValue.filter(k => k !== key)) }
function selectVisible(checked: boolean) {
  const keys = visible.value.map(e => e.key)
  emit('update:modelValue', checked ? [...new Set([...props.modelValue, ...keys])] : props.modelValue.filter(k => !keys.includes(k)))
}
</script>
<style scoped>
.endpoint-selector{min-width:0}.endpoint-tools{display:flex;align-items:end;flex-wrap:wrap;gap:10px;margin-bottom:12px}.endpoint-tools label{flex:1;min-width:220px;font-size:13px}.endpoint-tools input{display:block;width:100%;margin-top:4px}.endpoint-tools span,.endpoint-note{font-size:12px;color:var(--muted-color,#64748b)}.endpoint-list{max-height:44vh;overflow:auto;border:1px solid #dce4e9;border-radius:6px;padding:0 12px}.endpoint-list fieldset{min-width:0;border:0;padding:8px 0}.endpoint-list legend{font-size:13px;font-weight:600;padding-top:10px}.endpoint-row{display:flex;align-items:start;gap:10px;padding:8px 0;border-bottom:1px solid #e5e7eb;cursor:pointer}.endpoint-row input{margin-top:4px;flex-shrink:0}.endpoint-row span{min-width:0}.endpoint-row code{font-size:12px;overflow-wrap:anywhere}.endpoint-row small{display:block;color:#64748b;font-size:12px}.endpoint-note{margin-top:10px}
</style>
