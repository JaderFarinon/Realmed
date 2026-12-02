<template>
  <ListDetailDialog open title="Excluir repasse" @close="close">
    <p class="text-sm">
      Excluir <strong>{{ transferLabel(transfer) }}</strong> de {{ transferMonth(transfer.referenceMonth) }}?
      Os registros, cálculos e o histórico deste repasse serão apagados definitivamente.
      Os itens serão liberados para uma nova geração.
    </p>
    <template #footer>
      <button type="button" class="btn-secondary" :disabled="deleting" @click="close">Cancelar</button>
      <button type="button" class="btn-secondary text-red-700" :disabled="deleting" @click="remove">
        {{ deleting ? 'Excluindo…' : 'Excluir repasse' }}
      </button>
    </template>
  </ListDetailDialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'
import { transferError, transferLabel, transferMonth } from '@/utils/financialTransferPeriods'

const props = defineProps<{ transfer: { id: number; referenceMonth: string; revision: number; label?: string | null } }>()
const emit = defineEmits<{ close: []; deleted: [id: number] }>()
const deleting = ref(false)
const { id, revision } = props.transfer

function close() { if (!deleting.value) emit('close') }

async function remove() {
  if (deleting.value) return
  deleting.value = true
  try {
    await api.delete('/financial-transfer-months/' + id, { params: { revision } })
    notify('Repasse excluído. Os itens foram liberados para uma nova geração.', 'success')
    emit('deleted', id)
  } catch (error) {
    notify(transferError(error, 'Não foi possível excluir o repasse.'), 'error')
  } finally {
    deleting.value = false
  }
}
</script>
