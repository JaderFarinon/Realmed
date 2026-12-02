<template>
  <ListTableFrame
    :page-size="size"
    :fallback-page-size="initialPageSize"
    @update:page-size="autoSize"
    :row-height="rowHeight"
    :measure-rows="measureRows"
    :layout-key="layoutKey"
    :loading="loading"
    :bounded="bounded"
    :embedded="embedded"
  >
    <template v-if="$slots.tabs" #tabs><slot name="tabs" /></template>
    <template v-if="$slots.filters" #filters><slot name="filters" /></template>
    <template #actions
      ><TableActionToolbar
        v-if="actions.length || (selectable && showSelectionLabel)"
        :actions="safeActions"
        :busy="loading"
        :selection-label="
          !showSelectionLabel ? '' : selected
            ? `Selecionado: ${String(selected[selectionKey] ?? selected[rowKey])}`
            : selectable
              ? 'Selecione uma linha para usar as ações'
              : ''
        " /><slot name="actions"
    /></template>
    <span v-if="loading && rows.length" class="sr-only" role="status">Atualizando...</span>
    <table class="table list-table" :aria-busy="loading || undefined">
      <thead>
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            :style="column.width ? { width: column.width } : undefined"
            :title="column.label"
            :aria-sort="column.sortable && sort?.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined"
            scope="col"
          >
            <slot :name="`header-${column.key}`">
              <button v-if="column.sortable" type="button" class="list-sort-heading" @click="sortBy(column.key)">
                {{ column.label }}<span aria-hidden="true">{{ sort?.key === column.key ? (sort.direction === 'asc' ? '↑' : '↓') : '↕' }}</span>
              </button>
              <FieldLabel v-else :required="column.required">{{ column.label }}</FieldLabel>
            </slot>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="item in rows"
          :key="item[rowKey]"
          :tabindex="selectable || openRows ? 0 : undefined"
          :aria-selected="selectable ? selected?.[rowKey] === item[rowKey] : undefined"
          :class="rowClass?.(item)"
          @click="select(item, $event)"
          @dblclick="doubleClick(item, $event)"
          @keydown.enter="openRows ? doubleClick(item, $event) : selectByKeyboard(item, $event)"
          @keydown.space="selectByKeyboard(item, $event)"
        >
          <td
            v-for="column in columns"
            :key="column.key"
            :data-label="column.label"
            :title="String(value(item, column) ?? '')"
          >
            <slot :name="`cell-${column.key}`" :item="item" :value="value(item, column)">{{
              value(item, column) ?? '—'
            }}</slot>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="columns.length" class="list-empty" role="status">
            {{ loading ? 'Carregando...' : emptyText }}
          </td>
        </tr>
      </tbody>
    </table>
    <template v-if="!allRows" #pagination
      ><TablePagination
        :page="currentPage"
        :page-size="size"
        :total="serverTotal ?? items.length"
        :loading="loading"
        :page-size-options="pageSizeOptions"
        @update:page="changePage"
        @update:page-size="chooseSize"
    /></template>
  </ListTableFrame>
</template>
<script setup lang="ts">
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, ref, watch } from 'vue'
import FieldLabel from '@/components/FieldLabel.vue'
import ListTableFrame from '@/components/ListTableFrame.vue'
import TableActionToolbar, { type TableAction } from '@/components/TableActionToolbar.vue'
import TablePagination from '@/components/TablePagination.vue'
import { fitPage } from '@/utils/tablePagination'
export interface ListColumn {
  key: string
  label: string
  width?: string
  required?: boolean
  sortable?: boolean
  format?: (value: any, item: any) => unknown
}
export type ListSort = { key: string; direction: 'asc' | 'desc' }
const props = withDefaults(
  defineProps<{
    items: any[]
    columns: ListColumn[]
    actions?: TableAction[]
    selected?: any
    rowKey?: string
    selectionKey?: string
    loading?: boolean
    bounded?: boolean
    embedded?: boolean
    rowHeight?: number
    measureRows?: boolean
    layoutKey?: string
    selectable?: boolean
    openRows?: boolean
    showSelectionLabel?: boolean
    fixedPageSize?: number
    initialPageSize?: number
    sort?: ListSort
    serverTotal?: number
    page?: number
    allRows?: boolean
    pageSizeOptions?: number[]
    emptyText?: string
    rowClass?: (item: any) => string
  }>(),
  {
    actions: () => [],
    rowKey: 'id',
    selectionKey: 'name',
    rowHeight: 48,
    measureRows: true,
    selectable: true,
    showSelectionLabel: true,
    initialPageSize: 10,
    emptyText: 'Nenhum registro encontrado para os filtros aplicados.',
  },
)
const emit = defineEmits<{
  'row-dblclick': [item: any]
  'update:selected': [item: any]
  'update:page': [page: number]
  'update:pageSize': [size: number]
  'update:sort': [sort: ListSort]
}>()
const size = ref(props.fixedPageSize ?? props.initialPageSize),
  localPage = ref(1)
const currentPage = computed(() => props.page ?? localPage.value)
const rows = computed(() =>
  props.serverTotal !== undefined || props.allRows
      ? props.items
      : props.items.slice((localPage.value - 1) * size.value, localPage.value * size.value),
)
const safeActions = computed(() =>
  props.actions.map((a) => ({ ...a, disabled: props.loading || a.disabled })),
)
function value(item: any, column: ListColumn) {
  return column.format ? column.format(item[column.key], item) : item[column.key]
}
function select(item: any, event: Event) {
  if (
    !props.selectable ||
    props.loading ||
    (event.target as HTMLElement).closest('a,button,input,select,textarea')
  )
    return
  emit('update:selected', props.selected?.[props.rowKey] === item[props.rowKey] ? null : item)
}
function selectByKeyboard(item: any, event: KeyboardEvent) {
  if (!props.selectable || props.loading || (event.target as HTMLElement).closest('a,button,input,select,textarea')) return
  event.preventDefault()
  select(item, event)
}
function doubleClick(item: any, event: Event) {
  if (
    (!props.selectable && !props.openRows) ||
    props.loading ||
    (event.target as Element).closest('a,button,input,select,textarea')
  )
    return
  if (event.type === 'keydown') event.preventDefault()
  emit('row-dblclick', item)
}
function sortBy(key: string) {
  emit('update:sort', { key, direction: props.sort?.key === key && props.sort.direction === 'asc' ? 'desc' : 'asc' })
}
function changePage(page: number) {
  emit('update:selected', null)
  localPage.value = page
  emit('update:page', page)
}
function autoSize(value: number) {
  if (!props.fixedPageSize && !props.pageSizeOptions?.length) size.value = value
}
function chooseSize(value: number) {
  if (!props.pageSizeOptions?.includes(value)) return
  changePage(1)
  size.value = value
}
watch(size, (value) => {
  emit('update:selected', null)
  localPage.value = fitPage(localPage.value, value, props.items.length)
  emit('update:pageSize', value)
})
watch(
  () => props.page,
  () => emit('update:selected', null),
)
watch(
  () => props.items,
  (items) => {
    localPage.value = fitPage(localPage.value, size.value, items.length)
    if (props.selected) {
      const current = items.find((i) => i[props.rowKey] === props.selected[props.rowKey])
      emit('update:selected', current || null)
    }
  },
)
watch(
  () => props.items.map((i) => i[props.rowKey]).join('|'),
  () => {
    if (props.serverTotal === undefined) localPage.value = 1
    emit('update:selected', null)
  },
)
</script>

<style scoped>
.list-sort-heading {
  display: inline-flex;
  align-items: center;
  gap: .3rem;
  text-align: left;
  cursor: pointer;
}
.list-sort-heading span { color: #526079; }
.list-sort-heading:focus-visible { outline: 2px solid #465fff; outline-offset: 3px; }
</style>
