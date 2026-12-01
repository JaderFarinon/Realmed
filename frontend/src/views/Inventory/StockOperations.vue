<template>
  <PageShell
    :title="purchase ? 'Pedidos de Compra' : 'Requisições para Consumo'"
    :subtitle="
      purchase
        ? 'Pedidos editáveis para revisão de compras; não movimentam o estoque.'
        : 'Registre os itens que está retirando. A confirmação reduz o saldo do setor.'
    "
    list
  >
    
    <DataList
      v-model:selected="selected"
      :items="filtered"
      :columns="columns"
      :actions="actions"
      :loading="loading"
      bounded
      selection-key="id"
    >
      <template #filters
        ><div class="list-filter-grid">
          <label class="filter-search"
            >Pesquisar<input
              v-model="search"
              class="input"
              placeholder="Número, solicitante ou setor" /></label
          ><button class="btn-secondary" @click="search = ''">Limpar</button>
        </div></template
      >
    </DataList>
    <ListDetailDialog
      :open="editorOpen"
      :title="
        automatic
          ? 'Gerar pedido pelo estoque mínimo'
          : editingId
            ? (purchase ? 'Pedido de compra #' : 'Requisição de consumo #') + editingId
            : purchase
              ? 'Novo pedido de compra'
              : 'Nova requisição para consumo'
      "
      wide
      @close="!busy && (editorOpen = false)"
    >
      <form class="operation-form space-y-4" @submit.prevent="save">
        <p v-if="purchase">
          {{
            automatic
              ? 'Cria um rascunho com produtos ativos cujo saldo no setor esteja igual ou abaixo do mínimo. Sugestão: mínimo menos saldo, pelo menos uma unidade. Após gerar, revise e altere os itens e quantidades.'
              : 'Confira e ajuste os produtos e quantidades. Salvar este pedido não baixa nem repõe estoque. A entrada continua pela nota fiscal.'
          }}
        </p>
        <p v-else>
          O solicitante é o usuário logado. Ao registrar, todos os itens serão baixados do setor
          selecionado. Se faltar saldo para algum item, nenhuma retirada será aplicada.
        </p>
        <fieldset :disabled="busy || Boolean(editingId)" class="grid gap-4 md:grid-cols-2">
          <label
            ><FieldLabel :required="true">Setor</FieldLabel
            ><select
              v-model="sectorId"
              aria-label="Setor"
              class="input"
              required
              @change="loadOptions"
            >
              <option v-for="item in options.sectors" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </select></label
          >
          <p v-if="editingId">Registrado em {{ date(detailCreated) }}</p>
        </fieldset>
        <label v-if="purchase">
          <FieldLabel :required="formStatus === 'DRAFT'">Fornecedor</FieldLabel>
          <select v-model="supplierId" class="input" :disabled="busy || formStatus !== 'DRAFT'">
            <option :value="null">Selecione antes de enviar</option>
            <option v-for="supplier in options.suppliers" :key="supplier.id" :value="supplier.id">
              {{ supplier.name }}{{ supplier.cnpj ? ` · ${supplier.cnpj}` : '' }}
            </option>
          </select>
        </label>
        <dl v-if="purchase && editingId && formStatus !== 'DRAFT'" class="order-summary">
          <div><dt>Situação</dt><dd>{{ statusLabel(formStatus) }}</dd></div>
          <div><dt>Previsão de entrega</dt><dd>{{ shortDate(deliveryEstimate) }}</dd></div>
          <div><dt>Rastreio</dt><dd>{{ trackingCode || '—' }}</dd></div>
          <div class="md:col-span-2"><dt>Resposta do fornecedor</dt><dd>{{ supplierNotes || 'Sem observações.' }}</dd></div>
        </dl>
        <label
          >Observações<textarea
            v-model="notes"
            class="input"
            maxlength="5000"
            :disabled="busy || readOnly"
          />
        </label>
        <div v-if="!automatic && !readOnly" class="grid items-end gap-3 md:grid-cols-[1fr_8rem_auto]">
            <label
              ><FieldLabel :required="true">Produto</FieldLabel
              ><SearchableSelect
                v-model="selectedProduct"
                :options="searchableProducts"
                label-key="searchLabel"
                key-key="id"
                aria-label="Produto"
                placeholder="Digite o nome ou código do material"
                :disabled="busy"
              >
                <template #option="{ option }">
                  <span class="block font-medium">{{ option.code }} · {{ option.name }}</span>
                  <span class="block text-gray-500"
                    >Saldo: {{ option.balance }} · Mínimo: {{ option.minimum_quantity }}</span
                  >
                </template>
              </SearchableSelect></label
            >
            <label
              ><FieldLabel :required="true">Quantidade</FieldLabel
              ><input
                v-model.number="quantity"
                class="input"
                type="number"
                min="1"
                step="1"
                :disabled="busy"
            /></label>
            <button
              class="btn-secondary"
              type="button"
              :disabled="busy || !productId"
              @click="addItem"
            >
              Adicionar à lista
            </button>
          </div>
          <p v-if="automatic && automaticPreview.length" class="automatic-summary">
            {{ automaticPreview.length }} produto(s) com saldo igual ou menor que o mínimo serão incluídos.
            As quantidades poderão ser revisadas depois da geração.
          </p>
          <p v-else-if="automatic && !optionsLoading" class="automatic-empty">
            Nenhum produto ativo deste setor está com saldo igual ou menor que o estoque mínimo.
          </p>
          <DataList
            v-model:selected="selectedItem"
            :items="automatic ? automaticPreview : items"
            :columns="itemColumns"
            :actions="itemActions"
            embedded
            selection-key="product_name"
            row-key="product_id"
          >
            <template #cell-quantity="{ item, value }"
              ><span v-if="readOnly || automatic">{{ value }}</span
              ><input
                v-else
                v-model.number="item.quantity"
                class="input"
                type="number"
                min="1"
                step="1"
                :disabled="busy"
                :aria-label="'Quantidade de ' + item.product_name"
            /></template>
            <template #cell-buyer_decision="{ item, value }">
              <select v-if="formStatus === 'BUYER_REVIEW' && item.supplier_availability === 'SUBSTITUTION_PROPOSED'" v-model="item.buyer_decision" class="input" :aria-label="'Decisão sobre substituição de ' + item.product_name">
                <option value="PENDING">Selecione</option>
                <option value="ACCEPTED">Aceitar</option>
                <option value="REJECTED">Recusar</option>
              </select>
              <span v-else>{{ decisionLabel(value, item) }}</span>
            </template>
          </DataList>
        <label v-if="purchase && formStatus === 'BUYER_REVIEW'">Orientação ao fornecedor<textarea v-model="buyerNotes" class="input" maxlength="5000" :disabled="busy" /></label>
        <section v-if="purchase && history.length" class="space-y-2">
          <h3>Histórico do pedido</h3>
          <DataList :items="history" :columns="historyColumns" embedded all-rows selection-key="id" />
        </section>
        <div class="flex flex-wrap justify-end gap-3">
          <button type="button" class="btn-secondary" :disabled="busy" @click="editorOpen = false">
            Fechar</button
          ><button v-if="purchase && editingId && formStatus === 'DRAFT'" type="button" class="btn-secondary" :disabled="busy || !supplierId" @click="sendOrder">Enviar ao fornecedor</button>
          <button v-if="purchase && formStatus === 'BUYER_REVIEW'" type="button" class="btn-secondary" :disabled="busy" @click="decideOrder('RETURN')">Devolver para ajuste</button>
          <button v-if="purchase && formStatus === 'BUYER_REVIEW'" type="button" class="btn" :disabled="busy" @click="decideOrder('APPROVE')">Aprovar resposta</button>
          <button v-if="purchase && formStatus === 'DELIVERED'" type="button" class="btn" :disabled="busy" @click="closeOrder">Fechar pedido</button>
          <button
            v-if="!readOnly"
            class="btn"
            :disabled="busy || optionsLoading || (automatic ? !automaticPreview.length : !items.length)"
          >
            {{
              busy
                ? 'Salvando…'
                : automatic
                  ? 'Gerar rascunho para revisão'
                  : purchase
                    ? 'Salvar pedido de compra'
                    : 'Registrar retirada e baixar estoque'
            }}
          </button>
        </div>
      </form>
    </ListDetailDialog>
  </PageShell>
</template>
<script setup lang="ts">
import { unref as unwrapNoticeValue } from 'vue'
import { useFeedback } from '@/composables/useNotifications'
import FieldLabel from '@/components/FieldLabel.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import api from '@/plugins/axios'
import { useAuthUser } from '@/composables/useAuthUser'
import PageShell from '@/components/PageShell.vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import SearchableSelect from '@/components/SearchableSelect.vue'
const route = useRoute(),
  { canOperational } = useAuthUser(),
  purchase = computed(() => route.meta.module === 'inventory_purchase_orders'),
  moduleKey = computed(() => String(route.meta.module)),
  endpoint = computed(() => (purchase.value ? 'purchase-orders' : 'consumptions'))
const rows = ref<any[]>([]),
  selected = ref<any>(null),
  search = ref(''),
  loading = ref(false),
  message = ref(''),
  error = ref(false),
  editorOpen = ref(false),
  automatic = ref(false),
  editingId = ref<number | null>(null),
  revision = ref(0),
  formStatus = ref('DRAFT'),
  detailCreated = ref(''),
  options = ref<any>({ products: [], sectors: [], suppliers: [] }),
  sectorId = ref<number | string>(''),
  supplierId = ref<number | null>(null),
  optionsLoading = ref(false),
  items = ref<any[]>([]),
  selectedItem = ref<any>(null),
  productId = ref<number | string>(''),
  quantity = ref(1),
  notes = ref(''),
  supplierNotes = ref(''),
  buyerNotes = ref(''),
  deliveryEstimate = ref(''),
  trackingCode = ref(''),
  history = ref<any[]>([]),
  formError = ref(''),
  busy = ref(false),
  printBusy = ref(false),
  requestKey = ref('')
const readOnly = computed(() =>
  editingId.value
    ? !purchase.value || formStatus.value !== 'DRAFT' || !canOperational(moduleKey.value, 'canEdit')
    : !canOperational(moduleKey.value, 'canCreate'),
)
const date = (value: string) =>
  value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const shortDate = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : '—'
const statusLabels: Record<string, string> = {
  DRAFT: 'Rascunho', SENT: 'Aguardando fornecedor', BUYER_REVIEW: 'Aguardando decisão da empresa',
  APPROVED: 'Aprovado', PREPARING: 'Em preparação', SHIPPED: 'Enviado', DELIVERED: 'Entregue',
  CLOSED: 'Fechado', CANCELLED: 'Cancelado',
}
const statusLabel = (value: string) => statusLabels[value] || value || '—'
const searchableProducts = computed(() =>
  options.value.products.map((item: any) => ({
    ...item,
    searchLabel: `${item.code} · ${item.name}`,
  })),
)
const automaticPreview = computed(() =>
  options.value.products
    .filter((item: any) => Number(item.balance || 0) <= Number(item.minimum_quantity || 0))
    .map((item: any) => ({
      id: item.id,
      product_id: item.id,
      code: item.code,
      product_name: item.name,
      quantity: Math.max(1, Number(item.minimum_quantity || 0) - Number(item.balance || 0)),
      balance_snapshot: Number(item.balance || 0),
      minimum_snapshot: Number(item.minimum_quantity || 0),
    })),
)
const selectedProduct = computed({
  get: () =>
    searchableProducts.value.find((item: any) => item.id === Number(productId.value)) || null,
  set: (item: any) => {
    productId.value = item?.id || ''
  },
})
const columns = computed(() => [
  { key: 'id', label: 'Número' },
  { key: 'created_at', label: 'Registrado em', format: date },
  { key: 'requester_name', label: 'Solicitante' },
  { key: 'sector_name', label: 'Setor' },
  ...(purchase.value
    ? [
        {
          key: 'source',
          label: 'Origem',
          format: (v: string) => (v === 'MINIMUM' ? 'Estoque mínimo' : 'Manual'),
        },
        { key: 'supplier_name', label: 'Fornecedor', format: (v: string) => v || 'Não selecionado' },
        { key: 'status', label: 'Situação', format: statusLabel },
        { key: 'delivery_estimate', label: 'Previsão', format: shortDate },
      ]
    : []),
  { key: 'notes', label: 'Observações' },
])
const itemColumns = computed(() => [
  { key: 'code', label: 'Código' },
  { key: 'product_name', label: 'Produto' },
  { key: 'quantity', label: 'Quantidade', required: true },
  ...(purchase.value
    ? [
        { key: 'balance_snapshot', label: 'Saldo ao gerar', format: (v: any) => v ?? '—' },
        { key: 'minimum_snapshot', label: 'Mínimo ao gerar', format: (v: any) => v ?? '—' },
        { key: 'supplier_availability', label: 'Disponibilidade', format: (v: string) => ({ PENDING: 'Pendente', AVAILABLE: 'Disponível', UNAVAILABLE: 'Sem estoque', SUBSTITUTION_PROPOSED: 'Substituição sugerida' }[v] || 'Pendente') },
        { key: 'suggested_product_name', label: 'Sugestão', format: (v: string, row: any) => v ? `${v}${row.suggested_quantity ? ` · ${row.suggested_quantity} un.` : ''}` : '—' },
        { key: 'buyer_decision', label: 'Decisão', format: (v: string, row: any) => decisionLabel(v, row) },
      ]
    : []),
])
const filtered = computed(() =>
  rows.value.filter((row) =>
    [row.id, row.requester_name, row.sector_name, row.supplier_name, statusLabel(row.status), row.notes].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(search.value.toLowerCase()),
    ),
  ),
)
const decisionLabel = (value: string, item: any) => {
  if (item.supplier_availability !== 'SUBSTITUTION_PROPOSED') return 'Não se aplica'
  return ({ PENDING: 'Pendente', ACCEPTED: 'Aceita', REJECTED: 'Recusada' } as Record<string, string>)[value] || 'Pendente'
}
const historyColumns = [
  { key: 'created_at', label: 'Data', format: date },
  { key: 'actor_name', label: 'Responsável' },
  { key: 'event_type', label: 'Evento', format: (v: string) => ({ ORDER_SENT: 'Pedido enviado', SUPPLIER_RESPONSE: 'Resposta do fornecedor', BUYER_APPROVED: 'Resposta aprovada', BUYER_RETURNED: 'Devolvido para ajuste', BUYER_CANCELLED: 'Negociação cancelada', SHIPPING_UPDATED: 'Envio atualizado', ORDER_CLOSED: 'Pedido fechado' } as Record<string, string>)[v] || v },
  { key: 'to_status', label: 'Situação', format: statusLabel },
]
const actions = computed(() => [
  {
    icon: 'add',
    label: purchase.value ? 'Novo pedido de compra' : 'Nova requisição para consumo',
    variant: 'primary' as const,
    disabled: !canOperational(moduleKey.value, 'canCreate'),
    ...(purchase.value
      ? {
          menu: [
            { label: 'Gerar automaticamente', onClick: () => openNew(true) },
            { label: 'Montar manualmente', onClick: () => openNew(false) },
          ],
        }
      : { onClick: () => openNew(false) }),
  },
  {
    icon: 'open',
    label: 'Abrir selecionado',
    disabled: !selected.value,
    onClick: () => selected.value && openExisting(selected.value.id),
  },
  ...(purchase.value
    ? [
        {
          icon: 'edit',
          label: 'Editar pedido de compra selecionado',
          disabled: !selected.value || !canOperational(moduleKey.value, 'canEdit'),
          onClick: () => selected.value && openExisting(selected.value.id),
        },
        {
          icon: 'print',
          label: 'Imprimir / salvar PDF',
          disabled: !selected.value || printBusy.value,
          onClick: printPurchase,
        },
      ]
    : []),
  { icon: 'refresh', label: 'Atualizar', onClick: load },
])
const itemActions = computed(() =>
  readOnly.value || automatic.value
    ? []
    : [
        {
          icon: 'delete',
          label: 'Remover item selecionado',
          disabled: busy.value || !selectedItem.value,
          onClick: () => {
            items.value = items.value.filter(
              (item) => item.product_id !== selectedItem.value.product_id,
            )
            selectedItem.value = null
          },
        },
      ],
)
async function loadOptions() {
  optionsLoading.value = true
  formError.value = ''
  try {
    const data = (
      await api.get('/inventory/' + endpoint.value + '-options', {
        params: sectorId.value ? { sector_id: sectorId.value } : {},
      })
    ).data
    options.value = data
    sectorId.value = data.sector_id
  } catch (e: any) {
    options.value = { products: [], sectors: [], suppliers: [] }
    formError.value = e.response?.data?.error || 'Não foi possível carregar os produtos.'
  } finally {
    optionsLoading.value = false
  }
}
async function load() {
  loading.value = true
  selected.value = null
  try {
    rows.value = (await api.get('/inventory/' + endpoint.value)).data
  } catch (e: any) {
    error.value = true
    message.value = e.response?.data?.error || 'Não foi possível carregar os registros.'
  } finally {
    loading.value = false
  }
}
async function openNew(auto: boolean) {
  editingId.value = null
  revision.value = 0
  formStatus.value = 'DRAFT'
  automatic.value = auto
  items.value = []
  selectedItem.value = null
  notes.value = ''
  productId.value = ''
  quantity.value = 1
  sectorId.value = ''
  supplierId.value = null
  supplierNotes.value = ''
  buyerNotes.value = ''
  deliveryEstimate.value = ''
  trackingCode.value = ''
  history.value = []
  requestKey.value = crypto.randomUUID()
  formError.value = ''
  editorOpen.value = true
  await loadOptions()
}
async function openExisting(id: number) {
  formError.value = ''
  try {
    const detail = (await api.get('/inventory/' + endpoint.value + '/' + id)).data
    editingId.value = id
    revision.value = detail.revision || 0
    formStatus.value = detail.status || 'DRAFT'
    detailCreated.value = detail.created_at
    sectorId.value = detail.sector_id
    supplierId.value = detail.supplier_id || null
    notes.value = detail.notes || ''
    supplierNotes.value = detail.supplier_notes || ''
    buyerNotes.value = detail.buyer_notes || ''
    deliveryEstimate.value = detail.delivery_estimate || ''
    trackingCode.value = detail.tracking_code || ''
    history.value = detail.history || []
    items.value = detail.items
    automatic.value = false
    selectedItem.value = null
    editorOpen.value = true
    await loadOptions()
  } catch (e: any) {
    error.value = true
    message.value = e.response?.data?.error || 'Não foi possível abrir o registro.'
  }
}
async function printPurchase() {
  if (!selected.value || printBusy.value) return
  const popup = window.open('', '_blank')
  printBusy.value = true
  try {
    const response = await api.get(`/inventory/purchase-orders/${selected.value.id}/pdf`, {
      responseType: 'arraybuffer',
    })
    const url = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
    if (popup) popup.location.href = url
    else {
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `pedido-de-compra-${selected.value.id}.pdf`
      anchor.click()
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e: any) {
    popup?.close()
    error.value = true
    message.value = e.response?.data?.error || 'Não foi possível gerar o PDF do pedido.'
  } finally {
    printBusy.value = false
  }
}
function addItem() {
  const product = options.value.products.find((p: any) => p.id === Number(productId.value))
  if (!product) return
  if (!Number.isSafeInteger(quantity.value) || quantity.value < 1) {
    formError.value = 'Informe uma quantidade inteira positiva.'
    return
  }
  if (items.value.some((row) => row.product_id === product.id)) {
    formError.value = 'Produto já incluído. Altere sua quantidade na lista.'
    return
  }
  items.value.push({
    id: product.id,
    product_id: product.id,
    code: product.code,
    product_name: product.name,
    quantity: quantity.value,
  })
  productId.value = ''
  quantity.value = 1
  formError.value = ''
}
async function save() {
  if (busy.value || readOnly.value) return
  busy.value = true
  formError.value = ''
  let committed = false
  try {
    const payload = {
      sector_id: Number(sectorId.value),
      supplier_id: supplierId.value,
      notes: notes.value,
      request_key: requestKey.value,
      revision: revision.value,
      items: items.value.map((row) => ({ product_id: row.product_id, quantity: row.quantity })),
    }
    const response = editingId.value
      ? await api.put('/inventory/purchase-orders/' + editingId.value, payload)
      : await api.post(
          '/inventory/' + endpoint.value + (automatic.value ? '/automatic' : ''),
          payload,
        )
    committed = true
    editorOpen.value = false
    error.value = false
    message.value = purchase.value
      ? 'Pedido #' + response.data.id + ' salvo em rascunho. Revise os itens antes de comprar.'
      : 'Retirada #' + response.data.id + ' registrada. Estoque atualizado.'
    const auto = automatic.value
    await load()
    if (auto) await openExisting(response.data.id)
  } catch (e: any) {
    if (committed) {
      editorOpen.value = false
      error.value = true
      message.value =
        'Registro salvo. Atualize a lista para consultar; não é necessário registrar novamente.'
    } else formError.value = e.response?.data?.error || 'Não foi possível salvar.'
  } finally {
    busy.value = false
  }
}
async function sendOrder() {
  if (!editingId.value || busy.value) return
  busy.value = true
  try {
    const saved = await api.put(`/inventory/purchase-orders/${editingId.value}`, {
      sector_id: Number(sectorId.value), supplier_id: supplierId.value, notes: notes.value,
      revision: revision.value,
      items: items.value.map(row => ({ product_id: row.product_id, quantity: row.quantity })),
    })
    await api.post(`/inventory/purchase-orders/${editingId.value}/send`, { revision: saved.data.revision })
    message.value = 'Pedido enviado ao fornecedor.'
    error.value = false
    await load()
    await openExisting(editingId.value)
  } catch (e: any) {
    formError.value = e.response?.data?.error || 'Não foi possível enviar o pedido.'
  } finally { busy.value = false }
}
async function decideOrder(action: 'APPROVE' | 'RETURN') {
  if (!editingId.value || busy.value) return
  busy.value = true
  try {
    await api.post(`/inventory/purchase-orders/${editingId.value}/decision`, {
      revision: revision.value,
      action,
      buyer_notes: buyerNotes.value,
      items: items.value.filter(item => item.supplier_availability === 'SUBSTITUTION_PROPOSED').map(item => ({ id: item.id, decision: item.buyer_decision })),
    })
    message.value = action === 'APPROVE' ? 'Resposta do fornecedor aprovada.' : 'Pedido devolvido ao fornecedor para ajuste.'
    error.value = false
    await load()
    await openExisting(editingId.value)
  } catch (e: any) { formError.value = e.response?.data?.error || 'Não foi possível registrar a decisão.' }
  finally { busy.value = false }
}
async function closeOrder() {
  if (!editingId.value || busy.value) return
  busy.value = true
  try {
    await api.post(`/inventory/purchase-orders/${editingId.value}/close`, { revision: revision.value })
    message.value = 'Pedido fechado. O histórico foi preservado.'
    error.value = false
    await load()
    await openExisting(editingId.value)
  } catch (e: any) { formError.value = e.response?.data?.error || 'Não foi possível fechar o pedido.' }
  finally { busy.value = false }
}
watch(
  () => route.path,
  () => {
    editorOpen.value = false
    message.value = ''
    search.value = ''
    load()
  },
)
onMounted(load)

useFeedback(() => unwrapNoticeValue(message), () => unwrapNoticeValue(error) ? 'error' : 'success')
useFeedback(() => unwrapNoticeValue(formError), () => 'error')
</script>
<style scoped>
.operation-form label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
}
.operation-form .input {
  width: 100%;
  min-width: 0;
}
.automatic-summary,
.automatic-empty {
  border-radius: 0.65rem;
  padding: 0.75rem 0.9rem;
}
.automatic-summary {
  background: #effaf8;
  color: #116466;
}
.automatic-empty {
  background: #fff7ed;
  color: #9a3412;
}
.order-summary { display: grid; gap: 0.75rem; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid #e4e7ec; border-radius: 0.75rem; padding: 0.85rem; }
.order-summary dt { color: #667085; font-size: 0.75rem; }
.order-summary dd { margin-top: 0.2rem; color: #344054; }
@media (max-width: 640px) { .order-summary { grid-template-columns: 1fr; } }
</style>
