<template>
  <form class="panel mt-4 space-y-3" @submit.prevent="save">
    <h2 class="text-base font-semibold">Aviso de interrupção do tratamento</h2>
    <p class="text-sm text-gray-600">Após o cancelamento confirmado pela equipe na Auditoria da Recepção, a Realmed solicita à Omnvye o envio da mensagem final. Até recebermos o webhook, os avisos ficam pendentes de configuração.</p>
    <label class="flex items-center gap-2 text-sm"><input v-model="enabled" type="checkbox" :disabled="loading || saving" /> Ativar envio pelo webhook da Omnvye</label>
    <div class="grid gap-3 md:grid-cols-2">
      <label class="block text-sm">Endereço HTTPS do webhook<input v-model="url" class="input mt-1 w-full" type="url" maxlength="1000" :disabled="loading || saving" placeholder="Fornecido pela Omnvye" /></label>
      <label class="block text-sm">Chave de assinatura<input v-model="secret" class="input mt-1 w-full" type="password" autocomplete="new-password" maxlength="1000" :disabled="loading || saving" :placeholder="secretConfigured ? 'Cadastrada; deixe vazio para manter' : 'Fornecida em conjunto com o parceiro'" /></label>
    </div>
    <p class="text-sm text-gray-600">O retorno HTTP do webhook confirma somente o recebimento pela Omnvye. Envio, entrega e leitura serão atualizados pelos endpoints de retorno e exibidos na auditoria.</p>
    <button type="submit" class="btn-secondary" :disabled="loading || saving || !dirty">{{ saving ? 'Salvando…' : 'Salvar webhook' }}</button>
  </form>
</template>
<script setup lang="ts">
import {computed,onMounted,ref,watch} from 'vue'
import api from '@/plugins/axios'
import {notify} from '@/composables/useNotifications'
const emit=defineEmits<{dirty:[value:boolean]}>()
const enabled=ref(false),url=ref(''),secret=ref(''),secretConfigured=ref(false),revision=ref(0),loading=ref(true),saving=ref(false),saved=ref('')
const snapshot=computed(()=>JSON.stringify([enabled.value,url.value]))
const dirty=computed(()=>Boolean(saved.value&&(snapshot.value!==saved.value||secret.value)))
watch(dirty,value=>emit('dirty',value))
async function load(){try{const {data}=await api.get('/whatsapp/notification-settings');enabled.value=data.enabled;url.value=data.url;secretConfigured.value=data.secretConfigured;revision.value=data.revision;saved.value=snapshot.value}catch(e:any){notify(e.response?.data?.error||'Não foi possível carregar o webhook.','error')}finally{loading.value=false}}
async function save(){saving.value=true;try{const {data}=await api.put('/whatsapp/notification-settings',{enabled:enabled.value,url:url.value,revision:revision.value,...(secret.value?{secret:secret.value}:{})});enabled.value=data.enabled;url.value=data.url;secretConfigured.value=data.secretConfigured;revision.value=data.revision;secret.value='';saved.value=snapshot.value;notify('Webhook atualizado. Os avisos pendentes serão conferidos antes do envio.','success')}catch(e:any){notify(e.response?.data?.error||'Não foi possível salvar. Os dados foram mantidos.','error')}finally{saving.value=false}}
onMounted(load)
</script>
