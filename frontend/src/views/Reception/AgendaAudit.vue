<template>
  <PageShell title="Auditoria da Agenda" subtitle="Pendências dos pacientes com horário ativo no Stenci" list>
    <div v-if="data" class="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <p v-if="data.period?.custom" :class="data.period.complete ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-800'" role="status">
        Período de {{ formatDay(data.period.from) }} a {{ formatDay(data.period.to) }}
        <span v-if="!data.period.complete"> · {{ data.period.coveredDays }}/{{ data.period.days }} dias com coleta</span>
      </p>
      <p v-else-if="data.coverage.complete" class="font-semibold text-emerald-700">
        Agenda conferida de {{ formatDay(data.coverage.today) }} a {{ formatDay(data.coverage.through) }}
      </p>
      <p v-else class="font-semibold text-amber-800" role="status">
        Cobertura parcial. Agenda futura {{ data.coverage.futureCovered }}/{{ data.coverage.futureDays }} dias · histórico {{ data.coverage.historyCovered }}/{{ data.coverage.historicalDays }} dias.
      </p>
      <span>{{ data.patients }} pacientes no recorte</span>
      <span>{{ data.configuration.minimum }} faltas consecutivas · {{ data.configuration.waitingHours }} h sem resposta</span>
      <RouterLink v-if="isAdmin" to="/configuracoes/whatsapp" class="link">Configurar faltas</RouterLink>
    </div>
    <DataList
      :selected="selected"
      :items="visible"
      :columns="isAppointments ? appointmentColumns : activeTab === 'FINALIZED' ? finalizedColumns : columns"
      :actions="actions"
      :loading="loading || (hasPagedRows && appointmentLoading)"
      :empty-text="emptyText"
      :layout-key="activeTab"
      selection-key="patientName"
      row-key="key"
      bounded
      v-bind="hasPagedRows ? { serverTotal: appointmentTotal, page: appointmentPage, selectable: !isAppointments || canEdit }
         : activeTab === 'AUTOMATIC' ? { selectable: true } : {}"
      @update:selected="selectRow"
      @update:page="changeAppointmentPage"
      @update:page-size="changeAppointmentPageSize"
    >
      <template #tabs>
        <div class="flex flex-wrap items-center justify-between gap-2">
        <nav class="flex min-w-0 gap-2 overflow-x-auto pb-1" aria-label="Filas da auditoria">
          <button
            v-for="tab in tabs" :key="tab.key" type="button"
            :aria-pressed="activeTab === tab.key"
            class="shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold"
            :class="activeTab === tab.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-200 bg-white text-gray-700'"
            @click="selectTab(tab.key)"
          >
            {{ tab.label }}<span v-if="!isPagedTab(tab.key) || (tab.key === activeTab && appointmentLoaded)"> ({{ count(tab.key) }})</span>
          </button>
        </nav>
        </div>
        <p v-if="activeTab === 'FINALIZED'" class="mt-2 text-sm text-gray-600">Pendências dos atendimentos finalizados nos dias com coleta. Use o filtro para consultar datas anteriores.</p>
        <div v-if="activeTab === 'AUTOMATIC'" class="mt-2 border-t border-gray-100 pt-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <p class="text-sm text-gray-600" role="status">
                <template v-if="batch?.status === 'PREPARING'">Validando {{ batch.prepared }} de {{ batch.total }} séries no Stenci…</template>
                <template v-else-if="batch?.status === 'PENDING'">Validando e corrigindo · {{ batch.prepared }} de {{ batch.total }} séries conferidas.</template>
                <template v-else-if="batchPreparing">Preparando conferência…</template>
                <template v-else-if="batchInPeriod && batch?.status === 'CANCELED'">Validação cancelada · {{ batch.prepared }} de {{ batch.total }} séries conferidas.</template>
                <template v-else-if="batchInPeriod && batch?.status === 'EMPTY'">Nenhuma série corrigida. Veja os motivos no resultado.</template>
                <template v-else-if="selected?.automaticIssue"><template v-if="!selected.action">Correção bloqueada. </template>{{ selected.automaticIssue }}</template>
                <template v-else>Selecione uma série para ver o resumo ou corrigir.</template>
              </p>
            <button v-if="batch" class="table-action-button" type="button" title="Ver log da validação"
              aria-label="Ver log da validação" aria-haspopup="dialog" @click="validationOpen = true">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6m-6 4h6m-6 4h4" />
              </svg>
            </button>
            </div>
            <div v-if="canEdit" class="flex flex-wrap gap-2">
              <button v-if="canOpenBatch" type="button" class="btn-secondary" :disabled="batchBusy" @click="openBatch()">
                {{ batchButtonLabel }}
              </button>
              <button type="button" class="btn-secondary" :disabled="loading || correctionBusy || !data?.applicationEnabled || !selected?.anchorId"
                @click="correctSeries(selected?.anchorId)">Corrigir</button>
              <button type="button" class="btn-primary shrink-0" :disabled="loading || correctionBusy || !data?.applicationEnabled || !correctableRows.length"
                @click="prepareBatch()">Corrigir todos</button>
            </div>
          </div>
          <p v-if="batchError && !batchOpen" class="mt-2 text-sm text-red-700" role="alert">{{ batchError }}</p>
        </div>
      </template>
      <template #filters>
        <div class="list-filter-grid">
          <label class="filter-search">Paciente ou agenda
            <input v-model="search" class="input" type="search" maxlength="180" placeholder="Pesquisar paciente ou agenda" @input="appointmentSearchChanged" />
          </label>
          <label>Data inicial
            <input v-model="dateFrom" class="input" type="date" :min="data?.period?.earliest" :max="data?.period?.defaults.to"
              @keyup.enter="applyDates" />
          </label>
          <label>Data final
            <input v-model="dateTo" class="input" type="date" :min="dateFrom || data?.period?.earliest" :max="data?.period?.defaults.to"
              @keyup.enter="applyDates" />
          </label>
          <button type="button" class="btn-primary" :disabled="loading || !dateFrom || !dateTo" @click="applyDates">Aplicar período</button>
          <button type="button" class="btn-secondary" :disabled="loading" @click="resetDates">Usar período padrão</button>
          <p v-if="periodError" role="alert" class="col-span-full text-sm text-red-700">{{ periodError }}</p>
        </div>
      </template>
      <template #cell-detail="{ item }">
        <span>{{ item.type === 'APPOINTMENT' ? statusLabel(item.detail) : item.detail }}</span>
        <p v-if="isAppointments && item.action === 'STATUS' && canEdit" class="mt-1 text-xs text-brand-700">Clique para corrigir o status</p>
        <p v-if="item.balance" class="mt-1 text-xs text-gray-500">
          {{ item.balance.finished }} realizadas · {{ item.balance.reserved }} reservadas · meta {{ item.balance.target }}
        </p>
        <p v-if="item.automaticIssue" class="mt-1 text-xs text-amber-800">{{ item.automaticIssue }}</p>
        <p v-if="item.automaticPlan" class="mt-1 text-xs text-gray-500">
          {{ item.automaticPlan.markMissed.length }} a marcar como falta · {{ item.automaticPlan.replacements }} reposições no fim da série
        </p>
      </template>
      <template #cell-agenda="{ item }">
        {{ item.row.scheduleName || 'Agenda sem nome' }}
        <p class="mt-1 text-xs text-gray-500">{{ formatTime(item.row.startAt) }}</p>
      </template>
      <template #cell-contact="{ item }">
        <template v-if="item.contact">
          {{ item.contact.sentAt ? formatTime(item.contact.sentAt) : 'Sem envio registrado' }}
          <p v-if="item.contact.choice" class="mt-1 text-xs text-gray-500">{{ responses[item.contact.choice] }}</p>
          <p v-if="item.contact.readAt || item.contact.deliveredAt" class="mt-1 text-xs text-gray-500">{{ item.contact.readAt ? 'Lido · ' + formatTime(item.contact.readAt) : 'Entregue · ' + formatTime(item.contact.deliveredAt!) }}</p>
          <p v-if="item.contact.notification" class="mt-1 text-xs text-gray-500">Aviso final: {{ notificationLabel(item.contact.notification.status) }}</p>
        </template>
        <span v-else>—</span>
      </template>
    </DataList>

    <ListDetailDialog :open="Boolean(detail)" :title="proposal ? 'Proposta de correção' : detail?.action === 'STATUS' ? 'Corrigir status do atendimento' : detail?.anchorId ? 'Detalhes da agenda' : 'Conferir pendência'" wide @close="close">
      <div v-if="detail" class="space-y-4">
        <div>
          <h3 class="text-lg font-semibold text-gray-900">{{ detail.patientName }}</h3>
          <p v-if="detail.anchorId" class="text-sm text-gray-600">{{ detail.row.scheduleName }}<span v-if="seriesReview?.insuranceName"> · {{ seriesReview.insuranceName }}</span></p>
          <p v-if="!detail.finalized && (!detail.balance || proposal || !detail.anchorId)" class="text-sm text-gray-600">{{ detail.detail }}</p>
        </div>
        <section v-if="detail.finalized" class="space-y-2 text-sm">
          <p>{{ formatTime(detail.row.startAt) }} · {{ detail.row.scheduleName || 'Agenda sem nome' }}<span v-if="detail.finalized.insuranceName"> · {{ detail.finalized.insuranceName }}</span></p>
          <h4 class="font-semibold">Pendências encontradas</h4>
          <ul class="list-disc pl-5"><li v-for="issue in detail.finalized.issues" :key="issue">{{ issue }}</li></ul>
          <p v-if="detail.finalized.recordedCodes.length">Códigos registrados: {{ detail.finalized.recordedCodes.join(', ') }}</p>
          <p v-if="detail.finalized.invalidCodes.length" class="text-amber-900">Fora dos códigos ativos em Cadastros → Convênios: {{ detail.finalized.invalidCodes.join(', ') }}</p>
          <p v-if="detail.finalized.issues.includes('Registro da evolução não confirmado')" class="text-gray-600">Confira a evolução no Stenci. O Realmed não encontrou um registro ligado a este atendimento.</p>
        </section>
        <template v-if="detail.anchorId && !proposal">
          <dl v-if="detail.balance" class="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Saldo de sessões">
            <div class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
              <dt class="text-xs font-medium text-gray-600">Meta de sessões</dt>
              <dd class="text-xl font-semibold text-gray-900">{{ detail.balance.target }}</dd>
            </div>
            <div class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
              <dt class="text-xs font-medium">Realizadas</dt>
              <dd class="text-xl font-semibold">{{ detail.balance.finished }}</dd>
            </div>
            <div class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900">
              <dt class="text-xs font-medium">Reservadas</dt>
              <dd class="text-xl font-semibold">{{ detail.balance.reserved }}</dd>
            </div>
            <div class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-900">
              <dt class="text-xs font-medium">{{ detail.balance.excess ? 'Excedentes' : 'A repor' }}</dt>
              <dd class="text-xl font-semibold">{{ detail.balance.excess || detail.balance.deficit }}</dd>
            </div>
          </dl>
          <div class="grid gap-3 sm:grid-cols-2">
            <section v-if="detailProblems.length" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-900">
              <h4 class="font-semibold">Problemas encontrados</h4>
              <ul class="mt-1 list-disc space-y-1 pl-4">
                <li v-for="problem in detailProblems" :key="problem">{{ problem }}</li>
              </ul>
            </section>
            <section class="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm text-gray-900" :class="{ 'sm:col-span-2': !detailProblems.length }">
              <h4 class="font-semibold">{{ detail.type === 'AUTOMATIC' ? 'Plano de correção' : 'Sugestão de correção' }}</h4>
              <p class="mt-1">{{ correctionSuggestion }}</p>
              <template v-if="detail.automaticPlan">
                <p class="mt-1">Avaliação concluída em {{ formatTime(detail.automaticPlan.evaluationAt) }} · {{ detail.automaticPlan.unfinishedDays }} {{ detail.automaticPlan.unfinishedDays === 1 ? 'dia não finalizado' : 'dias não finalizados' }} por falta ou remarcação.</p>
                <p v-if="detail.automaticPlan.markMissed.length" class="mt-1">Marcar como falta: {{ detail.automaticPlan.markMissed.map(formatTime).join(', ') }}.</p>
                <p v-if="!automaticReview && detail.automaticPlan.projected.length" class="mt-1">Datas estimadas pelo padrão da série: {{ detail.automaticPlan.projected.map(formatTime).join(', ') }}. A disponibilidade será conferida no Stenci.</p>
              </template>
              <p v-if="automaticReview?.rows?.length" class="mt-1">Vagas normais encontradas: {{ automaticReview.rows.map(row => formatTime(row.startAt)).join(', ') }}.</p>
              <p v-if="automaticReview?.fitIns?.length" class="mt-1 text-amber-900">Possíveis encaixes para conferir: {{ automaticReview.fitIns.map(row => formatTime(row.startDate)).join(', ') }}.</p>
            </section>
          </div>
          <p v-if="reviewNotice" role="status" class="text-sm text-brand-800">{{ reviewNotice }}</p>
          <section aria-label="Sessões da série" class="space-y-2">
            <div class="flex flex-wrap items-baseline gap-x-3">
              <h4 class="text-sm font-semibold text-gray-900">{{ seriesReview?.seriesKnown === false ? 'Atendimento selecionado' : 'Sessões da série' }}</h4>
              <span v-if="seriesReview?.seriesKnown && !seriesReview.complete" class="text-xs font-medium text-red-800">Série incompleta na coleta</span>
            </div>
            <p v-if="seriesLoading" class="text-sm text-gray-600" role="status">Carregando sessões…</p>
            <div v-else-if="seriesError" class="flex flex-wrap items-center gap-2 text-sm text-red-800">
              <p role="alert">{{ seriesError }}</p>
              <button type="button" class="btn-secondary" @click="loadSeries">Consultar novamente</button>
            </div>
            <div v-else-if="seriesReview" class="overflow-hidden rounded-lg border border-gray-200">
              <table class="w-full text-left text-sm">
                <thead class="bg-gray-50 text-xs text-gray-600">
                  <tr><th scope="col" class="px-3 py-2">Atendimento</th><th scope="col" class="px-3 py-2">Data e horário</th><th scope="col" class="px-3 py-2">Situação no Stenci</th></tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                  <tr v-for="session in seriesReview.items" :key="session.id" :class="session.selected ? 'bg-brand-50/60' : ''">
                    <td class="px-3 py-2">
                      <span class="font-medium">{{ session.evaluation ? 'Avaliação' : session.position ? `Sessão ${session.position}` : 'Atendimento' }}</span>
                      <span v-if="session.scheduleName" class="block text-xs text-gray-600">{{ session.scheduleName }}</span>
                    </td>
                    <td class="px-3 py-2">{{ formatTime(session.startAt) }}</td>
                    <td class="px-3 py-2">
                      <span class="inline-block rounded-md px-2 py-0.5 text-xs font-medium" :class="sessionTone(session)">{{ statusLabel(session.status) }}</span>
                      <span v-if="session.provisionalMiss" class="mt-1 block text-xs text-red-800">Conta como falta</span>
                      <span v-else-if="session.overdue" class="mt-1 block text-xs text-red-800">Situação vencida</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>
        <div v-if="detail.contact" class="space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
          <p>{{ detail.contact.sentAt ? 'Primeiro envio em ' + formatTime(detail.contact.sentAt) : 'Nenhum envio registrado para esta sequência.' }}</p>
          <p v-if="detail.contact.lastSentAt && detail.contact.lastSentAt !== detail.contact.sentAt">Último envio em {{ formatTime(detail.contact.lastSentAt) }}</p>
          <p v-if="detail.contact.choice">{{ responses[detail.contact.choice] }}<span v-if="detail.contact.respondedAt"> · {{ formatTime(detail.contact.respondedAt) }}</span></p>
          <p v-if="detail.contact.responseText" class="whitespace-pre-wrap">Resposta: {{ detail.contact.responseText }}</p>
          <p v-if="detail.contact.eligibleAt && !detail.contact.canCancel">Prazo sem resposta até {{ formatTime(detail.contact.eligibleAt) }}</p>
          <p v-if="detail.misses?.length">Faltas em {{ detail.misses.map(row => formatDay(row.date)).join(', ') }}</p>
          <details v-if="detail.future?.length">
            <summary class="cursor-pointer font-medium">Horários reservados ({{ detail.future.length }})</summary>
            <ul class="mt-2 space-y-1">
              <li v-for="row in detail.future" :key="row.id">{{ formatTime(row.startAt) }} · {{ row.scheduleName }}</li>
            </ul>
          </details>
          <details v-if="detail.contact.timeline?.length">
            <summary class="cursor-pointer font-medium">Histórico do contato ({{ detail.contact.timeline.length }})</summary>
            <ul class="mt-2 divide-y" aria-label="Histórico de contato com o paciente">
              <li v-for="(event,index) in detail.contact.timeline" :key="index" class="py-2">
                {{ formatTime(event.occurredAt) }} · {{ eventLabels[event.event] || event.event }}<span v-if="event.choice"> · {{ responses[event.choice] }}</span>
                <p v-if="event.text" class="whitespace-pre-wrap text-gray-600">{{ event.text }}</p>
                <p v-if="event.errorCode" class="text-red-700">Falha: {{ event.errorCode }}</p>
              </li>
            </ul>
          </details>
          <div v-if="detail.contact.notification" class="mt-3 space-y-1 border-t pt-3">
            <p class="font-medium">Aviso de interrupção · {{ notificationLabel(detail.contact.notification.status) }}</p>
            <p class="whitespace-pre-wrap">{{ detail.contact.notification.message }}</p>
            <p v-if="detail.contact.notification.acceptedAt">Recebido pela Omnvye em {{ formatTime(detail.contact.notification.acceptedAt) }}. O recebimento pelo parceiro não comprova entrega ao paciente.</p>
            <p v-if="detail.contact.notification.sentAt">Enviado em {{ formatTime(detail.contact.notification.sentAt) }}</p>
            <p v-if="detail.contact.notification.deliveredAt">Entregue em {{ formatTime(detail.contact.notification.deliveredAt) }}</p>
            <p v-if="detail.contact.notification.readAt">Lido em {{ formatTime(detail.contact.notification.readAt) }}</p>
            <p v-if="detail.contact.notification.errorCode" class="text-amber-800">{{ detail.contact.notification.errorCode === 'WEBHOOK_NOT_CONFIGURED' ? 'Aguardando o endereço e a chave do webhook da Omnvye.' : 'Requer conferência: ' + detail.contact.notification.errorCode }}</p>
            <button v-if="canEdit && ['RETRY','FAILED','NEEDS_REVIEW'].includes(detail.contact.notification.status)" type="button" class="btn-secondary" @click="retrying=true">Tentar enviar novamente</button>
          </div>
        </div>
        <details v-if="['BALANCE', 'REVIEW'].includes(detail.type) && !proposal" :open="Boolean(detail.balance?.stale)" class="space-y-2 rounded-lg border border-gray-200 px-3 py-2">
          <summary class="cursor-pointer text-sm font-semibold">Atendimentos anteriores e ajustes de situação</summary>
          <p v-if="detail.balance?.inferredMisses" class="text-sm text-gray-600">
            Horários de dias anteriores ainda agendados ou confirmados, sem chegada registrada, contam como faltas na Auditoria.
          </p>
          <p v-if="historyError" role="alert" class="text-sm text-red-700">{{ historyError }}</p>
          <button v-if="historyError" type="button" class="btn-secondary" @click="loadHistory">Consultar novamente</button>
          <DataList v-else :items="history" :columns="historyColumns" :loading="historyLoading"
            embedded :selectable="canEdit" @update:selected="focusHistoryStatus" empty-text="Nenhum atendimento anterior encontrado.">
            <template #cell-startAt="{ item }">
              {{ formatTime(item.startAt) }}
              <p v-if="item.sameSeries" class="mt-1 text-xs text-gray-500">Série em análise</p>
            </template>
            <template #cell-status="{ item }">
              {{ statusLabel(item.status) }}
              <p v-if="item.provisionalMiss" class="mt-1 text-xs text-amber-800">Conta como falta</p>
            </template>
            <template #cell-adjust="{ item }">
              <template v-if="item.editable && historyEdits[item.id]">
                <select v-model="historyEdits[item.id].status" class="input"
                  :id="'reception-history-status-' + item.id"
                  :aria-label="'Nova situação para ' + formatTime(item.startAt)" :disabled="proposing"
                  @change="historyEdits[item.id].destinationId = ''">
                  <option value="">Manter situação</option>
                  <option value="finished">Finalizado (atendimento conferido)</option>
                  <option v-if="!item.arrived" value="missed">Falta</option>
                  <option v-if="item.destinations.length" value="rescheduled">Remarcado</option>
                  <option value="patient_canceled">Cancelado pelo paciente</option>
                  <option value="professional_canceled">Cancelado pela clínica</option>
                </select>
                <select v-if="historyEdits[item.id].status === 'rescheduled'" v-model="historyEdits[item.id].destinationId"
                  class="input mt-2" :aria-label="'Horário que substitui ' + formatTime(item.startAt)" :disabled="proposing">
                  <option value="">Selecione a substituição</option>
                  <option v-for="row in item.destinations" :key="row.id" :value="row.id">{{ formatTime(row.startAt) }}</option>
                </select>
              </template>
              <span v-else>—</span>
            </template>
          </DataList>
          <label v-if="statusEdits.length" class="block text-sm font-medium">
            Motivo das alterações de status
            <textarea v-model="historyReason" class="input mt-1" rows="2" maxlength="400" :disabled="proposing" />
          </label>
          <p v-if="statusEdits.length > 12" class="text-sm text-amber-800">Revise até 12 alterações de status por proposta.</p>
        </details>
        <div v-if="proposal" class="space-y-3">
          <p v-if="proposal.target" class="text-sm">
            Meta de {{ proposal.target }} sessões<span v-if="proposal.finished != null"> · {{ proposal.finished }} realizadas · {{ proposal.reserved }} reservadas</span>
          </p>
          <p v-if="proposal.guide" class="text-sm">Vincular todos os agendamentos abaixo à Guia {{ proposal.guide.number }} (ciclo {{ proposal.guide.id }}).</p>
          <p v-if="proposal.reason" class="text-sm">Motivo informado · {{ proposal.reason }}</p>
          <p v-if="proposal.action === 'CANCEL' && proposal.withoutPatientConfirmation" role="alert" class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>Tem certeza?</strong> O paciente ainda não confirmou que quer interromper o tratamento. Se você aceitar, a clínica cancelará os horários abaixo.
            <span v-if="!proposal.notification"> O sistema não enviará um aviso automático neste caso.</span>
          </p>
          <p v-if="proposal.destination" class="text-sm">Horário que substitui o anterior · {{ formatTime(proposal.destination.startAt) }}</p>
          <ul class="divide-y rounded-lg border p-3 text-sm" aria-label="Alterações propostas">
            <li v-for="row in proposal.rows" :key="row.id" class="py-2">
              <span class="font-medium">{{ formatTime(row.startAt) }}</span>
              <span v-if="row.scheduleName"> · {{ row.scheduleName }}</span>
              <span v-if="row.professionalName && row.professionalName !== row.scheduleName"> · {{ row.professionalName }}</span>
              <p v-if="proposal.action !== 'GUIDE'" class="text-gray-600">{{ row.before ? statusLabel(row.before) + ' → ' : 'Novo horário · ' }}{{ statusLabel(row.after) }}</p>
              <p v-if="row.replacementAt" class="text-xs text-gray-500">Horário substituto · {{ formatTime(row.replacementAt) }}</p>
            </li>
          </ul>
          <p v-if="proposal.remaining" class="text-sm">Ainda restarão {{ proposal.remaining }} reposições para uma nova proposta.</p>
          <p v-if="proposal.action === 'REPLACE'" class="text-sm text-gray-600">As vagas serão conferidas novamente ao aplicar a proposta.</p>
          <p v-if="proposal.preservesExpenses" class="text-sm text-gray-600">A proposta preserva todos os procedimentos da sessão, com suas quantidades e valores.</p>
          <p v-if="proposal.preservesPastStatuses" class="text-sm text-gray-600">Esta proposta mantém os status dos horários anteriores no Stenci.</p>
          <div v-if="proposal.notification" class="space-y-2 rounded-lg border p-3 text-sm">
            <p class="font-medium">Mensagem após a interrupção</p>
            <p>{{ proposal.notification.message }}</p>
            <p v-if="!proposal.notification.configuration.enabled" class="text-amber-800">O webhook ainda não está ativo. Após concluir o cancelamento, o aviso ficará pendente de configuração, sem ser marcado como enviado.</p>
          </div>
          <label class="flex gap-2 text-sm">
            <input v-model="accepted" type="checkbox" :disabled="applying" class="mt-1" />
            {{ acceptanceText }}
          </label>
        </div>
        <div v-else-if="detail.action && canEdit" class="space-y-3">
          <label v-if="detail.action === 'REPLACE' && detail.needsContinuity" class="flex gap-2 text-sm">
            <input v-model="continueTreatment" type="checkbox" :disabled="proposing" class="mt-1" />
            Confirmei que o paciente vai continuar o tratamento.
          </label>
          <label v-if="detail.action === 'STATUS'" class="block text-sm font-medium">
            Situação conferida
            <select v-model="status" class="input mt-1">
              <option value="">Selecione</option>
              <option value="finished">Finalizado (atendimento conferido)</option>
              <option v-if="!detail.row.arrived" value="missed">Falta</option>
              <option v-if="statusDestinations.length" value="rescheduled">Remarcado</option>
              <option value="patient_canceled">Cancelado pelo paciente</option>
              <option value="professional_canceled">Cancelado pela clínica</option>
            </select>
          </label>
          <label v-if="status === 'rescheduled'" class="block text-sm font-medium">
            Agendamento que já substitui este horário
            <select v-model="destinationId" class="input mt-1">
              <option value="">Selecione</option>
              <option v-for="row in statusDestinations" :key="row.id" :value="row.id">{{ formatTime(row.startAt) }} · {{ row.scheduleName }}</option>
            </select>
          </label>
          <label v-if="detail.action === 'GUIDE'" class="block text-sm font-medium">
            Guia Realmed a que toda a série pertence
            <select v-model="guideId" class="input mt-1">
              <option value="">Selecione</option>
              <option v-for="guide in detail.candidates" :key="guide.id" :value="String(guide.id)">
                Guia {{ guide.number }} · ciclo {{ guide.id }} · {{ guide.date ? formatDay(guide.date) : 'Sem data' }} · {{ guide.authorizedSessions ?? '10 (padrão)' }} sessões
              </option>
            </select>
          </label>
          <label v-if="detail.action !== 'REPLACE'" class="block text-sm font-medium">
            Motivo da correção
            <textarea v-model="reason" class="input mt-1" rows="2" maxlength="400" />
          </label>
        </div>
        <p v-else-if="detail.type === 'ABSENCE' && !detail.action" class="text-sm text-gray-600">
          {{ detail.contact?.choice === 'CONTINUE_TREATMENT' ? 'O paciente informou que quer continuar o tratamento.' : 'Confira a série no Stenci antes de cancelar os horários.' }}
        </p>
        <p v-if="dialogError" role="alert" class="text-sm text-red-700">{{ dialogError }}</p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" :disabled="applying" @click="close">{{ proposal ? 'Cancelar' : 'Fechar' }}</button>
        <button v-if="proposal" type="button" class="btn-primary" :disabled="!accepted || applying || proposalInvalid || !data?.applicationEnabled" @click="apply">
          {{ applying ? 'Aplicando…' : 'Aceitar e aplicar' }}
        </button>
        <template v-else-if="canEdit">
          <button v-if="statusEdits.length" type="button" class="btn-primary" :disabled="!canProposeHistory || proposing" @click="preview('STATUS_BATCH')">
            {{ proposing ? 'Consultando Stenci…' : 'Revisar mudanças de status' }}
          </button>
          <button v-if="detail?.type === 'AUTOMATIC' && detail.anchorId" type="button" class="btn-primary"
            :disabled="correctionBusy || seriesLoading || automaticReview?.candidate === false || !data?.applicationEnabled"
            @click="correctSeries(detail.anchorId)">Corrigir</button>
          <button v-else-if="detail?.action && detail.type !== 'AUTOMATIC'" type="button" class="btn-primary" :disabled="!canPropose || proposing || Boolean(statusEdits.length)" @click="preview()">
            {{ proposing ? 'Consultando Stenci…' : detail.action === 'REPLACE' ? 'Propor reposições' : 'Ver proposta' }}
          </button>
        </template>
      </template>
    </ListDetailDialog>
    <ListDetailDialog :open="validationOpen" title="Log da validação" wide @close="validationOpen = false">
      <div v-if="batch" class="space-y-4 text-sm">
        <p class="text-gray-700">{{ batch.prepared }} de {{ batch.total }} séries conferidas · {{ validationIncluded }} na proposta · {{ validationEntries.length - validationIncluded }} fora da proposta</p>
        <div v-if="validationCurrent" class="rounded-lg border border-brand-200 bg-brand-50 p-3">
          <p class="font-semibold text-brand-800">Série {{ validationCurrent.position }} de {{ batch.total }} · {{ validationCurrent.patientName }}</p>
          <p class="mt-1 text-gray-700">{{ validationPhases[validationCurrent.phase] }}<template v-if="validationCurrent.scheduleName"> · {{ validationCurrent.scheduleName }}</template></p>
          <p v-if="validationCurrent.progress" class="mt-1 text-gray-700">
            Consultando {{ formatDay(validationCurrent.progress.date) }} · data {{ validationCurrent.progress.index }} de {{ validationCurrent.progress.total }}
            · {{ validationCurrent.progress.found }} de {{ validationCurrent.progress.needed }} vagas encontradas
          </p>
          <p class="mt-1 text-xs text-gray-600">Último avanço às {{ validationClock(validationCurrent.updatedAt) }} · {{ validationDuration(validationCurrent.startedAt, batch.checkedAt) }} nesta série</p>
        </div>
        <p v-else-if="batch.status === 'PREPARING'" class="text-gray-600">Aguardando a próxima atualização da conferência.</p>
        <p v-else-if="batch.status === 'CANCELED'" class="text-gray-700" role="status">Validação cancelada. O log mantém as séries já conferidas.</p>
        <p v-else-if="batch.status === 'EXPIRED'" class="text-amber-800">A conferência expirou. Gere outra para consultar a agenda atual.</p>
        <p v-else-if="!validationEntries.length" class="text-gray-600">Nenhuma série entrou na conferência para este período.</p>
        <ol v-if="validationEntries.length" class="divide-y divide-gray-200 rounded-lg border border-gray-200">
          <li v-for="(entry, index) in validationEntries" :key="entry.position ?? index" class="p-3">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <strong>{{ entry.patientName }}<span v-if="entry.scheduleName" class="font-normal text-gray-600"> · {{ entry.scheduleName }}</span></strong>
              <span class="text-xs text-gray-500">{{ validationDuration(entry.startedAt, entry.finishedAt) }}</span>
            </div>
            <p v-if="entry.outcome === 'INCLUDED'" class="mt-1 text-emerald-800">{{ entry.replacements }} {{ entry.replacements === 1 ? 'vaga encontrada' : 'vagas encontradas' }}</p>
            <p v-else class="mt-1 text-amber-800">
              Fora da proposta<template v-if="entry.phase"> · {{ validationPhases[entry.phase] }}</template>
              <span v-if="entry.detail" class="block">{{ entry.detail }}</span>
            </p>
          </li>
        </ol>
        <p v-if="batchError" role="alert" class="text-red-700">{{ batchError }}</p>
      </div>
      <template #footer>
        <button v-if="batch?.status === 'PREPARING'" type="button" class="btn-secondary text-red-700" :disabled="batchBusy" @click="cancelValidation">
          {{ cancelingValidation ? 'Cancelando…' : 'Cancelar validação' }}
        </button>
        <button type="button" class="btn-secondary" @click="validationOpen = false">Fechar</button>
      </template>
    </ListDetailDialog>
    <ListDetailDialog :open="batchOpen" title="Correção automática em lote" wide @close="closeBatch">
      <div class="space-y-4 text-sm">
        <p v-if="batchBusy && !batch" role="status">Consultando as séries dos filtros aplicados…</p>
        <template v-if="batch">
          <p v-if="batch.status === 'PREPARING'" role="status">Conferindo {{ batch.prepared }} de {{ batch.total }} séries e buscando vagas no Stenci…</p>
          <p v-else-if="batch.status === 'PENDING'" role="status">Validando e corrigindo · {{ batch.prepared }} de {{ batch.total }} séries conferidas.</p>
          <p v-else-if="batch.status === 'EMPTY'">Nenhuma série foi corrigida.</p>
          <p v-else-if="batch.status === 'EXPIRED'" role="alert">A proposta expirou. Gere outra para conferir a agenda atual.</p>
          <p v-else-if="batch.status === 'UNCERTAIN'" role="alert">A execução foi interrompida ou perdeu a confirmação. Ao corrigir novamente, o Realmed verifica no Stenci os horários pendentes.</p>
          <p v-else-if="batch.status === 'PARTIAL' && plannedReplacements" role="status">{{ batch.applied }} de {{ plannedReplacements }} reposições confirmadas no Stenci.</p>
          <p v-else role="status">{{ batch.applied }} {{ batch.applied === 1 ? 'reposição confirmada' : 'reposições confirmadas' }} no Stenci.</p>
          <details v-for="(item, index) in batch.items" :key="index" class="rounded-lg border px-3 py-2" :open="batch.items.length === 1">
            <summary class="cursor-pointer font-medium">
              {{ item.patientName }} · {{ item.scheduleName || 'Agenda sem nome' }} ·
              <span v-if="item.result || item.slotReceipts?.some(Boolean)" :class="item.result?.status === 'SUCCEEDED' ? 'text-emerald-700' : 'text-amber-800'">
                {{ item.confirmed ?? item.result?.applied ?? 0 }} de {{ item.rows.length }} confirmadas
              </span>
              <span v-else>{{ item.rows.length }} {{ item.rows.length === 1 ? 'vaga planejada' : 'vagas planejadas' }}</span>
            </summary>
            <p v-if="item.preservesExpenses" class="mt-2 text-xs text-gray-600">Procedimentos, quantidades e valores conferidos no Stenci.</p>
            <p v-if="item.remaining" class="mt-2 text-xs text-amber-800">Restarão {{ item.remaining }} sessões para repor.</p>
            <ul class="mt-2 space-y-1 pl-4">
              <li v-for="(row, rowIndex) in item.rows" :key="row.id">
                {{ formatTime(row.startAt) }}<span v-if="row.professionalName"> · {{ row.professionalName }}</span>
                <span v-if="item.slotReceipts?.[rowIndex] === 'CONFIRMED' || rowIndex < (item.result?.applied || 0)" class="text-emerald-700"> · Confirmada no Stenci</span>
                <span v-else-if="item.slotReceipts?.[rowIndex] === 'FAILED'" class="text-amber-800"> · Não concluída</span>
                <span v-else-if="item.slotReceipts?.[rowIndex] === 'AMBIGUOUS' || (item.slotReceipts?.[rowIndex] === 'PENDING' && batch.status === 'UNCERTAIN')" class="text-amber-800"> · Pendente de confirmação no Stenci</span>
                <span v-else-if="item.slotReceipts?.[rowIndex] === 'PENDING'" class="text-gray-600"> · Em processamento</span>
                <span v-else-if="item.result || batch.status === 'UNCERTAIN'" class="text-amber-800"> · Sem confirmação</span>
                <span v-else class="text-gray-600"> · Planejada</span>
              </li>
            </ul>
            <p v-if="item.result?.detail" class="mt-2 text-amber-800">{{ item.result.detail }}</p>
            <p v-if="item.result?.markedMissed" class="mt-2 text-xs text-gray-600">{{ item.result.markedMissed }} registros marcados como falta.</p>
          </details>
          <section v-for="item in batch.skipped" :key="item.anchorId" class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <h4 class="font-semibold">{{ item.patientName }}{{ item.code === 'RECEPTION_FIT_IN_REVIEW' ? ' · Encaixe para conferência' : '' }}</h4>
            <p>{{ item.detail }}</p>
            <p v-if="item.rows?.length">Vagas normais encontradas: {{ item.rows.map(row => formatTime(row.startAt)).join(', ') }}.</p>
            <p v-if="item.fitIns?.length">Possíveis encaixes: {{ item.fitIns.map(row => formatTime(row.startDate)).join(', ') }}.</p>
          </section>
        </template>
        <p v-if="batchError" role="alert" class="text-red-700">{{ batchError }}</p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeBatch">Fechar</button>
        <button v-if="batch && (batchError || batch.status === 'PENDING' || batch.status === 'UNCERTAIN')" type="button" class="btn-secondary" :disabled="batchBusy" @click="followBatch">Consultar situação</button>
      </template>
    </ListDetailDialog>
    <ListDetailDialog :open="retrying" title="Confirmar nova tentativa de envio" @close="retrying=false">
      <p>Conferiu que a interrupção continua válida e o paciente deve receber este aviso? A tentativa usará o mesmo identificador de mensagem.</p>
      <template #footer><button class="btn-secondary" @click="retrying=false">Cancelar</button><button class="btn-primary" :disabled="retrySaving" @click="retryNotification">Confirmar tentativa</button></template>
    </ListDetailDialog>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import PageShell from '@/components/PageShell.vue'
import DataList from '@/components/DataList.vue'
import ListDetailDialog from '@/components/ListDetailDialog.vue'
import { useAuthUser } from '@/composables/useAuthUser'
import { notify } from '@/composables/useNotifications'
import api from '@/plugins/axios'

type Action = 'STATUS' | 'STATUS_BATCH' | 'CANCEL' | 'EXCESS' | 'REPLACE' | 'GUIDE'
type Tab = 'ABSENCE' | 'BALANCE' | 'AUTOMATIC' | 'PAST' | 'REVIEW' | 'CONTACT' | 'APPOINTMENT' | 'FINALIZED'
interface Appointment { id: string; date: string; startAt: string; scheduleName: string | null; arrived?: boolean }
interface PreviousAppointment extends Appointment { status: string; editable: boolean; arrived: boolean; provisionalMiss: boolean; sameSeries: boolean; destinations: Appointment[] }
interface SeriesAppointment extends Appointment { status: string; evaluation: boolean; position: number | null; overdue: boolean; provisionalMiss: boolean; selected: boolean }
interface SeriesReview { items: SeriesAppointment[]; seriesKnown: boolean; complete: boolean; insuranceName: string | null; hasExpenses: boolean }
interface AutomaticPlan { evaluationAt: string; unfinishedDays: number; markMissed: string[]; replacements: number; projected: string[] }
interface FitIn { startDate: string }
interface AutomaticReview { candidate: boolean; changed: boolean; series: SeriesReview; balance: Alert['balance']; plan?: AutomaticPlan; issue: string | null; rows?: Proposal['rows']; fitIns?: FitIn[] }
interface Guide { id: number; number: number; date: string | null; authorizedSessions: number | null }
interface Notification { eventId:string;status:string;message:string;createdAt:string;acceptedAt:string|null;sentAt:string|null;deliveredAt:string|null;readAt:string|null;errorCode:string|null }
interface Contact { sentAt: string | null; lastSentAt: string | null; respondedAt: string | null; choice: string | null; eligibleAt: string | null; canCancel: boolean; deliveredAt?:string|null;readAt?:string|null;responseText?:string|null;timeline?:Array<{event:string;occurredAt:string;choice?:string|null;text?:string|null;errorCode?:string|null}>;notification?:Notification|null }
interface Alert {
  key: string; type: Tab; anchorId: string | null; patientName: string; detail: string; row: Appointment; action: Action | null
  candidates?: Guide[]; future?: Appointment[]; misses?: Appointment[]; contact?: Contact
  balance?: { target: number; finished: number; reserved: number; deficit: number; excess: number; stale?: number; inferredMisses?: number; problems: string[] }
  needsContinuity?: boolean
  automaticIssue?: string | null
  automaticPlan?: AutomaticPlan
  finalized?: { issues: string[]; recordedCodes: string[]; invalidCodes: string[]; insuranceName: string | null }
}
interface Report {
  patients: number; alerts: Alert[]; contacts?:Alert[]; applicationEnabled: boolean; configuration: { minimum: number; waitingHours: number }
  coverage: { today: string; through: string; futureCovered: number; futureDays: number; historyCovered: number; historicalDays: number; complete: boolean }
  period?: { from: string; to: string; defaults: { from: string; to: string }; earliest: string; custom: boolean; coveredDays: number; days: number; complete: boolean }
}
interface Proposal {
  id: string; action: Action; reason: string | null; target?: number; finished?: number; reserved?: number; remaining?: number; guide?: Guide
  rows: Array<{ id: string; startAt: string; scheduleName?: string; professionalName?: string; before?: string; after: string; replacementAt?: string }>
  destination?: { startAt: string }
  withoutPatientConfirmation?: boolean
  preservesPastStatuses?: boolean
  preservesExpenses?: boolean
  notification?:{message:string;configuration:{enabled:boolean}}
}
interface Batch {
  id: string; status: string; total: number; prepared: number; processed: number; applied: number; expiresAt?: string; checkedAt?: string
  items: Array<{ anchorId?: string; appointment?: Appointment; patientName: string; scheduleName: string | null; rows: Proposal['rows']; preservesExpenses?: boolean; remaining?: number; confirmed?: number; slotReceipts?: Array<'CONFIRMED' | 'PENDING' | 'AMBIGUOUS' | 'FAILED' | null>; result: { status: string; applied?: number; detail?: string; markedMissed?: number } | null }>
  skipped: Array<{ anchorId: string; patientName: string; detail: string; code?: string; rows?: Proposal['rows']; fitIns?: FitIn[] }>
  validation?: {
    checking: ValidationSeries & { phase: ValidationPhase; updatedAt: string; position: number; progress: { date: string; index: number; total: number; found: number; needed: number } | null } | null
    entries: Array<ValidationSeries & { anchorId?: string; outcome: 'INCLUDED' | 'EXCLUDED'; finishedAt?: string; detail?: string; replacements?: number }>
  }
}
type ValidationPhase = 'SERIES' | 'PROCEDURE' | 'HISTORY' | 'SLOTS' | 'PROPOSAL' | 'APPLY'
interface ValidationSeries { patientName: string; scheduleName: string | null; startedAt?: string; position?: number; phase?: ValidationPhase }
const validationPhases: Record<ValidationPhase, string> = {
  SERIES: 'Conferindo série e saldo',
  PROCEDURE: 'Conferindo procedimento e valores',
  HISTORY: 'Conferindo avaliação e histórico',
  SLOTS: 'Buscando vagas compatíveis',
  PROPOSAL: 'Preparando proposta',
  APPLY: 'Revalidando e aplicando no Stenci',
}
const validationClock = (value: string) => new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).format(new Date(value))
function validationDuration(from?: string, to?: string) {
  if (!from || !to) return ''
  const seconds = Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}
const tabs: Array<{ key: Tab; label: string }> = [
  { key: 'ABSENCE', label: 'Faltas consecutivas' }, { key: 'BALANCE', label: 'Saldo de sessões' },
  { key: 'AUTOMATIC', label: 'Correção automática' },
  { key: 'PAST', label: 'Horários passados' }, { key: 'REVIEW', label: 'Conferir séries e guias' },
  { key: 'CONTACT', label: 'Contatos' }, { key: 'APPOINTMENT', label: 'Atendimentos' },
  { key: 'FINALIZED', label: 'Finalizados com pendências' },
]
const columns = [
  { key: 'patientName', label: 'Paciente' }, { key: 'detail', label: 'Pendência' },
  { key: 'agenda', label: 'Agenda e horário' }, { key: 'contact', label: 'Envio WhatsApp' },
]
const appointmentColumns = [
  { key: 'patientName', label: 'Paciente' }, { key: 'detail', label: 'Situação no Stenci' },
  { key: 'agenda', label: 'Agenda e horário' },
]
const finalizedColumns = columns.filter(column => column.key !== 'contact')
const responses: Record<string, string> = {
  PENDING: 'Aguardando resposta', NO_RESPONSE: 'Sem resposta', STOP_TREATMENT: 'Desistiu do tratamento',
  CONTINUE_TREATMENT: 'Quer continuar', HUMAN_ASSISTANCE: 'Solicitou atendimento', OTHER: 'Outro retorno',
}
const eventLabels:Record<string,string>={SENT:'Enviado',DELIVERED:'Entregue',READ:'Lido',FAILED:'Falha no envio',RESPONSE:'Resposta do paciente'}
const notificationLabels:Record<string,string>={WAITING_CORRECTION:'Aguardando concluir o cancelamento',WAITING_CONFIGURATION:'Aguardando configurar webhook',PENDING:'Aguardando envio',RETRY:'Nova tentativa pendente',ACCEPTED:'Recebido pela Omnvye',SENT:'Enviado',DELIVERED:'Entregue',READ:'Lido',FAILED:'Falha informada pelo parceiro',NEEDS_REVIEW:'Requer conferência da equipe'}
const notificationLabel=(status:string)=>notificationLabels[status]||status
const statuses: Record<string, string> = {
  scheduled: 'Agendado', confirmed: 'Confirmado', finished: 'Finalizado', missed: 'Falta',
  rescheduled: 'Remarcado', patient_canceled: 'Cancelado pelo paciente', professional_canceled: 'Cancelado pela clínica',
  canceled: 'Cancelado', waiting: 'Aguardando atendimento', in_attendance: 'Em atendimento', in_service: 'Em atendimento', started: 'Em atendimento',
}
const statusLabel = (value: string) => statuses[value] || value
function sessionTone(row: SeriesAppointment) {
  if (row.overdue || row.status === 'missed') return 'bg-red-100 text-red-800'
  if (row.status === 'finished') return 'bg-emerald-100 text-emerald-800'
  if (['scheduled', 'confirmed'].includes(row.status)) return 'bg-sky-100 text-sky-900'
  return 'bg-gray-100 text-gray-700'
}
const formatDay = (value: string) => value.split('-').reverse().join('/')
const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
function formatTime(value: string) {
  const local = value.replace(' ', 'T')
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(local) ? local : local + (local.length === 16 ? ':00-03:00' : '-03:00'))
  return Number.isNaN(+date) ? '—' : dateTimeFormat.format(date)
}
const { canOperational, role } = useAuthUser()
const canEdit = computed(() => canOperational('reception_audit'))
const isAdmin = computed(() => role.value === 'admin' || role.value === 'masteradmin')
const historyColumns = computed(() => [
  { key: 'startAt', label: 'Data e horário' }, { key: 'scheduleName', label: 'Agenda' },
  { key: 'status', label: 'Situação no Stenci' }, ...(canEdit.value ? [{ key: 'adjust', label: 'Nova situação' }] : []),
])
const data = ref<Report | null>(null), selected = ref<Alert | null>(null), detail = ref<Alert | null>(null)
const proposal = ref<Proposal | null>(null), activeTab = ref<Tab>('ABSENCE')
const loading = ref(false), refreshing = ref(false), proposing = ref(false), applying = ref(false)
const batch = ref<Batch | null>(null), batchOpen = ref(false), batchBusy = ref(false), batchError = ref('')
const plannedReplacements = computed(() => batch.value?.items.reduce((total, item) => total + item.rows.length, 0) || 0)
const validationOpen = ref(false)
const cancelingValidation = ref(false)
const resolvedAnchors = ref(new Set<string>())
const validationCurrent = computed(() => batch.value?.validation?.checking)
const validationEntries = computed(() => batch.value?.validation?.entries || [])
const validationIncluded = computed(() => validationEntries.value.filter(entry => entry.outcome === 'INCLUDED').length)
const batchRange = ref('')
let batchTimer: ReturnType<typeof setTimeout> | undefined
const search = ref(''), dialogError = ref(''), accepted = ref(false), proposalInvalid = ref(false)
const dateFrom = ref(''), dateTo = ref(''), periodError = ref('')
const appliedDates = ref<{ date_from: string; date_to: string } | null>(null)
const rangeKey = computed(() => JSON.stringify(appliedDates.value || [data.value?.coverage.today, data.value?.coverage.through]))
const appointments = ref<Alert[]>([]), appointmentLoading = ref(false), appointmentLoaded = ref(false)
const appointmentTotal = ref(0), appointmentPage = ref(1), appointmentPageSize = ref(10)
let appointmentRequest = 0
let appointmentSearchTimer: ReturnType<typeof setTimeout> | undefined
const retrying=ref(false),retrySaving=ref(false)
const status = ref(''), destinationId = ref(''), reason = ref(''), guideId = ref('')
const history = ref<PreviousAppointment[]>([])
const statusDestinations = computed(() => history.value.find(item => item.id === detail.value?.row.id)?.destinations || detail.value?.future || [])
const historyEdits = ref<Record<string, { status: string; destinationId: string }>>({})
const historyReason = ref(''), historyLoading = ref(false), historyError = ref(''), continueTreatment = ref(false)
let historyRequest = 0
const seriesReview = ref<SeriesReview | null>(null), seriesLoading = ref(false), seriesError = ref('')
const automaticReview = ref<AutomaticReview | null>(null), reviewNotice = ref('')
let seriesRequest = 0
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let dailyTimer: ReturnType<typeof setInterval> | undefined
let mounted = true
const allRows=computed(()=>[...(data.value?.alerts||[]),...(data.value?.contacts||[])])
const isAppointments = computed(() => activeTab.value === 'APPOINTMENT')
const isPagedTab = (tab: Tab) => tab === 'APPOINTMENT' || tab === 'FINALIZED'
const hasPagedRows = computed(() => isPagedTab(activeTab.value))
const searchTerm = computed(() => search.value.trim().toLocaleLowerCase('pt-BR'))
const matchingRows = computed(() => allRows.value.filter(item =>
  [item.patientName, item.row.scheduleName].some(value => value?.toLocaleLowerCase('pt-BR').includes(searchTerm.value))))
const batchPreparing = computed(() => batch.value?.status === 'PREPARING' || batchBusy.value && !batch.value)
const batchInPeriod = computed(() => batchRange.value === rangeKey.value)
const candidateRows = computed(() => matchingRows.value.filter(row => row.type === 'AUTOMATIC' &&
  row.anchorId && !resolvedAnchors.value.has(row.anchorId)))
const correctableRows = computed(() => candidateRows.value.filter(row => row.action === 'REPLACE'))
const correctionBusy = computed(() => batchBusy.value || Boolean(runningBatch(batch.value)))
const visible = computed(() => {
  if (hasPagedRows.value) return appointments.value
  return activeTab.value === 'AUTOMATIC' ? candidateRows.value : matchingRows.value.filter(item => item.type === activeTab.value)
})
const emptyText = computed(() => !data.value ? 'Auditoria indisponível.' : isAppointments.value
  ? (data.value.period?.complete === false ? 'Nenhum atendimento encontrado nos dias com coleta.' : 'Nenhum atendimento encontrado neste período.')
  : activeTab.value === 'FINALIZED' ? 'Nenhuma pendência em atendimentos finalizados nos dias com coleta.'
  : !(data.value.period?.custom ? data.value.period.complete : data.value.coverage.complete)
  ? 'Nenhuma pendência encontrada nos dias conferidos.'
  : activeTab.value === 'AUTOMATIC'
  ? 'Nenhuma série candidata à correção automática neste recorte.'
  : 'Nenhuma pendência nesta fila para o recorte conferido.')
const count = (tab: Tab) => tab === 'AUTOMATIC' ? candidateRows.value.length
  : isPagedTab(tab) ? appointmentTotal.value : allRows.value.filter(item => item.type === tab).length
const actions = computed(() => [
  ...(!isAppointments.value ? [{ icon: 'eye', label: activeTab.value === 'AUTOMATIC' ? 'Ver resumo' : 'Conferir pendência', disabled: !selected.value, onClick: open }] : []),
  { icon: 'refresh', label: data.value?.period?.custom && !data.value.period.complete ? 'Solicitar coleta do período' : 'Atualizar auditoria',
    disabled: refreshing.value || loading.value, onClick: refresh },
])
const statusEdits = computed(() => Object.entries(historyEdits.value)
  .filter(([, change]) => change.status).map(([id, change]) => ({ id, ...change })))
const canProposeHistory = computed(() => Boolean(historyReason.value.trim() && statusEdits.value.length && statusEdits.value.length <= 12 &&
  statusEdits.value.every(edit => edit.status !== 'rescheduled' || edit.destinationId)))
const detailProblems = computed(() => {
  const row = detail.value
  if (!row) return []
  const problems = [row.automaticIssue, ...(row.balance?.problems || [])].filter((text): text is string => Boolean(text))
  if (['ABSENCE', 'PAST', 'REVIEW', 'AUTOMATIC'].includes(row.type)) problems.push(row.detail)
  return [...new Set(problems)]
})
const correctionSuggestion = computed(() => {
  const row = detail.value
  if (!row) return ''
  if (row.action === 'GUIDE') return 'Vincule a guia correspondente e confira o saldo autorizado da série.'
  if (row.action === 'STATUS') return 'Defina a situação do atendimento vencido e revise a proposta antes de gravar.'
  if (row.action === 'EXCESS') return 'Confira os horários futuros excedentes na proposta de cancelamento.'
  if (row.type === 'ABSENCE') return 'Confira o histórico de contato e a continuidade do tratamento antes de liberar horários.'
  if (row.type === 'AUTOMATIC') {
    if (automaticReview.value?.candidate === false) return 'A série saiu da lista de candidatas após a conferência no Stenci.'
    const count = row.balance?.deficit || 0
    return `Repor ${count} ${count === 1 ? 'sessão' : 'sessões'} ao fim dos atendimentos do paciente, nos dias habituais. A aplicação exige vagas normais para todo o saldo.`
  }
  const deficit = row.balance?.deficit
  const sessions = deficit === 1 ? '1 sessão' : deficit ? `${deficit} sessões` : 'as sessões pendentes'
  if (row.action === 'REPLACE') {
    if (row.needsContinuity) return 'Confirme a continuidade para buscar vagas de reposição após o último horário da série.'
    const verifyExpenses = seriesReview.value?.hasExpenses ? ' A proposta confere os procedimentos, as quantidades e os valores no Stenci.' : ''
    return `Gere a proposta para repor ${sessions} após o último horário da série, na mesma agenda.${verifyExpenses}`
  }
  return 'Confira os problemas da série e recalcule o saldo antes de preparar uma correção.'
})
const canPropose = computed(() => {
  switch (detail.value?.action) {
    case 'REPLACE': return !detail.value?.needsContinuity || continueTreatment.value
    case 'STATUS': return Boolean(reason.value.trim() && status.value && (status.value !== 'rescheduled' || destinationId.value))
    case 'GUIDE': return Boolean(reason.value.trim() && guideId.value)
    default: return Boolean(reason.value.trim())
  }
})
const acceptanceText = computed(() => {
  if (proposal.value?.action === 'GUIDE') return 'Conferi que todos os agendamentos desta série pertencem à guia selecionada.'
  if (proposal.value?.action === 'STATUS' || proposal.value?.action === 'STATUS_BATCH') return 'Conferi os atendimentos e confirmo as situações exibidas.'
  if (proposal.value?.action === 'CANCEL') return proposal.value.notification
    ? 'Confirmo a interrupção, o cancelamento destes horários e o envio do aviso ao paciente após a conclusão.'
    : 'Confirmo o cancelamento destes horários pela clínica.'
  return 'Conferi os horários e aceito aplicar exatamente as alterações acima no Stenci.'
})
const errorText = (error: unknown, fallback: string) => (error as { response?: { data?: { error?: string } } }).response?.data?.error || fallback
async function load(range = appliedDates.value, resetDraft = false) {
  if (loading.value) return
  loading.value = true
  const previousPeriod = data.value?.period
  const draftMatches = dateFrom.value === previousPeriod?.from && dateTo.value === previousPeriod?.to
  try {
    data.value = (await api.get<Report>('/reception-audit', { params: range || undefined })).data
    if (range !== appliedDates.value) resetAppointments()
    appliedDates.value = range
    if (resetDraft || draftMatches || !dateFrom.value && !dateTo.value) {
      dateFrom.value = data.value.period?.from || data.value.coverage.today
      dateTo.value = data.value.period?.to || data.value.coverage.through
    }
    if (hasPagedRows.value) void loadAppointments()
    else selected.value = allRows.value.find(row => row.key === selected.value?.key) || null
    return true
  } catch (error) {
    const message = errorText(error, 'Não foi possível consultar a auditoria.')
    if (range !== appliedDates.value) periodError.value = message
    else notify(message, 'error')
    return false
  } finally { loading.value = false }
}
async function applyDates() {
  if (loading.value) return
  periodError.value = ''
  if (!dateFrom.value || !dateTo.value || dateFrom.value > dateTo.value) {
    periodError.value = 'Informe a data inicial e uma data final igual ou posterior.'
    return
  }
  if (await load({ date_from: dateFrom.value, date_to: dateTo.value })) {
    selected.value = null
    if (!hasPagedRows.value && dateTo.value < (data.value?.period?.defaults.from || '')) selectTab('APPOINTMENT')
  }
}
async function resetDates() {
  periodError.value = ''
  if (await load(null, true)) selected.value = null
}
function resetAppointments() {
  appointmentRequest++
  appointmentLoaded.value = appointmentLoading.value = false
  appointments.value = []
  appointmentTotal.value = 0
  appointmentPage.value = 1
}
function selectTab(tab: Tab) {
  if (tab !== activeTab.value && (isPagedTab(tab) || hasPagedRows.value)) resetAppointments()
  activeTab.value = tab
  selected.value = null
  if (hasPagedRows.value) void loadAppointments()
}
async function loadAppointments() {
  if (!data.value || !hasPagedRows.value) return
  const request = ++appointmentRequest
  appointmentLoading.value = true
  try {
    const endpoint = isAppointments.value ? 'appointments' : 'finalized-issues'
    const result = (await api.get<{ items: Alert[]; total: number; page: number }>(`/reception-audit/${endpoint}`, {
      params: { ...appliedDates.value, page: appointmentPage.value, page_size: appointmentPageSize.value, search: search.value.trim() },
      ...(endpoint === 'finalized-issues' ? { timeout: 45000 } : {}),
    })).data
    if (request !== appointmentRequest || !mounted) return
    appointments.value = result.items
    appointmentTotal.value = result.total
    appointmentPage.value = result.page
    appointmentLoaded.value = true
  } catch (error) {
    if (request === appointmentRequest) notify(errorText(error, 'Não foi possível consultar os atendimentos.'), 'error')
  } finally { if (request === appointmentRequest) appointmentLoading.value = false }
}
function changeAppointmentPage(page: number) {
  if (!hasPagedRows.value || page === appointmentPage.value) return
  appointmentPage.value = page
  void loadAppointments()
}
function changeAppointmentPageSize(size: number) {
  if (size === appointmentPageSize.value) return
  appointmentPageSize.value = size
  if (!hasPagedRows.value) return
  appointmentPage.value = 1
  void loadAppointments()
}
function appointmentSearchChanged() {
  clearTimeout(appointmentSearchTimer)
  appointmentRequest++
  appointmentPage.value = 1
  appointmentLoaded.value = false
  if (hasPagedRows.value) appointmentSearchTimer = setTimeout(loadAppointments, 250)
}
async function refresh() {
  refreshing.value = true
  try {
    await api.post('/reception-audit/refresh', { date: selected.value?.row.date, ...appliedDates.value })
    await load()
    resolvedAnchors.value.clear()
    notify('Atualização da coleta solicitada.', 'info')
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => void load(), 8000)
  } catch (error) {
    notify(errorText(error, 'Não foi possível atualizar a auditoria.'), 'error')
  } finally { refreshing.value = false }
}
function open() {
  proposal.value = null
  accepted.value = proposalInvalid.value = false
  dialogError.value = status.value = destinationId.value = reason.value = guideId.value = ''
  continueTreatment.value = false
  automaticReview.value = null
  reviewNotice.value = ''
  detail.value = selected.value
  void loadSeries()
  void loadHistory()
}
function selectRow(row: Alert | null) {
  const previous = selected.value?.key
  selected.value = row
  if (row && row.key !== previous) {
    if (row.action === 'STATUS' && ['PAST', 'APPOINTMENT'].includes(row.type) && canEdit.value) open()
  }
}
async function focusHistoryStatus(row: PreviousAppointment | null) {
  if (!row?.editable || !canEdit.value) return
  await nextTick()
  const input = document.getElementById('reception-history-status-' + row.id) as HTMLSelectElement | null
  input?.focus()
  try { input?.showPicker?.() } catch { /* The focused select remains keyboard-accessible. */ }
}
function close() {
  if (proposing.value || applying.value) return
  if (detail.value?.action === 'STATUS') selected.value = null
  detail.value = null
  proposal.value = null
  historyRequest++
  seriesRequest++
}
async function loadSeries() {
  const request = ++seriesRequest
  seriesReview.value = null
  seriesError.value = ''
  const current = detail.value
  const anchorId = current?.anchorId
  seriesLoading.value = Boolean(anchorId)
  if (!anchorId) return
  try {
    if (current.type === 'AUTOMATIC') {
      const { data: result } = await api.get<AutomaticReview>(`/reception-audit/appointments/${anchorId}/series`, {
        params: { live: 'automatic' }, timeout: 120000,
      })
      if (request !== seriesRequest || !mounted) return
      const changed = result.changed || result.balance?.deficit !== current.balance?.deficit ||
        JSON.stringify(result.plan) !== JSON.stringify(current.automaticPlan) || result.issue !== (current.automaticIssue ?? null)
      automaticReview.value = result
      seriesReview.value = result.series
      detail.value = { ...current, balance: result.balance, automaticPlan: result.plan, automaticIssue: result.issue,
        action: result.candidate && current.action === 'REPLACE' ? 'REPLACE' : null,
        detail: result.candidate ? `${result.balance?.deficit} a repor após faltas ou remarcações.` : 'A série já não atende aos critérios.' }
      if (!result.candidate) {
        resolvedAnchors.value.add(anchorId)
        if (selected.value?.anchorId === anchorId) selected.value = null
        reviewNotice.value = 'Dados atualizados pelo Stenci. A série saiu da fila de candidatas.'
      } else {
        reviewNotice.value = changed ? 'O Stenci trouxe dados atualizados. O resumo e o plano foram atualizados.' : 'Série conferida no Stenci.'
      }
      return
    }
    const response = await api.get<SeriesReview>(`/reception-audit/appointments/${anchorId}/series`)
    if (request === seriesRequest && mounted) seriesReview.value = response.data
  } catch (error) {
    if (request === seriesRequest) seriesError.value = errorText(error, 'Não foi possível consultar as sessões da série.')
  } finally {
    if (request === seriesRequest) seriesLoading.value = false
  }
}
async function loadHistory() {
  const request = ++historyRequest
  history.value = []
  historyEdits.value = {}
  historyReason.value = historyError.value = ''
  historyLoading.value = false
  const row = detail.value
  if (!row?.anchorId || (row.action !== 'STATUS' && !['BALANCE', 'REVIEW'].includes(row.type))) return
  historyLoading.value = true
  try {
    const response = await api.get<{ items: PreviousAppointment[] }>('/reception-audit/appointments/' + row.anchorId + '/history', { timeout: 70000 })
    if (request !== historyRequest || !mounted) return
    history.value = response.data.items
    if (row.action !== 'STATUS')
      historyEdits.value = Object.fromEntries(history.value.filter(item => item.editable).map(item => [item.id, { status: '', destinationId: '' }]))
  } catch (error) {
    if (request === historyRequest) historyError.value = errorText(error, 'Não foi possível consultar os atendimentos anteriores.')
  } finally { if (request === historyRequest) historyLoading.value = false }
}
async function preview(action = detail.value?.action) {
  if (!detail.value || !action || proposing.value || (action === 'STATUS_BATCH' ? !canProposeHistory.value : !canPropose.value)) return
  proposing.value = true
  dialogError.value = ''
  try {
    const { data: response } = await api.post<Proposal>('/reception-audit/proposals', {
      action, appointmentId: detail.value.anchorId,
      ...(action === 'STATUS_BATCH' ? { edits: statusEdits.value, reason: historyReason.value } : {
        reason: reason.value, status: status.value, destinationId: destinationId.value, guideId: guideId.value,
        continueTreatment: continueTreatment.value,
      }),
    }, { timeout: 120000 })
    proposal.value = response
  } catch (error) {
    dialogError.value = errorText(error, 'Não foi possível preparar a proposta.')
  } finally { proposing.value = false }
}
async function apply() {
  if (!proposal.value || !accepted.value || applying.value || proposalInvalid.value || !data.value?.applicationEnabled) return
  applying.value = true
  dialogError.value = ''
  try {
    const path = '/reception-audit/proposals/' + proposal.value.id
    let { data: result } = await api.post(path + '/apply', { confirmed: true })
    for (let attempt = 0; mounted && result.status === 'PENDING' && attempt < 80; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 2500))
      if (mounted) result = (await api.get(path + '/result')).data
    }
    if (!mounted) return
    if (result.status === 'SUCCEEDED') {
      notify('Correção aplicada e conferida.', 'success')
      if(result.notification)notify('O aviso ao paciente está registrado. Acompanhe o envio na aba Contatos.','info')
      const updatedBalance = proposal.value.action === 'STATUS_BATCH' ? detail.value : null
      proposal.value = null
      accepted.value = false
      await load()
      detail.value = updatedBalance ? allRows.value.find(row => row.key === updatedBalance.key) || null : null
      if (detail.value) {
        void loadSeries()
        void loadHistory()
      }
      return
    } else if (result.status === 'PARTIAL') {
      proposalInvalid.value = true
      dialogError.value = result.applied + ' de ' + result.intended + ' alterações confirmadas. ' + (result.detail || 'Confira a situação no Stenci.')
    } else if (result.status === 'PENDING') {
      dialogError.value = 'A correção está em processamento. Use esta mesma proposta para consultar o resultado.'
    } else {
      proposalInvalid.value = true
      dialogError.value = result.detail || 'Confira a situação no Stenci antes de propor outra correção.'
    }
    await load()
  } catch (error) {
    dialogError.value = errorText(error, 'O resultado ainda não foi confirmado. Use esta mesma proposta para consultar o resultado.')
    const code = (error as { response?: { data?: { code?: string } } }).response?.data?.code
    proposalInvalid.value = ['RECEPTION_PROPOSAL_CHANGED', 'RECEPTION_PROPOSAL_NOT_FOUND'].includes(code || '')
  } finally { applying.value = false }
}
async function retryNotification(){
  const eventId=detail.value?.contact?.notification?.eventId
  if(!eventId||retrySaving.value)return
  retrySaving.value=true
  try{await api.post('/reception-audit/notifications/'+eventId+'/retry',{confirmed:true});retrying.value=false;notify('Nova tentativa registrada. O envio será conferido antes de continuar.','success');await load();detail.value=allRows.value.find(x=>x.key===detail.value?.key)||null}catch(error){notify(errorText(error,'Não foi possível registrar a tentativa.'),'error')}finally{retrySaving.value=false}
}
const runningBatch = (job: Batch | null) => job && ['PREPARING', 'PENDING'].includes(job.status)
const canOpenBatch = computed(() => Boolean(batch.value && (runningBatch(batch.value) || batchInPeriod.value)))
const batchButtonLabel = computed(() => {
  if (runningBatch(batch.value)) return 'Acompanhar correção'
  return 'Ver resultado da correção'
})
function watchBatch(delay = 3000) {
  clearTimeout(batchTimer)
  if (!mounted || !batch.value) return
  if (runningBatch(batch.value)) batchTimer = setTimeout(() => void followBatch(), delay)
}
function receiveBatch(result: Batch) {
  batch.value = result
  for (const item of result.items) if (item.anchorId && item.result?.status === 'SUCCEEDED') resolvedAnchors.value.add(item.anchorId)
  for (const item of result.skipped) if (item.code === 'RECEPTION_AUTOMATIC_NO_LONGER_CANDIDATE') resolvedAnchors.value.add(item.anchorId)
}
async function followBatch() {
  if (!batch.value || batchBusy.value) return
  batchBusy.value = true
  const previous = batch.value
  try {
    receiveBatch((await api.get<Batch>(`/reception-audit/batches/${previous.id}`)).data)
    batchError.value = ''
    if (['PENDING', 'UNCERTAIN'].includes(previous.status) && previous.status !== batch.value.status && !runningBatch(batch.value)) await load()
    watchBatch()
  } catch (error) {
    batchError.value = errorText(error, 'A situação do lote ainda não foi confirmada. Consulte novamente.')
    const status = (error as { response?: { status?: number } }).response?.status
    if (status !== 401 && status !== 403 && status !== 404 && runningBatch(batch.value)) watchBatch(8000)
  } finally { batchBusy.value = false }
}
async function cancelValidation() {
  if (batch.value?.status !== 'PREPARING' || batchBusy.value) return
  const id = batch.value.id
  cancelingValidation.value = batchBusy.value = true
  batchError.value = ''
  try {
    const result = (await api.post<Batch>(`/reception-audit/batches/${id}/cancel`)).data
    receiveBatch(result)
    if (result.status !== 'CANCELED') notify('A validação já saiu da etapa de conferência.', 'info')
  } catch (error) {
    batchError.value = errorText(error, 'Não foi possível confirmar o cancelamento da validação.')
  } finally {
    cancelingValidation.value = batchBusy.value = false
    watchBatch()
  }
}
function correctSeries(anchorId?: string | null) {
  if (!anchorId || correctionBusy.value || !data.value?.applicationEnabled) return
  if (detail.value) close()
  void prepareBatch([anchorId])
}
async function prepareBatch(anchorIds = correctableRows.value.flatMap(row => row.anchorId ? [row.anchorId] : [])) {
  if (!anchorIds.length || !data.value?.applicationEnabled || !canEdit.value || correctionBusy.value) return
  const requestedRange = rangeKey.value
  batch.value = null
  batchRange.value = requestedRange
  batchBusy.value = true
  batchError.value = ''
  batchOpen.value = true
  try {
    receiveBatch((await api.post<Batch>('/reception-audit/batches', { ...appliedDates.value, anchorIds, execute: true }, { timeout: 70000 })).data)
    watchBatch()
    if (!runningBatch(batch.value)) await load()
  } catch (error) {
    batchError.value = errorText(error, 'Não foi possível preparar o lote.')
  } finally { batchBusy.value = false }
}
function openBatch() {
  if (!canOpenBatch.value || !batch.value) return
  batchOpen.value = true
}
function closeBatch() {
  batchOpen.value = false
}
function loadWhenVisible() {
  if (!document.hidden && !proposing.value && !applying.value) void load()
}
onMounted(() => {
  void load()
  document.addEventListener('visibilitychange', loadWhenVisible)
  dailyTimer = setInterval(loadWhenVisible, 60000)
})
onBeforeUnmount(() => {
  mounted = false
  historyRequest++
  seriesRequest++
  appointmentRequest++
  clearTimeout(appointmentSearchTimer)
  clearTimeout(batchTimer)
  document.removeEventListener('visibilitychange', loadWhenVisible)
  clearInterval(dailyTimer)
  clearTimeout(refreshTimer)
})
</script>
