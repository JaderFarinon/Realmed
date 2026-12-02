<template>
  <template v-if="isAdmin">
    <button ref="trigger" type="button" class="table-action-button relative" :aria-label="`Notificações${unread ? `: ${unread} não lidas` : ''}`" title="Notificações" @click="show = true; refresh()">
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
      <span v-if="unread" class="notification-count">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
    <ListDetailDialog :open="show" :title="request || loadingRequest ? 'Solicitação de ajuste de agenda' : 'Notificações'" @close="close">
      <div v-if="request" class="space-y-3 text-sm">
        <p><strong>{{ request.professionalName }}</strong> · {{ request.scheduleName }}</p>
        <p>{{ request.kind === 'pontual' ? 'Pontual' : 'Definitivo' }} · {{ actions[request.action] }} · {{ physioDate(request.date) }}</p>
        <p v-if="request.days.length">{{ request.days.map(day => weekdays[day]).join(', ') }}</p>
        <p v-if="request.current">Horário atual {{ period(request.current) }}</p>
        <p v-if="request.requested">Horário solicitado {{ period(request.requested) }}</p>
        <p class="whitespace-pre-wrap break-words">{{ request.reason }}</p>
        <p v-if="request.status === 'PENDING' && request.approvalAvailable" class="rounded-lg bg-blue-50 p-3">
          {{ request.automaticBlock ? 'A autorização inicia o planejamento. Se houver agendamentos, o bloqueio aguarda a resolução dos casos.' : 'A autorização registra o pedido para execução manual pela administração.' }}
        </p>
        <p v-else-if="request.plan" class="rounded-lg bg-blue-50 p-3" role="status">
          {{ planLabels[request.plan.status] || 'Planejamento criado' }} · {{ request.plan.resolvedTotal }} de {{ request.plan.impactedTotal }} casos resolvidos.
        </p>
        <p v-else-if="request.status === 'APPROVED_MANUAL'" class="rounded-lg bg-blue-50 p-3" role="status">Pedido autorizado para execução manual.</p>
        <p v-else-if="request.status === 'REJECTED'" class="rounded-lg bg-red-50 p-3 text-red-800" role="status">
          Solicitação negada<span v-if="request.decidedBy"> por {{ request.decidedBy }}</span><span v-if="request.rejectedAt"> em {{ dateTime(request.rejectedAt) }}</span>.
        </p>
        <p v-if="request.warning" class="text-amber-800" role="status">{{ request.warning }}</p>
      </div>
      <p v-else-if="loadingRequest" role="status">Carregando solicitação…</p>
      <p v-else-if="loading && !items.length" role="status">Carregando notificações…</p>
      <p v-else-if="!items.length" class="text-sm text-gray-500">Nenhuma notificação por enquanto.</p>
      <ol v-else class="space-y-3">
        <li v-for="item in items" :key="item.id" class="rounded-xl border p-4" :class="item.read_at ? 'border-gray-200' : 'border-blue-300 bg-blue-50'">
          <div class="flex items-start justify-between gap-3"><h3 class="font-semibold">{{ item.title }}</h3><span v-if="!item.read_at" class="text-xs font-semibold text-blue-700">Nova</span></div>
          <p class="mt-2 text-sm">{{ item.message }}</p>
          <p class="mt-2 text-xs text-gray-500">{{ dateTime(item.created_at) }}</p>
          <button v-if="item.schedule_request_id" type="button" class="btn-primary mt-3" @click="openRequest(item)">Ver solicitação</button>
          <button v-else-if="!item.read_at" type="button" class="btn-secondary mt-3" :disabled="marking === item.id" @click="markRead(item)">Marcar como lida</button>
        </li>
      </ol>
      <template #footer>
        <button v-if="request" type="button" class="btn-secondary" :disabled="Boolean(deciding)" @click="request = null">Ver notificações</button>
        <button v-else-if="!loadingRequest && hasMore" type="button" class="btn-secondary" :disabled="loading" @click="loadMore">Mais notificações</button>
        <button type="button" class="btn-secondary" :disabled="Boolean(deciding)" @click="close">Fechar</button>
        <button v-if="request?.status === 'PENDING'" type="button" class="btn-secondary text-red-700" :disabled="Boolean(deciding)" @click="rejectRequest">{{ deciding === 'reject' ? 'Negando…' : 'Negar ajuste' }}</button>
        <button v-if="request?.status === 'PENDING' && request.approvalAvailable" type="button" class="btn-primary" :disabled="Boolean(deciding)" @click="approveRequest">{{ deciding === 'approve' ? 'Autorizando…' : 'Autorizar ajuste' }}</button>
        <RouterLink v-if="request?.plan" :to="{ path: '/atendimento-whatsapp', query: { tab: 'blocks' } }" class="btn-primary" @click="close">Abrir bloqueios de agenda</RouterLink>
      </template>
    </ListDetailDialog>
  </template>
</template>
<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import api from '@/plugins/axios'
import {useAuthUser} from '@/composables/useAuthUser'
import {notify} from '@/composables/useNotifications'
import {apiCooldownRemaining} from '@/utils/apiCooldown'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import {physioDate} from '@/utils/physioAgenda'
type Item={id:number;title:string;message:string;created_at:string;read_at:string|null;schedule_request_id?:number|null}
type Period={start:string;end:string;nextDay:boolean}
type ScheduleRequest={id:number;professionalName:string;scheduleName:string;kind:string;action:string;date:string;days:number[];current:Period|null;requested:Period|null;reason:string;status:string;approvalAvailable:boolean;automaticBlock:boolean;approvedAt?:string|null;rejectedAt?:string|null;decidedBy?:string|null;warning?:string;plan?:{status:string;resolvedTotal:number;impactedTotal:number}|null}
const actions:Record<string,string>={alterar:'Alterar horário',adicionar:'Adicionar horário',bloquear:'Bloquear horário'}
const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
const planLabels:Record<string,string>={AWAITING_PATIENTS:'Aguardando resolução dos pacientes',READY_TO_BLOCK:'Pronto para bloquear',BLOCKED:'Bloqueio confirmado no Stenci',RELEASED:'Bloqueio removido'}
const period=(value:Period)=>`${value.start} – ${value.end}${value.nextDay?' (+1 dia)':''}`
const {authUser}=useAuthUser(),isAdmin=computed(()=>['admin','masteradmin'].includes(authUser.value?.role||''))
const trigger=ref<HTMLButtonElement>(),show=ref(false),loading=ref(false),items=ref<Item[]>([]),unread=ref(0),hasMore=ref(false),marking=ref<number|null>(null)
const request=ref<ScheduleRequest|null>(null),loadingRequest=ref(false),deciding=ref<''|'approve'|'reject'>('')
let requestGeneration=0
let latest:number|null=null,disposed=false,timer:ReturnType<typeof setInterval>|undefined,generation=0
const dateTime=(value:string)=>new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})
async function refresh(before?:number){
  if(disposed||!isAdmin.value||loading.value||apiCooldownRemaining())return
  const version=generation;loading.value=true
  try{
    const {data}=await api.get('/notifications',{params:before?{before}:undefined})
    if(disposed||version!==generation)return
    const incoming:Item[]=Array.isArray(data.items)?data.items:[]
    if(!before){
      if(latest!==null&&incoming[0]?.id>latest&&!incoming[0].read_at)notify(incoming[0].message,'info')
      latest=incoming[0]?.id||latest||0
    }
    items.value=before?[...items.value,...incoming]:incoming;unread.value=Number(data.unread)||0;hasMore.value=Boolean(data.hasMore)
  }catch{if(show.value)notify('Não foi possível carregar as notificações. Tente novamente.','error')}
  finally{loading.value=false}
}
async function loadMore(){await refresh(items.value[items.value.length-1]?.id)}
async function markRead(item:Item){
  if(marking.value)return
  marking.value=item.id
  try{await api.post(`/notifications/${item.id}/read`);item.read_at=new Date().toISOString();unread.value=Math.max(0,unread.value-1)}
  catch{notify('Não foi possível marcar a notificação como lida.','error')}
  finally{marking.value=null}
}
function close(){
  if(deciding.value)return
  requestGeneration++
  loadingRequest.value=false
  request.value=null
  show.value=false
}
async function openRequest(item:Item){
  if(!item.schedule_request_id||loadingRequest.value)return
  const version=++requestGeneration
  loadingRequest.value=true
  try{
    const {data}=await api.get<ScheduleRequest>(`/notifications/schedule-requests/${item.schedule_request_id}`)
    if(version!==requestGeneration||!show.value)return
    request.value=data
    if(!item.read_at)void markRead(item)
  }catch(error:any){
    if(version===requestGeneration)notify(error.response?.data?.error||'Não foi possível abrir a solicitação.','error')
  }finally{if(version===requestGeneration)loadingRequest.value=false}
}
async function approveRequest(){
  if(request.value?.status!=='PENDING'||!request.value.approvalAvailable||deciding.value)return
  const version=requestGeneration
  deciding.value='approve'
  try{
    const {data}=await api.post<ScheduleRequest>(`/notifications/schedule-requests/${request.value.id}/approve`,{confirmed:true},{timeout:120000})
    if(version===requestGeneration)request.value=data
  }catch(error:any){
    if(version===requestGeneration)notify(error.response?.data?.error||'Não foi possível confirmar a autorização.','error')
  }finally{deciding.value=''}
}
async function rejectRequest(){
  if(request.value?.status!=='PENDING'||deciding.value)return
  const version=requestGeneration
  deciding.value='reject'
  try{
    const {data}=await api.post<ScheduleRequest>(`/notifications/schedule-requests/${request.value.id}/reject`,{confirmed:true})
    if(version===requestGeneration){
      request.value=data
      if(data.status==='REJECTED') notify('Solicitação de ajuste negada.','success')
      else notify('A solicitação já tem uma decisão registrada.','info')
    }
  }catch(error:any){
    if(version===requestGeneration)notify(error.response?.data?.error||'Não foi possível negar a solicitação.','error')
  }finally{deciding.value=''}
}
function check(){if(!document.hidden&&!show.value)void refresh()}
watch(()=>authUser.value?.id,()=>{generation++;requestGeneration++;request.value=null;loadingRequest.value=false;latest=null;items.value=[];unread.value=0;show.value=false;void refresh()},{immediate:true})
watch(show,value=>{if(!value)trigger.value?.focus()})
onMounted(()=>{timer=setInterval(check,30000);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check)})
onBeforeUnmount(()=>{disposed=true;clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check)})
</script>
<style scoped>
.notification-count{position:absolute;top:-7px;right:-7px;min-width:19px;padding:2px 4px;border-radius:10px;background:#b42318;color:white;font-size:10px;font-weight:700;line-height:15px;text-align:center}
</style>
