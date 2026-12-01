const { stageCase } = require('./guideDashboard')
const { localToday } = require('./billingAgendaCollection')
const { groupSessions } = require('./physioAgenda')

const DAY = 86400000
const released = new Set(['AUTHORIZED', 'SESSION_TOKEN', 'NOT_REQUIRED'])
const activeAppointment = new Set(['scheduled', 'confirmed', 'waiting', 'in_attendance', 'finished'])
const capacityAppointment = new Set(['scheduled', 'confirmed', 'waiting', 'in_attendance', 'finished', 'missed', 'unsuccessful'])
const HISTORY_TOLERANCE = 5 * 60_000
const asDate = value => value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : null
const asTime = value => value ? new Date(value).getTime() : NaN
const days = (later, earlier) => (asTime(later) - asTime(earlier)) / DAY
const addDays = (value, amount) => new Date(asTime(value) + amount * DAY).toISOString()
const businessDate = value => {
  if (!value) return null
  const text = value instanceof Date ? value.toISOString() : String(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(parsed)
}
const deadlineDate = (value, amount) => {
  const text = value instanceof Date ? value.toISOString() : String(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(Date.parse(text) + amount * DAY).toISOString().slice(0, 10)
    : businessDate(addDays(value, amount))
}
const monday = value => {
  const date = new Date(`${asDate(value)}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}
const json = value => {
  if (!value) return []
  if (Array.isArray(value)) return value
  try { return JSON.parse(value) } catch { return [] }
}
const agendaFor = (appointment, owners) => {
  const ids = json(appointment.schedule_memberships).map(link => String(link.id))
  if (!ids.length && appointment.schedule_id) ids.push(String(appointment.schedule_id))
  const names = [...new Set(ids.map(id => owners.get(id)).filter(Boolean))]
  return names.length === 1 ? names[0] : names.length > 1 ? names.join(' • ') : appointment.schedule_name || 'Agenda não vinculada'
}

const attributionRules = {
  STENCI_EVALUATION_WITHOUT_TREATMENT: alert => ({ status: alert.evidence?.status, basis: 'Usuário do último status da avaliação no Stenci', kind: 'ORIGIN_EVENT' }),
  TREATMENT_WITHOUT_AUTHORIZATION: () => ({ status: 'finished', basis: 'Usuário que finalizou o atendimento no Stenci', kind: 'DIRECT_ACTION' }),
  MISS_WITHOUT_REPLACEMENT: () => ({ status: 'missed', basis: 'Usuário que lançou a falta no Stenci; a ausência da reposição não possui evento próprio', kind: 'ORIGIN_EVENT' }),
  RESCHEDULE_WITHOUT_NEW_APPOINTMENT: () => ({ status: 'rescheduled', basis: 'Usuário que lançou a remarcação no Stenci; a ausência do novo horário não possui evento próprio', kind: 'ORIGIN_EVENT' }),
  SESSION_AFTER_30_DAY_GAP: () => ({ status: 'finished', basis: 'Usuário que finalizou o retorno no Stenci', kind: 'DIRECT_ACTION' }),
  UNCONFIRMED_DAY_BEFORE: () => ({ status: 'scheduled', basis: 'Usuário do agendamento de origem; a ausência de confirmação não possui evento próprio', kind: 'ORIGIN_EVENT' }),
  FIT_IN_APPOINTMENT: () => ({ status: 'scheduled', basis: 'Usuário que criou o encaixe no Stenci', kind: 'DIRECT_ACTION' }),
  SESSION_OVER_CAPACITY: () => ({ status: 'scheduled', basis: 'Usuário do encaixe usado como referência para o excesso de capacidade', kind: 'DIRECT_ACTION' }),
}

function applyAppointmentAuditActors(alerts, audits = new Map()) {
  for (const alert of alerts) {
    if (!alert.appointmentId || !attributionRules[alert.type]) continue
    const rule = attributionRules[alert.type](alert)
    if (!rule.status) continue
    const audit = audits instanceof Map ? audits.get(String(alert.appointmentId)) : audits[String(alert.appointmentId)]
    const events = json(audit?.events ?? audit).filter(event => event?.type === 'status' && event.value === rule.status && event.at && event.by?.name)
      .sort((a, b) => asTime(b.at) - asTime(a.at))
    const event = events[0]
    if (!event) continue
    alert.responsibleUser = String(event.by.name).trim().slice(0, 160)
    alert.responsibleUserId = event.by.id ? String(event.by.id).slice(0, 100) : null
    alert.responsibilityEvent = event.value
    alert.responsibilityAt = new Date(event.at).toISOString()
    alert.responsibilityBasis = rule.basis
    alert.responsibilityKind = rule.kind
  }
  return alerts
}

const correctionPlans = {
  STENCI_EVALUATION_WITHOUT_TREATMENT: {
    mode: 'REALMED_ASSISTED', action: 'NEW_TREATMENT', actionLabel: 'Abrir novo tratamento',
    summary: 'Criar o tratamento Realmed a partir do paciente correto do Stenci e conferir a avaliação.',
    steps: ['Conferir no Stenci se a avaliação e o paciente estão corretos.', 'Abrir Novo Tratamento e selecionar esse paciente pela integração Stenci.', 'Salvar o tratamento e concluir as etapas aplicáveis.'],
  },
  GUIDE_CENTER_OVERDUE: {
    mode: 'REALMED_ASSISTED', action: 'OPEN_CENTRAL', actionLabel: 'Abrir Central de Guias',
    summary: 'Completar os dados, procedimentos e documentos pendentes da Central de Guias.',
    steps: ['Abrir o tratamento na etapa Central de Guias.', 'Conferir os três procedimentos e as guias obrigatórias.', 'Salvar os dados e finalizar a etapa somente quando os requisitos estiverem completos.'],
  },
  AUTHORIZATION_PENDING_OVERDUE: {
    mode: 'REALMED_ASSISTED', action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação',
    summary: 'Encaminhar as guias ao convênio e registrar o status real na etapa Liberação.',
    steps: ['Abrir a etapa Liberação e conferir as guias preparadas.', 'Encaminhar as guias pelo canal oficial do convênio.', 'Somente após o envio real, registrar Encaminhado ao convênio no Realmed.'],
  },
  AUTHORIZATION_RECOMMENDED_OVERDUE: {
    mode: 'EXTERNAL_ASSISTED', action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação',
    summary: 'Cobrar o convênio e registrar no Realmed apenas a resposta efetivamente recebida.',
    steps: ['Consultar o protocolo no canal oficial do convênio.', 'Cobrar a análise porque o prazo recomendado foi excedido.', 'Registrar na Liberação a resposta, pendência, negativa ou autorização real.'],
  },
  AUTHORIZATION_MAX_OVERDUE: {
    mode: 'EXTERNAL_ASSISTED', action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação',
    summary: 'Escalar a cobrança ao convênio e registrar no Realmed o desfecho comprovado.',
    steps: ['Consultar protocolo e documentos enviados.', 'Escalar a cobrança porque o prazo máximo foi excedido.', 'Registrar na Liberação somente o desfecho confirmado pelo convênio.'],
  },
  TREATMENT_WITHOUT_AUTHORIZATION: {
    mode: 'REALMED_ASSISTED', action: 'OPEN_AUTHORIZATION', actionLabel: 'Abrir Liberação',
    summary: 'Conferir a guia vinculada antes de regularizar a autorização do atendimento.',
    steps: ['Conferir se o atendimento pertence a este ciclo e a esta guia.', 'Verificar no convênio se havia autorização válida na data do atendimento.', 'Registrar no Realmed apenas a autorização comprovada; caso não exista, encaminhar a ocorrência à gestão.'],
  },
  MISS_WITHOUT_REPLACEMENT: {
    mode: 'MANUAL_STENCI', action: null, actionLabel: null,
    summary: 'Adicionar no Stenci um novo atendimento ao fim da mesma série.',
    steps: ['Conferir a falta e a série original no Stenci.', 'Criar um novo atendimento ao final da série.', 'Confirmar que o total aumentou, por exemplo de x/10 para x/11.'],
  },
  RESCHEDULE_WITHOUT_NEW_APPOINTMENT: {
    mode: 'REALMED_ASSISTED', action: 'SUGGEST_APPOINTMENT', actionLabel: 'Sugerir próximo horário', canAutoCorrect: true,
    summary: 'Conferir o padrão de dias do paciente e criar no Stenci o próximo horário confirmado.',
    steps: ['Consultar o histórico Stenci e identificar os dias habituais do paciente.', 'Conferir a próxima data sugerida e escolher um horário normal disponível.', 'Se o profissional estiver lotado, confirmar expressamente o encaixe antes da criação.'],
  },
  SESSION_AFTER_30_DAY_GAP: {
    mode: 'MANUAL_STENCI', action: null, actionLabel: null,
    summary: 'Realizar uma nova avaliação antes de continuar a série após a interrupção.',
    steps: ['Conferir o intervalo entre os atendimentos finalizados.', 'Agendar e realizar uma nova avaliação no Stenci.', 'Vincular o novo ciclo no Realmed quando aplicável, sem alterar o histórico anterior.'],
  },
  UNCONFIRMED_DAY_BEFORE: {
    mode: 'MANUAL_STENCI', action: null, actionLabel: null,
    summary: 'Confirmar com o paciente e atualizar o agendamento no Stenci.',
    steps: ['Contatar o paciente pelo fluxo adotado pela clínica.', 'Confirmar presença, remarcar ou cancelar conforme a resposta real.', 'Atualizar o status correspondente no Stenci.'],
  },
  FIT_IN_APPOINTMENT: {
    mode: 'MANUAL_STENCI', action: null, actionLabel: null,
    summary: 'Conferir se o encaixe é necessário e se a sessão continua segura para os pacientes e a equipe.',
    steps: ['Conferir o encaixe, a agenda e o profissional no Stenci.', 'Validar com a gestão se o acréscimo foi autorizado.', 'Se necessário, redistribuir o paciente para um horário regular e atualizar a auditoria.'],
  },
  SESSION_OVER_CAPACITY: {
    mode: 'MANUAL_STENCI', action: null, actionLabel: null,
    summary: 'Reduzir a sessão para no máximo seis pacientes ou registrar a decisão operacional da gestão.',
    steps: ['Conferir todos os pacientes da sessão no Stenci.', 'Identificar os encaixes ou inclusões que elevaram a quantidade.', 'Redistribuir os excedentes para horários seguros e atualizar a auditoria.'],
  },
}

function correctionPlan(alert) {
  const plan = correctionPlans[alert.type] || {
    mode: 'ORIENTATION_ONLY', action: null, actionLabel: null,
    summary: 'Conferir a ocorrência e corrigi-la no sistema de origem.',
    steps: ['Validar a evidência apresentada.', 'Executar a correção no sistema de origem.', 'Atualizar a auditoria para conferir a regularização.'],
  }
  return { ...plan, canAutoCorrect: plan.canAutoCorrect === true }
}

function resolvePeriod({ dateFrom, dateTo } = {}, now = new Date()) {
  const today = localToday(now)
  const from = String(dateFrom || dateTo || today)
  const to = String(dateTo || dateFrom || today)
  const valid = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }
  if (!valid(from) || !valid(to)) throw Object.assign(new Error('Informe datas válidas no período da auditoria.'), { status: 400 })
  const span = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY
  if (span < 0) throw Object.assign(new Error('A data inicial não pode ser posterior à data final.'), { status: 400 })
  if (span > 365) throw Object.assign(new Error('O período da auditoria não pode ultrapassar 366 dias.'), { status: 400 })
  return { from, to, today, criterion: 'EVIDENCE_DATE' }
}

function analyze({ processes = [], appointments = [], capacitySnapshots = [], coverage = [], deadlines = [], scheduleOwners = [], now = new Date() }) {
  const alerts = [], appointmentChecks = [], limitations = []
  const today = localToday(now), tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + DAY).toISOString().slice(0, 10)
  const recentEvaluationStart = new Date(Date.parse(`${today}T00:00:00Z`) - 2 * DAY).toISOString().slice(0, 10)
  const owners = new Map(scheduleOwners.map(row => [String(row.schedule_id), row.professional_name]))
  const processByExternal = new Map()
  for (const row of processes) {
    if (!row.patient_external_id) continue
    const list = processByExternal.get(String(row.patient_external_id)) || []
    list.push(row); processByExternal.set(String(row.patient_external_id), list)
  }
  for (const list of processByExternal.values()) list.sort((a, b) => asTime(a.created_at) - asTime(b.created_at))
  const add = alert => {
    const row = {
      severity: 'warning', stage: 'attendance', processId: null, appointmentId: null,
      patientName: 'Paciente não identificado', insuranceName: null, agendaReference: null,
      responsibleUser: null, responsibleUserId: null, responsibilityEvent: null, responsibilityAt: null,
      responsibilityBasis: null, responsibilityKind: null, referenceUser: null,
      ...alert,
    }
    row.evidenceDate = alert.evidenceDate || businessDate(row.occurredAt)
    alerts.push(row)
  }

  // Evaluation appointments are an external source. Match only by the explicit Stenci patient ID.
  for (const row of appointments.filter(item => item.is_evaluation && activeAppointment.has(item.status) && asDate(item.service_date) >= recentEvaluationStart)) {
    const matching = (processByExternal.get(String(row.patient_external_id)) || []).some(process => {
      const reference = process.assessment_date || process.created_at
      return reference && Math.abs(days(row.start_at, reference)) <= 30
    })
    if (matching) continue
    add({
      id: `STENCI_EVALUATION_WITHOUT_TREATMENT:${row.external_id}`,
      type: 'STENCI_EVALUATION_WITHOUT_TREATMENT', stage: 'assessment',
      title: 'Avaliação do Stenci fora da Gestão',
      detail: 'O paciente aparece na agenda de avaliação, mas não possui tratamento Realmed vinculado pelo ID Stenci.',
      occurredAt: row.start_at, appointmentId: row.external_id, patientName: row.patient_name,
      evidenceDate: asDate(row.service_date), agendaReference: agendaFor(row, owners), evidence: { status: row.status, schedule: row.schedule_name },
    })
  }

  for (const row of processes) {
    if (row.stage === 'preparation' && !row.continuation_of_id && !row.legacy_continuation && row.evaluation_completed_at && days(now, row.evaluation_completed_at) > 2)
      add({ id: `GUIDE_CENTER_OVERDUE:${row.id}`, type: 'GUIDE_CENTER_OVERDUE', stage: 'preparation', severity: 'critical',
        title: 'Central de Guias acima de 2 dias', detail: 'A avaliação foi concluída há mais de dois dias corridos e a Central de Guias continua pendente.',
        occurredAt: addDays(row.evaluation_completed_at, 2), processId: row.id, patientName: row.patient_name, insuranceName: row.insurance_name,
        referenceUser: row.last_realmed_user || null, evidence: { limitDays: 2, elapsedDays: Math.floor(days(now, row.evaluation_completed_at)) } })
    if (row.stage === 'ready' && row.central_completed_at && days(now, row.central_completed_at) > 1)
      add({ id: `AUTHORIZATION_PENDING_OVERDUE:${row.id}`, type: 'AUTHORIZATION_PENDING_OVERDUE', stage: 'ready', severity: 'critical',
        title: 'Liberação não encaminhada em 1 dia', detail: 'A Central de Guias foi concluída há mais de um dia corrido e a guia ainda não foi encaminhada.',
        occurredAt: addDays(row.central_completed_at, 1), processId: row.id, patientName: row.patient_name, insuranceName: row.insurance_name,
        referenceUser: row.last_realmed_user || null, evidence: { limitDays: 1, elapsedDays: Math.floor(days(now, row.central_completed_at)) } })
  }

  for (const row of deadlines) {
    const elapsed = days(now, row.requested_at)
    const maximum = Number(row.authorization_max_days), recommended = Number(row.authorization_recommended_days)
    if (!maximum && !recommended) continue
    if (maximum && elapsed > maximum)
      add({ id: `AUTHORIZATION_MAX_OVERDUE:${row.authorization_item_id}`, type: 'AUTHORIZATION_MAX_OVERDUE', stage: 'authorizing', severity: 'critical',
        title: 'Prazo máximo do convênio excedido', detail: `${row.procedure_description}: a liberação ultrapassou o prazo máximo cadastrado.`, occurredAt: addDays(row.requested_at, maximum),
        evidenceDate: deadlineDate(row.requested_at, maximum),
        processId: row.process_id, patientName: row.patient_name, insuranceName: row.insurance_name, referenceUser: row.last_realmed_user || null,
        evidence: { procedure: row.procedure_description, elapsedDays: Math.floor(elapsed), recommendedDays: recommended || null, maxDays: maximum } })
    else if (recommended && elapsed > recommended)
      add({ id: `AUTHORIZATION_RECOMMENDED_OVERDUE:${row.authorization_item_id}`, type: 'AUTHORIZATION_RECOMMENDED_OVERDUE', stage: 'authorizing',
        title: 'Prazo recomendado do convênio excedido', detail: `${row.procedure_description}: a liberação ultrapassou o prazo recomendado cadastrado.`, occurredAt: addDays(row.requested_at, recommended),
        evidenceDate: deadlineDate(row.requested_at, recommended),
        processId: row.process_id, patientName: row.patient_name, insuranceName: row.insurance_name, referenceUser: row.last_realmed_user || null,
        evidence: { procedure: row.procedure_description, elapsedDays: Math.floor(elapsed), recommendedDays: recommended, maxDays: maximum || null } })
  }
  if (deadlines.some(row => !row.authorization_recommended_days && !row.authorization_max_days))
    limitations.push('Há procedimentos encaminhados sem prazo recomendado/máximo cadastrado no convênio; eles não foram classificados como atrasados.')

  const byPatient = new Map()
  for (const row of appointments) {
    const list = byPatient.get(String(row.patient_external_id)) || []
    list.push(row); byPatient.set(String(row.patient_external_id), list)
  }
  for (const list of byPatient.values()) list.sort((a, b) => asTime(a.start_at) - asTime(b.start_at))
  for (const [patientId, list] of byPatient) {
    const linked = processByExternal.get(patientId) || []
    for (const item of list) {
      if (item.is_session && item.status === 'finished') {
        const candidates = linked.filter(p => asTime(p.created_at) <= asTime(item.start_at) && !['DELIVERED', 'BILLED'].includes(p.billing_status))
        const process = candidates.length === 1 ? candidates[0] : null
        if (candidates.length > 1) limitations.push(`Há mais de um ciclo aberto para ${item.patient_name}; o atendimento ${item.external_id} não foi atribuído automaticamente a uma guia.`)
        if (process && !released.has(process.authorization_status))
          add({ id: `TREATMENT_WITHOUT_AUTHORIZATION:${item.external_id}`, type: 'TREATMENT_WITHOUT_AUTHORIZATION', stage: 'attendance', severity: 'critical',
            title: 'Atendimento finalizado sem liberação', detail: 'Há sessão finalizada na agenda e o único ciclo Realmed aberto correspondente não está liberado.', occurredAt: item.start_at,
            evidenceDate: asDate(item.service_date),
            processId: process.id, appointmentId: item.external_id, patientName: item.patient_name, insuranceName: process.insurance_name,
            agendaReference: agendaFor(item, owners), evidence: { authorizationStatus: process.authorization_status, schedule: item.schedule_name } })
      }
      if (item.is_session && ['missed', 'rescheduled'].includes(item.status)) {
        const isMiss = item.status === 'missed'
        appointmentChecks.push({
          id: `${isMiss ? 'MISS_WITHOUT_REPLACEMENT' : 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT'}:${item.external_id}`,
          type: isMiss ? 'MISS_WITHOUT_REPLACEMENT' : 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT', stage: 'attendance', severity: 'warning',
          title: isMiss ? 'Falta sem novo agendamento' : 'Remarcação sem novo agendamento',
          detail: isMiss
            ? 'A sessão consta como falta; o histórico do paciente será conferido para localizar um novo agendamento criado depois desse evento.'
            : 'A sessão consta como remarcada; o histórico do paciente será conferido para localizar um novo agendamento criado depois desse evento.',
          occurredAt: item.start_at, evidenceDate: asDate(item.service_date), appointmentId: item.external_id,
          patientExternalId: patientId, patientName: item.patient_name, agendaReference: agendaFor(item, owners),
          responsibleUser: null, responsibleUserId: null, responsibilityEvent: null, responsibilityAt: null,
          responsibilityBasis: null, responsibilityKind: null, referenceUser: null, processId: null, insuranceName: null,
          evidence: { current: item.bundle_current, total: item.bundle_total, schedule: item.schedule_name },
          correction: correctionPlan({ type: isMiss ? 'MISS_WITHOUT_REPLACEMENT' : 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT' }),
        })
      }
    }
    const finished = list.filter(item => item.status === 'finished' && (item.is_evaluation || item.is_session))
    for (let index = 1; index < finished.length; index++) {
      const current = finished[index], previous = finished[index - 1]
      if (current.is_session && !previous.is_evaluation && days(current.start_at, previous.start_at) > 30)
        add({ id: `SESSION_AFTER_30_DAY_GAP:${current.external_id}`, type: 'SESSION_AFTER_30_DAY_GAP', stage: 'attendance', severity: 'critical',
          title: 'Retorno após 30 dias sem nova avaliação', detail: 'Foi finalizada uma sessão após intervalo superior a 30 dias, sem avaliação finalizada entre os atendimentos.',
          occurredAt: current.start_at, evidenceDate: asDate(current.service_date), appointmentId: current.external_id, patientName: current.patient_name, agendaReference: agendaFor(current, owners),
          evidence: { gapDays: Math.floor(days(current.start_at, previous.start_at)), previousAppointmentId: previous.external_id } })
    }
  }

  const auditableSessions = appointments.filter(item => item.is_session && capacityAppointment.has(item.status))
  for (const item of auditableSessions.filter(row => row.is_fit_in))
    add({
      id: `FIT_IN_APPOINTMENT:${item.external_id}`,
      type: 'FIT_IN_APPOINTMENT', stage: 'capacity', severity: 'warning',
      title: 'Encaixe realizado',
      detail: 'O Stenci identificou este atendimento como encaixe temporário na agenda.',
      occurredAt: item.start_at, evidenceDate: asDate(item.service_date), appointmentId: item.external_id,
      patientName: item.patient_name, insuranceName: item.insurance_name,
      agendaReference: agendaFor(item, owners),
      evidence: { status: item.status, schedule: item.schedule_name, appointmentAt: item.start_at, explicitFitIn: true },
    })

  const capacityByDate = new Map()
  const capacityItems = new Map()
  for (const item of auditableSessions) {
    const date = asDate(item.service_date)
    const memberships = json(item.schedule_memberships).map(link => String(link.id))
    const scheduleIds = memberships.length ? memberships : [String(item.schedule_id)]
    for (const scheduleId of scheduleIds) {
      const key = `${date}:${scheduleId}`, list = capacityItems.get(key) || []
      list.push({ ...item, id: String(item.external_id), startDate: item.start_at })
      capacityItems.set(key, list)
    }
  }
  for (const snapshot of capacitySnapshots) {
    const date = asDate(snapshot.service_date)
    const list = capacityByDate.get(date) || []
    list.push(snapshot); capacityByDate.set(date, list)
  }
  for (const [date, snapshotRows] of capacityByDate) {
    const snapshots = snapshotRows.map(snapshot => {
      const scheduleId = String(snapshot.schedule_id)
      const items = capacityItems.get(`${date}:${scheduleId}`) || []
      const slots = json(snapshot.slots).map(value => typeof value === 'string' ? { startDate: value } : value)
      return { scheduleId, scheduleName: snapshot.schedule_name, items, slots }
    })
    for (const session of groupSessions(snapshots, date).filter(item => item.items.length > 6)) {
      const reference = session.items.find(item => item.is_fit_in) || session.items[6]
      add({
        id: `SESSION_OVER_CAPACITY:${session.id}`,
        type: 'SESSION_OVER_CAPACITY', stage: 'capacity', severity: 'critical',
        title: 'Horário com mais de 6 pacientes',
        detail: `A sessão de ${session.start_time} possui ${session.items.length} pacientes na mesma agenda.`,
        occurredAt: reference.start_at, evidenceDate: date, appointmentId: reference?.is_fit_in ? reference.external_id : null,
        patientName: `${session.items.length} pacientes`,
        agendaReference: owners.get(String(session.schedule_id)) || session.schedule_name || 'Agenda não vinculada',
        evidence: {
          patientCount: session.items.length,
          limit: 6,
          sessionStart: session.start_time,
          sessionEnd: session.end_time,
          schedule: session.schedule_name,
        },
      })
    }
  }
  if (auditableSessions.length && !capacitySnapshots.length)
    limitations.push('As posições da agenda ainda estão sendo recoletadas; encaixes explícitos já aparecem, mas sessões acima de seis pacientes aguardam a cobertura de capacidade.')

  const tomorrowCoverage = coverage.find(row => asDate(row.service_date) === tomorrow)
  if (tomorrowCoverage && asDate(tomorrowCoverage.last_success_at) === today) {
    for (const row of appointments.filter(item => asDate(item.service_date) === tomorrow && item.status === 'scheduled'))
      add({ id: `UNCONFIRMED_DAY_BEFORE:${row.external_id}`, type: 'UNCONFIRMED_DAY_BEFORE', stage: 'attendance',
        title: 'Atendimento de amanhã não confirmado', detail: 'A coleta atualizada hoje ainda mostra o agendamento de amanhã como agendado, e não confirmado.',
        occurredAt: now.toISOString(), evidenceDate: today, appointmentId: row.external_id, patientName: row.patient_name, agendaReference: agendaFor(row, owners),
        evidence: { appointmentAt: row.start_at, status: row.status } })
  } else limitations.push('A agenda de amanhã não possui coleta confirmada hoje; a auditoria não afirma ausência de confirmação na véspera.')

  limitations.push('Faltas e remarcações são reconciliadas pelo histórico individual do paciente: somente um agendamento novo, criado depois do evento e compatível com o tratamento, corrige a pendência.')
  limitations.push('A validação completa de blocos avaliação + 10 aguarda vínculo inequívoco entre atendimento, guia e série. Por enquanto, a regra automática cobre apenas retorno após mais de 30 dias sem nova avaliação.')
  limitations.push('A autoria Stenci é consultada na auditoria individual do agendamento. Quando o erro decorre da ausência de uma ação posterior, o sistema identifica apenas o autor do evento de origem e deixa essa condição explícita.')

  for (const alert of alerts) alert.correction = correctionPlan(alert)
  alerts.sort((a, b) => (a.severity === b.severity ? asTime(b.occurredAt) - asTime(a.occurredAt) : a.severity === 'critical' ? -1 : 1))
  return { alerts, appointmentChecks, limitations: [...new Set(limitations)] }
}

const serviceKeys = row => new Set(json(row?.services).map(item => `${item.type || ''}:${item.code || ''}`).filter(key => key !== ':'))
const compatibleTreatment = (source, target) => {
  const sourceKeys = serviceKeys(source), targetKeys = serviceKeys(target)
  if (sourceKeys.size && targetKeys.size) return [...sourceKeys].some(key => targetKeys.has(key))
  if (source?.scheduleId && target?.scheduleId && String(source.scheduleId) === String(target.scheduleId)) return true
  return Boolean(source?.professionalId && target?.professionalId && String(source.professionalId) === String(target.professionalId))
}

function reconcileAppointmentChecks(checks = [], histories = new Map()) {
  const open = [], corrected = [], unverified = []
  const byPatient = new Map()
  for (const check of checks) {
    const list = byPatient.get(String(check.patientExternalId)) || []
    list.push(check); byPatient.set(String(check.patientExternalId), list)
  }
  for (const [patientId, patientChecks] of byPatient) {
    const history = histories instanceof Map ? histories.get(patientId) : histories[patientId]
    const items = json(history?.items ?? history)
    if (!items.length) { unverified.push(...patientChecks); continue }
    const usedTargets = new Set()
    const prepared = patientChecks.map(check => {
      const source = items.find(item => String(item.appointmentId) === String(check.appointmentId))
      const statusAt = asTime(check.responsibilityAt || source?.updatedAt)
      return { check, source, statusAt }
    }).sort((a, b) => a.statusAt - b.statusAt || asTime(a.check.occurredAt) - asTime(b.check.occurredAt))
    for (const preparedCheck of prepared) {
      const { check, source, statusAt } = preparedCheck
      if (!source || !Number.isFinite(statusAt)) { unverified.push(check); continue }
      const target = items.filter(item =>
        String(item.appointmentId) !== String(check.appointmentId) &&
        !usedTargets.has(String(item.appointmentId)) &&
        activeAppointment.has(item.status) &&
        Number.isFinite(asTime(item.createdAt)) && asTime(item.createdAt) >= statusAt - HISTORY_TOLERANCE &&
        asTime(item.startDate) > statusAt - HISTORY_TOLERANCE && compatibleTreatment(source, item))
        .sort((a, b) => asTime(a.createdAt) - asTime(b.createdAt) || asTime(a.startDate) - asTime(b.startDate))[0]
      if (!target) {
        open.push({ ...check, lifecycleStatus: 'open', historyCheckedAt: history.collectedAt || null })
        continue
      }
      usedTargets.add(String(target.appointmentId))
      const isMiss = check.type === 'MISS_WITHOUT_REPLACEMENT'
      corrected.push({
        ...check,
        lifecycleStatus: 'corrected',
        title: isMiss ? 'Falta com novo agendamento' : 'Remarcação com novo agendamento',
        detail: `O histórico mostra um novo agendamento criado depois ${isMiss ? 'da falta' : 'da remarcação'}.`,
        correctedAt: target.createdAt,
        correctionDate: businessDate(target.createdAt),
        correctionAppointmentId: target.appointmentId,
        correctionAppointmentAt: target.startDate,
        correctionSchedule: target.scheduleName || null,
        correctionProfessional: target.professionalName || null,
        historyCheckedAt: history.collectedAt || null,
      })
    }
  }
  open.sort((a, b) => asTime(b.occurredAt) - asTime(a.occurredAt))
  corrected.sort((a, b) => asTime(b.correctedAt) - asTime(a.correctedAt))
  return { open, corrected, unverified }
}

async function reconcileAppointmentHistories(db, branchId, checks, { readBatch, now = new Date(), maxReads = 30, forceRefresh = false } = {}) {
  const patientIds = [...new Set(checks.map(row => row.patientExternalId).filter(Boolean).map(String))]
  if (!patientIds.length) return { open: [], corrected: [], limitations: [] }
  const rows = await db('stenci_patient_appointment_history_cache').where({ branch_id: branchId }).whereIn('patient_id', patientIds)
  const histories = new Map(rows.map(row => [String(row.patient_id), { items: json(row.items), collectedAt: row.collected_at }]))
  const staleBefore = now.getTime() - 60_000
  // Missing histories must always come first. Otherwise a forced refresh can
  // keep rereading the same cached patients and starve the remaining queue.
  const missing = patientIds.filter(id => !histories.has(id))
  const refreshable = patientIds.filter(id => histories.has(id) && (forceRefresh || asTime(histories.get(id).collectedAt) < staleBefore))
  const pending = [...missing, ...refreshable]
  const selected = pending.slice(0, maxReads)
  const limitations = []
  if (selected.length && readBatch) {
    try {
      const fetched = await readBatch(selected.map(patientId => ({ kind: 'patientAppointmentHistory', patientId })))
      const collectedAt = new Date(now)
      let failed = 0
      for (const result of fetched) {
        if (!result?.patientId || !Array.isArray(result.items)) { failed++; continue }
        histories.set(String(result.patientId), { items: result.items, collectedAt })
        await db('stenci_patient_appointment_history_cache').insert({ branch_id: branchId, patient_id: String(result.patientId), items: JSON.stringify(result.items), collected_at: collectedAt })
          .onConflict(['branch_id', 'patient_id']).merge({ items: JSON.stringify(result.items), collected_at: collectedAt })
      }
      if (failed) limitations.push(`${failed} histórico(s) de paciente não puderam ser atualizados no Stenci; o cache anterior foi preservado quando disponível.`)
    } catch {
      limitations.push('Não foi possível atualizar agora o histórico de agendamentos no Stenci; os históricos já coletados foram preservados.')
    }
  }
  if (pending.length > selected.length)
    limitations.push(`Há ${pending.length - selected.length} paciente(s) aguardando conferência do histórico; restrinja o período ou atualize novamente para completar a auditoria.`)
  const result = reconcileAppointmentChecks(checks, histories)
  if (result.unverified.length)
    limitations.push(`${result.unverified.length} ocorrência(s) não foram classificadas porque o histórico completo do paciente ainda não pôde ser conferido.`)
  const clean = row => { const copy = { ...row }; delete copy.patientExternalId; return copy }
  return { open: result.open.map(clean), corrected: result.corrected.map(clean), limitations }
}

function summarize(alerts) {
  const group = (key, label) => [...alerts.reduce((map, row) => {
    const value = key(row) || 'Não informado'; map.set(value, (map.get(value) || 0) + 1); return map
  }, new Map())].map(([name, value]) => ({ key: name, label: label ? label(name) : name, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'pt-BR'))
  return {
    total: alerts.length,
    critical: alerts.filter(row => row.severity === 'critical').length,
    byWeek: group(row => monday(row.evidenceDate || row.occurredAt)),
    byType: group(row => row.type, key => ({
      STENCI_EVALUATION_WITHOUT_TREATMENT: 'Avaliação fora da Gestão', GUIDE_CENTER_OVERDUE: 'Central acima de 2 dias',
      AUTHORIZATION_PENDING_OVERDUE: 'Liberação não encaminhada', AUTHORIZATION_MAX_OVERDUE: 'Prazo máximo excedido',
      AUTHORIZATION_RECOMMENDED_OVERDUE: 'Prazo recomendado excedido', TREATMENT_WITHOUT_AUTHORIZATION: 'Atendimento sem liberação',
      MISS_WITHOUT_REPLACEMENT: 'Falta sem novo agendamento', RESCHEDULE_WITHOUT_NEW_APPOINTMENT: 'Remarcação sem novo agendamento',
      SESSION_AFTER_30_DAY_GAP: 'Retorno após 30 dias', UNCONFIRMED_DAY_BEFORE: 'Sem confirmação na véspera',
      FIT_IN_APPOINTMENT: 'Encaixe realizado', SESSION_OVER_CAPACITY: 'Horário com mais de 6 pacientes',
    }[key] || key)),
    byStage: group(row => row.stage),
    byResponsibleUser: group(row => row.responsibleUser, name => name === 'Não informado' ? 'Não identificado' : name),
    byAgenda: group(row => row.agendaReference),
  }
}

async function enrichAppointmentActors(db, branchId, alerts, { readBatch, now = new Date(), maxReads = 30 } = {}) {
  const appointmentIds = [...new Set(alerts.map(row => row.appointmentId).filter(Boolean).map(String))]
  if (!appointmentIds.length) return { alerts, limitations: [] }
  const rows = await db('stenci_appointment_audit_cache').where({ branch_id: branchId }).whereIn('appointment_id', appointmentIds)
  const audits = new Map(rows.map(row => [String(row.appointment_id), { events: json(row.events), collectedAt: row.collected_at }]))
  const staleBefore = now.getTime() - 30 * 60_000
  const pending = appointmentIds.filter(id => !audits.has(id) || asTime(audits.get(id).collectedAt) < staleBefore)
  const selected = pending.slice(0, maxReads)
  const limitations = []
  if (selected.length && readBatch) {
    try {
      const fetched = await readBatch(selected.map(appointmentId => ({ kind: 'appointmentAudit', appointmentId })))
      const collectedAt = new Date(now)
      for (const result of fetched) {
        if (!result?.appointmentId || !Array.isArray(result.events)) continue
        const normalized = result.events.map(event => ({
          type: event.type, value: event.value, at: event.at,
          by: event.by ? { id: event.by.id || null, name: event.by.name } : null,
        }))
        audits.set(String(result.appointmentId), { events: normalized, collectedAt })
        await db('stenci_appointment_audit_cache').insert({ branch_id: branchId, appointment_id: String(result.appointmentId), events: JSON.stringify(normalized), collected_at: collectedAt })
          .onConflict(['branch_id', 'appointment_id']).merge({ events: JSON.stringify(normalized), collected_at: collectedAt })
      }
    } catch (error) {
      limitations.push('Não foi possível atualizar agora a autoria dos agendamentos no Stenci; os dados já coletados foram preservados.')
    }
  }
  if (pending.length > selected.length)
    limitations.push(`A consulta atual possui ${pending.length - selected.length} agendamento(s) sem autoria atualizada; restrinja o período para completar a identificação.`)
  applyAppointmentAuditActors(alerts, audits)
  if (alerts.some(row => row.appointmentId && !row.responsibleUser))
    limitations.push('Alguns alertas de agenda não possuem evento compatível com o erro na auditoria do Stenci; nesses casos, o responsável permanece não identificado.')
  return { alerts, limitations }
}

async function load(db, branchId, { now = new Date(), coverageFrom, coverageTo } = {}) {
  const today = localToday(now), start = new Date(Date.parse(`${today}T00:00:00Z`) - 366 * DAY).toISOString().slice(0, 10),
    end = new Date(Date.parse(`${today}T00:00:00Z`) + DAY).toISOString().slice(0, 10)
  const [processes, appointments, capacitySnapshots, coverage, deadlines, scheduleOwners] = await db.transaction(trx => Promise.all([
    trx('guide_processes as gp').join('patients as p', 'p.id', 'gp.patient_id')
      .leftJoin('patient_insurances as pi', 'pi.id', 'gp.patient_insurance_id').leftJoin('insurance_providers as provider', 'provider.id', 'pi.insurance_provider_id')
      .leftJoin('physiotherapy_evaluations as ev', 'ev.guide_process_id', 'gp.id')
      .whereNull('gp.deleted_at').select('gp.id', 'gp.created_at', 'gp.assessment_date', 'gp.continuation_of_id', 'gp.legacy_continuation', 'gp.authorization_status', 'gp.billing_status', 'p.full_name as patient_name',
        'p.external_id as patient_external_id', 'provider.name as insurance_name', 'ev.completed_at as evaluation_completed_at',
        trx.raw(`${stageCase} AS stage`), trx.raw("JSON_UNQUOTE(JSON_EXTRACT(gp.workflow_stages,'$.documents.completed_at')) AS central_completed_at"),
        trx.raw('(SELECT person.full_name FROM guide_process_history history JOIN users actor ON actor.id=history.user_id JOIN people person ON person.id=actor.person_id WHERE history.guide_process_id=gp.id ORDER BY history.created_at DESC,history.id DESC LIMIT 1) AS last_realmed_user')),
    trx('billing_stenci_appointments').where({ branch_id: branchId }).whereBetween('service_date', [start, end])
      .select('external_id', 'service_date', 'schedule_id', 'schedule_name', 'schedule_memberships', 'patient_external_id', 'patient_name', 'insurance_name', 'start_at', 'status',
        'is_evaluation', 'is_session', 'is_fit_in', 'bundle_current', 'bundle_total'),
    trx('billing_stenci_schedule_capacity').where({ branch_id: branchId }).whereBetween('service_date', [start, end])
      .select('service_date', 'schedule_id', 'schedule_name', 'slots', 'collected_at'),
    trx('billing_collection_days').where({ branch_id: branchId }).whereBetween('service_date', [start, end]),
    trx('guide_authorization_items as ai').join('guide_processes as gp', 'gp.id', 'ai.guide_process_id').join('patients as p', 'p.id', 'gp.patient_id')
      .leftJoin('users as actor', 'actor.id', 'ai.updated_by').leftJoin('people as person', 'person.id', 'actor.person_id')
      .leftJoin('patient_insurances as pi', 'pi.id', 'gp.patient_insurance_id').leftJoin('insurance_providers as provider', 'provider.id', 'pi.insurance_provider_id')
      .join('guide_process_procedures as gpp', 'gpp.guide_process_id', 'gp.id').join('procedures as pr', 'pr.id', 'gpp.procedure_id')
      .leftJoin('insurance_procedures as ipr', function () { this.on('ipr.insurance_provider_id', '=', 'provider.id').andOn('ipr.procedure_id', '=', 'pr.id') })
      .where('ai.status', 'IN_PROGRESS').whereNotNull('ai.requested_at').whereNull('gp.deleted_at')
      .whereRaw("pr.type = CASE ai.document_type WHEN 'CONSULTATION_GUIDE' THEN 'CONSULTATION' WHEN 'PHYSIOTHERAPY_GUIDE' THEN 'PHYSIOTHERAPY' WHEN 'ELECTROSTIMULATION' THEN 'ELECTROSTIMULATION' ELSE 'OTHER' END")
      .select('ai.id as authorization_item_id', 'ai.requested_at', 'gp.id as process_id', 'p.full_name as patient_name', 'provider.name as insurance_name',
        'pr.description as procedure_description', 'ipr.authorization_recommended_days', 'ipr.authorization_max_days', 'person.full_name as last_realmed_user'),
    trx('physiotherapy_rotation_agendas as a').join('professionals as p', 'p.id', 'a.professional_id').select('a.schedule_id', 'p.full_name as professional_name'),
  ]), { isolationLevel: 'repeatable read' })
  const result = analyze({ processes, appointments, capacitySnapshots, coverage, deadlines, scheduleOwners, now })
  const selectedCoverage = coverage.filter(row => (!coverageFrom || asDate(row.service_date) >= coverageFrom) && (!coverageTo || asDate(row.service_date) <= coverageTo))
  return { ...result, summary: summarize(result.alerts), generatedAt: now.toISOString(), coverage: {
    start: coverageFrom || start, end: coverageTo || end, collectedDays: selectedCoverage.filter(row => row.last_success_at).length,
    currentDays: selectedCoverage.filter(row => row.status === 'COMPLETE').length,
    lastSuccessAt: selectedCoverage.map(row => row.last_success_at).filter(Boolean).sort((a, b) => asTime(b) - asTime(a))[0] || null,
  } }
}

module.exports = {
  analyze,
  summarize,
  load,
  correctionPlan,
  resolvePeriod,
  applyAppointmentAuditActors,
  enrichAppointmentActors,
  reconcileAppointmentChecks,
  reconcileAppointmentHistories,
}
