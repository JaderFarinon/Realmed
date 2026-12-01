<template>
  <section class="panel mt-4 agenda-settings">
    <h2>Tipos das agendas</h2>
    <p class="help">Defina o tipo de cada agenda para usar o texto correto nas confirmações e lembretes. A seleção só passa a valer depois de salvar.</p>
    <DataList :items="filtered" :columns="columns" :loading="loading" :selectable="false" embedded row-key="scheduleId" empty-text="Nenhuma agenda encontrada.">
      <template #filters><label>Pesquisar agenda<input v-model="search" class="input" type="search" placeholder="Nome da agenda ou unidade" /></label></template>
      <template #cell-modality="{item}">
        <select v-model="item.modality" class="input" :aria-label="'Tipo da agenda ' + item.scheduleName" :disabled="saving===item.scheduleId">
          <option :value="null">Selecione</option><option value="EVALUATION">Avaliação</option><option value="PHYSIOTHERAPY">Fisioterapia</option><option value="PILATES">Pilates</option><option value="AESTHETICS">Estética</option><option value="OTHER">Outro</option>
        </select>
      </template>
      <template #cell-save="{item}"><button type="button" class="btn-secondary" :aria-label="'Salvar tipo da agenda ' + item.scheduleName" :disabled="saving!=='' || !item.modality || !changed(item)" @click="save(item)">{{ saving===item.scheduleId?'Salvando…':'Salvar' }}</button></template>
    </DataList>
  </section>
</template>
<script setup lang="ts">
import {computed,onMounted,ref,watch} from 'vue'
import DataList from '@/components/DataList.vue'
import api from '@/plugins/axios'
import {notify} from '@/composables/useNotifications'
type Agenda={scheduleId:string;scheduleName:string;placeName:string|null;modality:string|null;active:boolean;revision:number}
const emit=defineEmits<{dirty:[value:boolean]}>()
const items=ref<Agenda[]>([]),saved=ref<Record<string,string|null>>({}),loading=ref(true),saving=ref(''),search=ref('')
const columns=[{key:'scheduleName',label:'Agenda'},{key:'placeName',label:'Unidade'},{key:'modality',label:'Tipo'},{key:'save',label:'Salvar',width:'110px'}]
const filtered=computed(()=>items.value.filter(r=>(r.scheduleName+' '+r.placeName).toLowerCase().includes(search.value.toLowerCase())))
const changed=(r:Agenda)=>r.modality!==saved.value[r.scheduleId]
watch(()=>items.value.some(changed),value=>emit('dirty',value),{deep:true})
async function load(){loading.value=true;try{const {data}=await api.get('/whatsapp/settings/agendas');items.value=data.items.map((r:Agenda)=>({...r,modality:r.active?r.modality:null}));saved.value=Object.fromEntries(items.value.map(r=>[r.scheduleId,r.modality]));emit('dirty',false)}catch(e:any){notify(e.response?.data?.error||'Não foi possível consultar as agendas.','error')}finally{loading.value=false}}
async function save(item:Agenda){saving.value=item.scheduleId;try{const {data}=await api.put('/whatsapp/settings/agendas',{items:[{scheduleId:item.scheduleId,modality:item.modality,active:true,revision:item.revision}]});Object.assign(item,data.items[0]);saved.value[item.scheduleId]=item.modality;emit('dirty',items.value.some(changed));notify('Tipo da agenda atualizado.','success')}catch(e:any){notify(e.response?.data?.error||'Não foi possível salvar. A seleção foi mantida.','error')}finally{saving.value=''}}
onMounted(load)
</script>
<style scoped>
.agenda-settings h2{font-size:1rem;font-weight:600}.help{margin:.65rem 0 1rem;color:#667085;font-size:.875rem}.agenda-settings select{min-width:140px}.agenda-settings label{display:grid;gap:.4rem;max-width:360px}
</style>
