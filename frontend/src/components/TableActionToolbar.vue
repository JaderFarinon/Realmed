<template>
  <div class="table-action-toolbar" role="toolbar" :aria-label="label">
    <div
      v-for="action in actions"
      :key="action.id || action.label"
      class="table-action-menu"
    >
      <button
        type="button"
        class="table-action-button"
        :class="{
          'is-danger': action.variant === 'danger',
          'is-primary': action.variant === 'primary',
          'is-file-pdf': action.icon === 'filePdf',
          'is-file-excel': action.icon === 'fileExcel',
        }"
        :title="action.title || action.label"
        :aria-label="action.label"
        :aria-haspopup="action.menu?.length ? 'menu' : undefined"
        :aria-expanded="action.menu?.length ? openMenu === actionKey(action) : undefined"
        :disabled="busy || action.disabled"
        @click="activate(action)"
        @keydown.down.prevent="openActionMenu(action)"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path :d="icons[action.icon] || icons.open" />
        </svg>
        <span class="sr-only">{{ action.label }}</span>
      </button>
      <div
        v-if="action.menu?.length && openMenu === actionKey(action)"
        class="table-action-dropdown"
        role="menu"
        :aria-label="action.label"
        @keydown.esc.stop.prevent="closeMenu"
      >
        <button
          v-for="item in action.menu"
          :key="item.label"
          type="button"
          class="table-action-dropdown-item"
          role="menuitem"
          :disabled="item.disabled"
          @click="chooseMenuItem(item)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
    <span v-if="selectionLabel" class="table-selection-label" role="status">{{
      selectionLabel
    }}</span>
    <slot />
  </div>
</template>
<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
export interface TableActionMenuItem {
  label: string
  disabled?: boolean
  onClick: () => unknown
}
export interface TableAction {
  id?: string
  label: string
  title?: string
  icon: string
  disabled?: boolean
  variant?: 'danger' | 'primary'
  menu?: TableActionMenuItem[]
  onClick?: () => unknown
}
const props = withDefaults(
  defineProps<{
    actions: TableAction[]
    busy?: boolean
    selectionLabel?: string
    label?: string
  }>(),
  { label: 'Ações da listagem' },
)
const openMenu = ref('')
const actionKey = (action: TableAction) => action.id || action.label
function activate(action: TableAction) {
  if (action.menu?.length) {
    openMenu.value = openMenu.value === actionKey(action) ? '' : actionKey(action)
    return
  }
  action.onClick?.()
}
async function openActionMenu(action: TableAction) {
  if (!action.menu?.length || props.busy || action.disabled) return
  openMenu.value = actionKey(action)
  await nextTick()
  document.querySelector<HTMLElement>('.table-action-dropdown [role="menuitem"]')?.focus()
}
function chooseMenuItem(item: TableActionMenuItem) {
  if (item.disabled) return
  openMenu.value = ''
  item.onClick()
}
function closeMenu() {
  openMenu.value = ''
}
function closeFromOutside(event: PointerEvent) {
  if (!(event.target as Element).closest('.table-action-menu')) closeMenu()
}
onMounted(() => document.addEventListener('pointerdown', closeFromOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeFromOutside))
const icons: Record<string, string> = {
  add: 'M12 5v14M5 12h14',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  fileAdd: 'M5 3h9l5 5v4M5 3v18h7M14 3v6h5M17 14v8M13 18h8',
  scan: 'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5M7 9h10M7 12h10M7 15h7',
  attach: 'm8 12 7-7a4 4 0 0 1 6 6L10 22a6 6 0 0 1-8-8L13 3M6 16 17 5',
  edit: 'm16 3 5 5-13 13H3v-5L16 3Zm-2 2 5 5',
  open: 'M8 4H4v16h16v-4M14 4h6v6M20 4 10 14',
  back: 'M19 12H5m7-7-7 7 7 7',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  archive: 'M3 5h18v4H3V5Zm2 4v12h14V9M9 13h6',
  trashEye: 'M2 7h10M4 7V5h6v2M4 7l.8 13h4.5L10 7M5.5 10v7M8 10v7M14 12s1.2-2 3.5-2 3.5 2 3.5 2-1.2 2-3.5 2-3.5-2-3.5-2Zm3.5 0h.01',
  refresh: 'M20 7a8 8 0 1 0 1 7M20 3v5h-5',
  restore: 'M4 7v5h5M4.5 12a8 8 0 1 0 2-5.5L4 9',
  toggle: 'M7 6h10a6 6 0 0 1 0 12H7A6 6 0 0 1 7 6Zm0 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
  print: 'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6v-7',
  copy: 'M8 8h13v13H8V8ZM3 16V3h13',
  check: 'm4 12 5 5L20 6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
  photo: 'M3 3h18v18H3V3Zm0 14 6-6 4 4 3-3 5 5M16 7h.01',
  filter: 'M3 4h18l-7 8v7l-4 2v-9L3 4Z',
  save: 'M4 3h14l3 3v15H3V3h1Zm3 0v7h10V3M7 21v-7h10v7',
  close: 'm6 6 12 12M6 18 18 6',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 6 6',
  file: 'M5 3h9l5 5v13H5V3Zm9 0v6h5M8 13h8M8 17h8',
  filePdf: 'M5 3h9l5 5v13H5V3Zm9 0v6h5M8 17c2-1 4-4 4-7 0 3 2 5 5 5-3 0-7 0-9 2Z',
  fileExcel: 'M5 3h9l5 5v13H5V3Zm9 0v6h5M9 12l6 6m0-6-6 6',
}
</script>
<style scoped>
.table-action-button.is-file-pdf svg { color: #b42318; }
.table-action-button.is-file-excel svg { color: #067647; }
.table-action-menu {
  position: relative;
  flex: none;
}
.table-action-dropdown {
  position: absolute;
  top: calc(100% + 0.35rem);
  left: 0;
  z-index: 70;
  min-width: 13rem;
  padding: 0.3rem;
  border: 1px solid #e4e7ec;
  border-radius: 0.5rem;
  background: #fff;
  box-shadow: 0 8px 20px rgb(16 24 40 / 14%);
}
.table-action-dropdown-item {
  display: block;
  width: 100%;
  border: 0;
  border-radius: 0.35rem;
  background: transparent;
  padding: 0.55rem 0.7rem;
  color: #344054;
  text-align: left;
  white-space: nowrap;
}
.table-action-dropdown-item:hover:not(:disabled),
.table-action-dropdown-item:focus-visible {
  background: #f2f4f7;
  outline: none;
}
.table-action-dropdown-item:disabled {
  opacity: 0.45;
}
</style>
