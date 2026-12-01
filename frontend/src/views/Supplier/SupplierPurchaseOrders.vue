<template>
  <PageShell title="Pedidos" :subtitle="`Pedidos enviados para ${authUser?.supplierName || 'seu fornecedor'}`" list>
    <DataList v-model:selected="selected" :items="filtered" :columns="columns" :actions="actions" :loading="loading" bounded selection-key="id">
      <template #tabs>
        <nav class="supplier-tabs" role="tablist" aria-label="Situação dos pedidos">
          <button v-for="tab in tabs" :key="tab.key" type="button" role="tab" :aria-selected="statusFilter === tab.key" :class="{ active: statusFilter === tab.key }" @click="statusFilter = tab.key">{{ tab.label }} <span>{{ tab.count }}</span></button>
        </nav>
      </template>
      <template #filters><div class="list-filter-grid">
        <label class="filter-search">Pesquisar<input v-model="search" class="input" placeholder="Número, setor ou situação" /></label>
        <button type="button" class="btn-secondary" @click="search = ''; statusFilter = ''">Limpar</button>
      </div></template>
    </DataList>

    <ListDetailDialog :open="detailOpen" :title="detail ? `Pedido #${detail.id}` : 'Pedido'" wide @close="!busy && (detailOpen = false)">
      <div v-if="detail" class="supplier-detail space-y-4">
        <dl class="supplier-summary">
          <div><dt>Situação</dt><dd>{{ statusLabel(detail.status) }}</dd></div>
          <div><dt>Setor</dt><dd>{{ detail.sector_name }}</dd></div>
          <div><dt>Enviado em</dt><dd>{{ dateTime(detail.sent_at) }}</dd></div>
          <div><dt>Previsão</dt><dd>{{ shortDate(deliveryEstimate) }}</dd></div>
          <div v-if="detail.tracking_code"><dt>Rastreio</dt><dd>{{ detail.tracking_code }}</dd></div>
          <div class="wide"><dt>Observações da empresa</dt><dd>{{ detail.notes || detail.buyer_notes || 'Sem observações.' }}</dd></div>
        </dl>

        <p v-if="detail.status === 'BUYER_REVIEW'" class="supplier-notice">Resposta enviada. Aguarde a empresa aceitar as substituições ou devolver o pedido para ajuste.</p>
        <p v-else-if="detail.status === 'APPROVED'" class="supplier-notice success">A empresa aprovou o atendimento. Atualize a preparação e o envio abaixo.</p>

        <form v-if="detail.status === 'SENT'" class="space-y-4" @submit.prevent="submitResponse">
          <div class="grid gap-4 md:grid-cols-2">
            <label><FieldLabel :required="true">Previsão de entrega</FieldLabel><input v-model="deliveryEstimate" type="date" class="input" required /></label>
            <label>Observações gerais<textarea v-model="supplierNotes" class="input" maxlength="5000" /></label>
          </div>
          <DataList :items="detail.items" :columns="responseColumns" embedded all-rows selection-key="id">
            <template #cell-supplier_availability="{ item }"><select v-model="item.supplier_availability" class="input" :aria-label="'Disponibilidade de ' + item.product_name" required @change="availabilityChanged(item)"><option value="PENDING">Selecione</option><option value="AVAILABLE">Disponível</option><option value="UNAVAILABLE">Sem estoque</option><option value="SUBSTITUTION_PROPOSED">Sugerir substituição</option></select></template>
            <template #cell-supplier_notes="{ item }"><input v-model="item.supplier_notes" class="input" maxlength="2000" :aria-label="'Observação de ' + item.product_name" /></template>
            <template #cell-suggested_product_name="{ item }"><div v-if="item.supplier_availability === 'SUBSTITUTION_PROPOSED'" class="suggestion-fields"><input v-model="item.suggested_product_name" class="input" maxlength="255" required :aria-label="'Produto sugerido para ' + item.product_name" placeholder="Produto sugerido" /><input v-model.number="item.suggested_quantity" class="input quantity" type="number" min="1" step="1" required :aria-label="'Quantidade sugerida para ' + item.product_name" /></div><span v-else>—</span></template>
          </DataList>
          <div class="dialog-actions"><button type="button" class="btn-secondary" :disabled="busy" @click="detailOpen = false">Fechar</button><button class="btn" :disabled="busy">{{ busy ? 'Enviando…' : 'Enviar resposta à empresa' }}</button></div>
        </form>

        <form v-else-if="['APPROVED','PREPARING','SHIPPED'].includes(detail.status)" class="shipping-form" @submit.prevent="submitShipping">
          <label><FieldLabel :required="true">Situação do envio</FieldLabel><select v-model="shippingStatus" class="input"><option v-for="option in shippingOptions" :key="option" :value="option">{{ statusLabel(option) }}</option></select></label>
          <label><FieldLabel :required="true">Previsão de entrega</FieldLabel><input v-model="deliveryEstimate" type="date" class="input" required /></label>
          <label><FieldLabel :required="shippingStatus === 'SHIPPED'">Código de rastreio</FieldLabel><input v-model="trackingCode" class="input" maxlength="120" :required="shippingStatus === 'SHIPPED'" /></label>
          <label>Observações<textarea v-model="supplierNotes" class="input" maxlength="5000" /></label>
          <div class="dialog-actions wide"><button type="button" class="btn-secondary" :disabled="busy" @click="detailOpen = false">Fechar</button><button class="btn" :disabled="busy">{{ busy ? 'Salvando…' : 'Atualizar envio' }}</button></div>
        </form>

        <DataList v-if="detail.status !== 'SENT'" :items="detail.items" :columns="readColumns" embedded all-rows selection-key="id" />
        <section v-if="detail.history?.length" class="space-y-2"><h3>Histórico</h3><DataList :items="detail.history" :columns="historyColumns" embedded all-rows selection-key="id" /></section>
        <div v-if="!['SENT','APPROVED','PREPARING','SHIPPED'].includes(detail.status)" class="dialog-actions"><button type="button" class="btn-secondary" @click="detailOpen = false">Fechar</button></div>
      </div>
    </ListDetailDialog>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import api from '@/plugins/axios'
import { useAuthUser } from '@/composables/useAuthUser'
import { useFeedback } from '@/composables/useNotifications'
import PageShell from '@/components/PageShell.vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import FieldLabel from '@/components/FieldLabel.vue'

const { authUser } = useAuthUser()
const rows = ref<any[]>([]), selected = ref<any>(null), detail = ref<any>(null)
const loading = ref(false), busy = ref(false), detailOpen = ref(false)
const search = ref(''), statusFilter = ref(''), message = ref(''), messageTone = ref<'success'|'error'>('success')
const deliveryEstimate = ref(''), supplierNotes = ref(''), trackingCode = ref(''), shippingStatus = ref('PREPARING')
const statusLabels: Record<string, string> = { SENT: 'Pendente de resposta', BUYER_REVIEW: 'Aguardando a empresa', APPROVED: 'Aprovado', PREPARING: 'Em preparação', SHIPPED: 'Enviado', DELIVERED: 'Entregue', CLOSED: 'Fechado', CANCELLED: 'Cancelado' }
const statusLabel = (value: string) => statusLabels[value] || value || '—'
const dateTime = (value: string) => value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const shortDate = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : '—'
const availabilityLabel = (value: string) => ({ PENDING: 'Pendente', AVAILABLE: 'Disponível', UNAVAILABLE: 'Sem estoque', SUBSTITUTION_PROPOSED: 'Substituição sugerida' } as Record<string,string>)[value] || 'Pendente'
const decisionLabel = (value: string, item: any) => item.supplier_availability !== 'SUBSTITUTION_PROPOSED' ? 'Não se aplica' : ({ PENDING: 'Aguardando empresa', ACCEPTED: 'Aceita', REJECTED: 'Recusada' } as Record<string,string>)[value] || 'Aguardando empresa'
const columns = [
  { key: 'id', label: 'Pedido' }, { key: 'sent_at', label: 'Enviado em', format: dateTime },
  { key: 'sector_name', label: 'Setor' }, { key: 'status', label: 'Situação', format: statusLabel },
  { key: 'delivery_estimate', label: 'Previsão', format: shortDate }, { key: 'tracking_code', label: 'Rastreio', format: (v: string) => v || '—' },
]
const responseColumns = [
  { key: 'code', label: 'Código' }, { key: 'product_name', label: 'Produto' }, { key: 'quantity', label: 'Quantidade' },
  { key: 'supplier_availability', label: 'Disponibilidade', required: true }, { key: 'supplier_notes', label: 'Observação' },
  { key: 'suggested_product_name', label: 'Substituição' },
]
const readColumns = [
  { key: 'code', label: 'Código' }, { key: 'product_name', label: 'Produto' }, { key: 'quantity', label: 'Quantidade' },
  { key: 'supplier_availability', label: 'Disponibilidade', format: availabilityLabel },
  { key: 'suggested_product_name', label: 'Substituição', format: (v: string, row: any) => v ? `${v}${row.suggested_quantity ? ` · ${row.suggested_quantity} un.` : ''}` : '—' },
  { key: 'buyer_decision', label: 'Decisão da empresa', format: decisionLabel },
]
const historyColumns = [
  { key: 'created_at', label: 'Data', format: dateTime }, { key: 'actor_name', label: 'Responsável' },
  { key: 'event_type', label: 'Evento', format: (v: string) => ({ ORDER_SENT: 'Pedido recebido', SUPPLIER_RESPONSE: 'Resposta enviada', BUYER_APPROVED: 'Resposta aprovada', BUYER_RETURNED: 'Devolvido para ajuste', BUYER_CANCELLED: 'Negociação cancelada', SHIPPING_UPDATED: 'Envio atualizado', ORDER_CLOSED: 'Pedido fechado' } as Record<string,string>)[v] || v },
  { key: 'to_status', label: 'Situação', format: statusLabel },
]
const matchesStatus = (status: string) => !statusFilter.value || statusFilter.value === status || (statusFilter.value === 'ACTIVE' && ['APPROVED','PREPARING','SHIPPED'].includes(status)) || (statusFilter.value === 'HISTORY' && ['DELIVERED','CLOSED','CANCELLED'].includes(status))
const filtered = computed(() => rows.value.filter(row => matchesStatus(row.status) && [row.id, row.sector_name, statusLabel(row.status), row.tracking_code].some(value => String(value || '').toLowerCase().includes(search.value.toLowerCase()))))
const tabs = computed(() => [
  { key: '', label: 'Todos', count: rows.value.length },
  { key: 'SENT', label: 'Pendentes', count: rows.value.filter(row => row.status === 'SENT').length },
  { key: 'BUYER_REVIEW', label: 'Aguardando empresa', count: rows.value.filter(row => row.status === 'BUYER_REVIEW').length },
  { key: 'ACTIVE', label: 'Aprovados', count: rows.value.filter(row => ['APPROVED','PREPARING','SHIPPED'].includes(row.status)).length },
  { key: 'HISTORY', label: 'Histórico', count: rows.value.filter(row => ['DELIVERED','CLOSED','CANCELLED'].includes(row.status)).length },
])
const actions = computed(() => [
  { icon: 'open', label: 'Abrir pedido selecionado', disabled: !selected.value, onClick: () => selected.value && openOrder(selected.value.id) },
  { icon: 'refresh', label: 'Atualizar', onClick: load },
])
const shippingOptions = computed(() => {
  const current = detail.value?.status
  if (current === 'APPROVED') return ['PREPARING', 'SHIPPED', 'DELIVERED']
  if (current === 'PREPARING') return ['PREPARING', 'SHIPPED', 'DELIVERED']
  return ['SHIPPED', 'DELIVERED']
})

async function load() {
  loading.value = true
  selected.value = null
  try { rows.value = (await api.get('/supplier/purchase-orders')).data }
  catch (error: any) { messageTone.value = 'error'; message.value = error.response?.data?.error || 'Não foi possível carregar os pedidos.' }
  finally { loading.value = false }
}
async function openOrder(id: number) {
  try {
    detail.value = (await api.get(`/supplier/purchase-orders/${id}`)).data
    deliveryEstimate.value = detail.value.delivery_estimate || ''
    supplierNotes.value = detail.value.supplier_notes || ''
    trackingCode.value = detail.value.tracking_code || ''
    shippingStatus.value = detail.value.status === 'APPROVED' ? 'PREPARING' : detail.value.status
    detail.value.items.forEach((item: any) => { item.supplier_availability ||= 'PENDING'; item.suggested_quantity ||= item.quantity })
    detailOpen.value = true
  } catch (error: any) { messageTone.value = 'error'; message.value = error.response?.data?.error || 'Não foi possível abrir o pedido.' }
}
function availabilityChanged(item: any) {
  if (item.supplier_availability !== 'SUBSTITUTION_PROPOSED') { item.suggested_product_name = ''; item.suggested_quantity = null }
  else item.suggested_quantity ||= item.quantity
}
async function submitResponse() {
  if (!detail.value || busy.value) return
  busy.value = true
  try {
    await api.put(`/supplier/purchase-orders/${detail.value.id}/response`, {
      revision: detail.value.revision, delivery_estimate: deliveryEstimate.value, supplier_notes: supplierNotes.value,
      items: detail.value.items.map((item: any) => ({ id: item.id, availability: item.supplier_availability, supplier_notes: item.supplier_notes, suggested_product_name: item.suggested_product_name, suggested_quantity: item.suggested_quantity })),
    })
    messageTone.value = 'success'; message.value = 'Resposta enviada para a empresa.'
    await load(); await openOrder(detail.value.id)
  } catch (error: any) { messageTone.value = 'error'; message.value = error.response?.data?.error || 'Não foi possível enviar a resposta.' }
  finally { busy.value = false }
}
async function submitShipping() {
  if (!detail.value || busy.value) return
  busy.value = true
  try {
    await api.put(`/supplier/purchase-orders/${detail.value.id}/shipping`, { revision: detail.value.revision, status: shippingStatus.value, delivery_estimate: deliveryEstimate.value, tracking_code: trackingCode.value, supplier_notes: supplierNotes.value })
    messageTone.value = 'success'; message.value = 'Situação do envio atualizada.'
    await load(); await openOrder(detail.value.id)
  } catch (error: any) { messageTone.value = 'error'; message.value = error.response?.data?.error || 'Não foi possível atualizar o envio.' }
  finally { busy.value = false }
}
onMounted(load)
useFeedback(() => message.value, () => messageTone.value)
</script>

<style scoped>
.supplier-tabs { display: flex; gap: 0.5rem; overflow-x: auto; padding-bottom: 0.25rem; }
.supplier-tabs button { white-space: nowrap; border: 1px solid #e4e7ec; border-radius: 999px; padding: 0.45rem 0.75rem; color: #475467; background: white; }
.supplier-tabs button.active { border-color: #84adff; background: #eef4ff; color: #3538cd; }
.supplier-tabs span { margin-left: 0.35rem; font-size: 0.75rem; }
.supplier-summary { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 0.75rem; border: 1px solid #e4e7ec; border-radius: 0.75rem; padding: 0.85rem; }
.supplier-summary dt { color: #667085; font-size: 0.75rem; }.supplier-summary dd { margin-top: 0.2rem; color: #344054; }.supplier-summary .wide { grid-column: 1 / -1; }
.supplier-notice { border-radius: 0.75rem; background: #fff7ed; color: #9a3412; padding: 0.8rem; }.supplier-notice.success { background: #ecfdf3; color: #027a48; }
.supplier-detail label { display: flex; min-width: 0; flex-direction: column; gap: 0.35rem; }.supplier-detail .input { width: 100%; min-width: 0; }
.suggestion-fields { display: grid; grid-template-columns: minmax(10rem,1fr) 6rem; gap: 0.4rem; }.shipping-form { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 1rem; }
.dialog-actions { display: flex; justify-content: flex-end; gap: 0.75rem; flex-wrap: wrap; }.shipping-form .wide { grid-column: 1 / -1; }
@media(max-width:640px){.supplier-summary,.shipping-form{grid-template-columns:1fr}.supplier-summary .wide,.shipping-form .wide{grid-column:auto}.suggestion-fields{grid-template-columns:1fr}}
</style>
