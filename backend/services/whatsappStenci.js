const crypto = require('node:crypto')
const StenciClient = require('../../integrations/stenci/StenciClient')
const StenciService = require('../../integrations/stenci/StenciService')
const { getStenciConfig } = require('../../integrations/stenci/config')
const { withTransientStenci } = require('./transientStenciService')
const { serializePhysioStenci } = require('./physioStenciSession')
const { fail } = require('./whatsappAutomation')
const receptionRead = require('../../integrations/stenci/receptionAgendaRead')
const { expenseProfile } = require('../../integrations/stenci/receptionExpenseTerms')

const dateOnly = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value
const localDateTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) && dateOnly(value.slice(0, 10))
const id = value => typeof value === 'string' && /^[a-f0-9]{24,32}$/i.test(value)
const millis = value => Date.parse(String(value).length === 16 ? value + ':00-03:00' : String(value).match(/(?:Z|[+-]\d{2}:?\d{2})$/) ? value : value + '-03:00')
// Fit-ins may have equal start/end; an occupied point must still prevent a normal booking/block.
const overlaps = (row, start, end) => !['patient_canceled','professional_canceled','rescheduled'].includes(row.status)&&((millis(row.startDate)<end && millis(row.endDate)>start) || (Boolean(row.id||row.patient) && millis(row.startDate)===millis(row.endDate) && millis(row.startDate)>=start && millis(row.startDate)<end))
const phone = value => {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}
const patientPhone = value => phone(value?.phone || value?.mobile || value?.cellphone || value?.whatsapp || value?.contact?.phone || value?.contact?.mobile || value?.person?.phone || value?.person?.mobile)
const patientName = value => String(value?.name || value?.fullName || value?.person?.name || value?.person?.fullName || '').trim().slice(0, 180)
const publicAppointment = row => ({
  appointmentId: row?.id ? String(row.id) : null,
  key: row?.key ? String(row.key) : null,
  scheduleId: row?.scheduleId ? String(row.scheduleId) : null,
  startDate: row?.startDate || null,
  endDate: row?.endDate || null,
  status: row?.status || null,
  patientId: row?.patient?.id ? String(row.patient.id) : null,
  professionalId: row?.professional?.id ? String(row.professional.id) : null,
  bundleId: row?.bundleId ? String(row.bundleId) : null,
  bundle: row?.bundle && Number.isSafeInteger(row.bundle.current) && Number.isSafeInteger(row.bundle.total) ? { current: row.bundle.current, total: row.bundle.total } : null,
})

function createWhatsAppStenci({ env = process.env, configFactory = getStenciConfig, serviceFactory, logger = { error() {}, info() {}, warn() {}, debug() {} } } = {}) {
  function credentials() {
    const username = env.STENCI_FISIO_USERNAME || env.STENCI_BOOKING_USERNAME
    const password = env.STENCI_FISIO_PASSWORD || env.STENCI_BOOKING_PASSWORD
    if (!username || !password) throw fail('A conexão institucional do Stenci não está configurada.', 503, 'WHATSAPP_STENCI_CONNECTION_PENDING')
    return { username, password }
  }
  async function run(operation, checkActive) {
    const credential = credentials()
    return serializePhysioStenci(async () => {
      await checkActive?.()
      const config = configFactory()
      const client = serviceFactory ? null : new StenciClient({ config, logger, deadlineAt: Date.now() + 60000 })
      const service = serviceFactory ? serviceFactory(config) : new StenciService(client)
      return withTransientStenci(service, async () => {
        await service.authenticateUser(credential.username, credential.password, crypto.randomUUID().replace(/-/g, ''))
        await checkActive?.()
        return operation(service)
      }, logger)
    })
  }
  async function calendar(service, date, scheduleId) {
    const data = await service.client.request('/v1/calendar', { base: 'apiX', query: { type: 'elective', date, scheduleId } })
    if (!Array.isArray(data?.items) || data.hasMore || (Number.isFinite(data.total) && data.total > data.items.length)) throw fail('O Stenci retornou uma agenda inválida ou incompleta.', 502, 'STENCI_CALENDAR_INVALID')
    return data.items
  }
  async function appointment(service, locator) {
    if (!id(locator.appointmentId) || !id(locator.scheduleId) || !dateOnly(locator.date)) throw fail('Identificação do agendamento inválida.')
    const row = (await calendar(service, locator.date, locator.scheduleId)).find(item => String(item.id || '') === locator.appointmentId)
    if (!row) throw fail('O agendamento não foi localizado na agenda informada.', 404, 'STENCI_APPOINTMENT_NOT_FOUND')
    return row
  }
  async function availableTarget(service, target, maxMinutes = 120, planId = null) {
    if (!id(target.scheduleId) || !id(target.professionalId) || !localDateTime(target.startDate) || !localDateTime(target.endDate) || millis(target.endDate) <= millis(target.startDate) || millis(target.endDate) - millis(target.startDate) > maxMinutes * 60000) throw fail('Destino do agendamento inválido.')
    const rows = await calendar(service, target.startDate.slice(0, 10), target.scheduleId)
    const overlapping = rows.filter(row => overlaps(row,millis(target.startDate),millis(target.endDate)))
    if (!overlapping.length || overlapping.some(row => row.status !== 'available' || row.patient || row.id || row.isSlot !== false)) throw fail('O horário escolhido não está mais disponível.', 409, 'STENCI_SLOT_CONFLICT')
    let covered = millis(target.startDate)
    for (const row of overlapping.sort((a, b) => millis(a.startDate) - millis(b.startDate))) {
      if (planId && !row.available?.insurancePlans?.includes(planId)) throw fail('O plano do paciente não está disponível nesse horário.',409,'STENCI_PLAN_CONFLICT')
      if (millis(row.startDate) > covered) throw fail('A agenda não cobre todo o horário escolhido.', 409, 'STENCI_SLOT_CONFLICT')
      if (!Array.isArray(row.available?.professionals) || !row.available.professionals.some(item => String(item.id) === target.professionalId)) throw fail('O profissional não está disponível nesse horário.', 409, 'STENCI_PROFESSIONAL_CONFLICT')
      covered = Math.max(covered, millis(row.endDate))
    }
    if (covered < millis(target.endDate)) throw fail('A agenda não cobre todo o horário escolhido.', 409, 'STENCI_SLOT_CONFLICT')
    const professional = overlapping[0].available.professionals.find(item => String(item.id) === target.professionalId)
    const place = overlapping.find(row => row.placeId)?.placeId
    return { rows, professional: { id: target.professionalId, specialties: Array.isArray(professional.specialties) ? professional.specialties : [] }, placeId: typeof place === 'string' ? place : place?.id || null }
  }
  async function reconcileTarget(service, target, patientId, expectedId) {
    const rows = await calendar(service, target.startDate.slice(0, 10), target.scheduleId)
    const occupiedAtTarget = rows.filter(row => row.id && row.status !== 'available' && overlaps(row,millis(target.startDate),millis(target.endDate)))
    const matches = occupiedAtTarget.filter(row =>
      row.id && row.startDate === target.startDate && String(row.patient?.id || '') === String(patientId || '') && (!expectedId || String(row.id) === String(expectedId)))
    if (matches.length !== 1 || occupiedAtTarget.some(row => String(row.id) !== String(matches[0].id))) return null
    return matches[0]
  }
  async function reconcileFitIn(service, target, patientId, expectedId) {
    const rows = await calendar(service, target.startDate.slice(0, 10), target.scheduleId)
    const matches = rows.filter(row => row.id && row.isSlot === true && row.startDate === target.startDate &&
      String(row.patient?.id || '') === String(patientId || '') && (!expectedId || String(row.id) === String(expectedId)))
    return matches.length === 1 ? matches[0] : null
  }
  const createBodyFrom = (source, target, professional, placeId) => ({
    scheduleId: target.scheduleId,
    startDate: target.startDate,
    endDate: target.endDate,
    professional,
    patient: source.patient,
    insurance: source.insurance,
    status: ['scheduled', 'confirmed'].includes(source.status) ? source.status : 'scheduled',
    expenses: Array.isArray(source.expenses) ? source.expenses : [],
    arrivedAt: null,
    notes: source.notes || '',
    slot: false,
    reserves: source.reserves ?? 1,
    indicated: source.indicated ?? null,
    asoClient: source.asoClient ?? null,
    type: source.type ?? null,
    markerId: source.markerId ?? null,
    placeId: placeId || source.placeId || null,
    attendanceMode: source.attendanceMode || 'in_person',
  })
  const createFitInBodyFrom = (source, target) => ({
    scheduleId: target.scheduleId,
    startDate: target.startDate,
    endDate: target.startDate,
    professional: source.professional,
    patient: source.patient,
    insurance: source.insurance,
    status: 'scheduled',
    expenses: Array.isArray(source.expenses) ? source.expenses : [],
    arrivedAt: null,
    notes: source.notes || '',
    slot: true,
    reserves: source.reserves ?? 1,
    indicated: source.indicated ?? null,
    asoClient: source.asoClient ?? null,
    type: source.type ?? null,
    markerId: source.markerId ?? null,
    placeId: source.placeId || null,
  })
  async function writeAndReconcile(target, patientId, writer) {
    let response
    try { response = await run(writer) } catch (error) {
      const reconciled = await run(service => reconcileTarget(service, target, patientId)).catch(() => null)
      if (reconciled) return publicAppointment(reconciled)
      throw error
    }
    const reconciled = await run(service => reconcileTarget(service, target, patientId, response?.id)).catch(() => null)
    if (!reconciled) throw fail('O Stenci respondeu, mas a gravação não pôde ser reconciliada na agenda.', 502, 'STENCI_WRITE_AMBIGUOUS')
    return publicAppointment(reconciled)
  }

  return {
    scheduleCatalog(){return run(async service=>{const data=await service.client.request('/v1/schedules',{base:'apiX',query:{limit:0,active:true,type:'elective'}});if(!Array.isArray(data?.items)||data.hasMore||(data.total!=null&&Number(data.total)!==data.items.length))throw fail('Lista de agendas incompleta.',502,'STENCI_SCHEDULES_INCOMPLETE');return data.items.filter(r=>id(r.id)).map(r=>({scheduleId:String(r.id),scheduleName:String(r.name||''),placeId:r.place?.id||null,placeName:r.place?.name||null}))})},
    lookupPatient(cpf){return run(async service=>{
      const found=new Map(),digits=x=>String(x||'').replace(/\D/g,'')
      for(let offset=0;offset<1000;offset+=100){const data=await service.searchPatients(cpf,{limit:100,offset});if(!Array.isArray(data?.items)||typeof data.hasMore!=='boolean')throw fail('Consulta de paciente incompleta.',502,'PATIENT_LOOKUP_INCOMPLETE')
        for(const row of data.items)if(row.identity?.type==='cpf'&&digits(row.identity.value)===cpf){if(!id(row.id)||!dateOnly(String(row.birthDate||'').slice(0,10)))throw fail('Cadastro exige conferência da recepção.',409,'PATIENT_LOOKUP_REVIEW');found.set(row.id,{id:row.id,name:patientName(row),birthDate:String(row.birthDate).slice(0,10)})}
        if(found.size>1)throw fail('Cadastro exige conferência da recepção.',409,'PATIENT_LOOKUP_REVIEW')
        if(!data.hasMore)return [...found.values()][0]||null
        if(!data.items.length)break
      }throw fail('Consulta de paciente incompleta.',502,'PATIENT_LOOKUP_INCOMPLETE')
    })},
    ready() { try { credentials(); return true } catch { return false } },
    patient(patientId) {
      if (!id(patientId)) throw fail('Paciente Stenci inválido.')
      return run(async service => {
        const patient = await service.client.request(`/v1/patients/${patientId}`, { base: 'apiX' })
        if (!patient?.id || String(patient.id) !== patientId) throw fail('O Stenci não confirmou o paciente.', 502, 'STENCI_PATIENT_INVALID')
        const insurance = patient.patient?.insurance
        return { id: String(patient.id), name: patientName(patient.patient || patient), phone: patientPhone(patient.patient || patient), planId: insurance?.planId || insurance?.plan?.id ? String(insurance.planId || insurance.plan.id) : null, insuranceId: insurance?.id ? String(insurance.id) : null }
      })
    },
    inspectSchedulePeriod(target) {
      if (!id(target.scheduleId) || !id(target.professionalId) || !localDateTime(target.startDate) || !localDateTime(target.endDate) || millis(target.endDate) <= millis(target.startDate) || millis(target.endDate) - millis(target.startDate) > 24 * 60 * 60000) throw fail('Período do bloqueio inválido.')
      return run(async service => {
        const rows = await calendar(service, target.startDate.slice(0, 10), target.scheduleId)
        const overlapping = rows.filter(row => overlaps(row,millis(target.startDate),millis(target.endDate)))
        if (!overlapping.length) throw fail('A agenda não cobre o período solicitado.', 409, 'STENCI_BLOCK_PERIOD_MISSING')
        const occupied = [...new Map(overlapping.filter(row => row.id && row.patient?.id && !['available', 'blocked', 'professional_canceled', 'patient_canceled'].includes(row.status)).map(row => [String(row.id), row])).values()]
        const blocked = overlapping.filter(row => row.id && row.status === 'blocked')
        const appointments = []
        for (const row of occupied) {
          const patientId = String(row.patient.id)
          let detail = null
          try { detail = await service.client.request(`/v1/patients/${patientId}`, { base: 'apiX' }) } catch {}
          const patient = detail || row.patient
          appointments.push({
            appointmentId: String(row.id), patientId,
            patientName: patientName(patient) || patientName(detail?.patient) || patientName(row.patient) || 'Paciente sem nome',
            phone: patientPhone(patient) || patientPhone(detail?.patient) || patientPhone(row.patient),
            scheduleId: String(row.scheduleId || target.scheduleId),
            professionalId: row.professional?.id ? String(row.professional.id) : target.professionalId,
            startDate: row.startDate, endDate: row.endDate, status: row.status,
            bundleId:row.bundleId||null,placeId:row.placeId||null,
          })
        }
        return { target, appointments, blocked: blocked.map(publicAppointment), checkedAt: new Date().toISOString() }
      })
    },
    calendars(date, scheduleIds) { return this.availability([date], scheduleIds) },
    availability(dates, scheduleIds) {
      if (!Array.isArray(dates) || !dates.length || dates.length > 20 || dates.some(value => !dateOnly(value)) || !Array.isArray(scheduleIds) || !scheduleIds.length || scheduleIds.length > 10 || scheduleIds.some(value => !id(value)) || dates.length * scheduleIds.length > 60) throw fail('Datas ou agendas inválidas.')
      return run(async service => {
        const result = []
        for (const date of dates) for (const scheduleId of scheduleIds) {
          const items = await calendar(service, date, scheduleId)
          result.push({ date, scheduleId, items: items.map(row => ({
            id: row.id ? String(row.id) : null,
            key: row.key ? String(row.key) : null,
            refKey: row.refKey ? String(row.refKey) : null,
            startDate: row.startDate,
            endDate: row.endDate,
            status: row.status,
            isSlot: row.isSlot,
            occupied: Boolean(row.patient || (row.id && row.status !== 'available')),
            professionalId: row.professional?.id ? String(row.professional.id) : null,
            planIds: Array.isArray(row.available?.insurancePlans) ? row.available.insurancePlans.map(String) : [],
            professionals: Array.isArray(row.available?.professionals) ? row.available.professionals.filter(item => item?.id).map(item => ({ id: String(item.id), name: String(item.name || ''), council: item.council || null, specialty: item.specialty || null })) : [],
          })) })
        }
        return result
      })
    },
    history(patientId) {
      if (!id(patientId)) throw fail('Paciente Stenci inválido.')
      return run(async service => {
        const data = await service.client.request('/v1/appointments', { base: 'api', query: { patientId, startDateTime: '2020-01-01', limit: 0, offset: 0 } })
        if (!Array.isArray(data?.items) || data.hasMore || data.items.length > 5000 || (data.total!=null&&Number.isFinite(Number(data.total)) && Number(data.total) !== data.items.length))
          throw fail('O Stenci retornou um histórico de agendamentos incompleto.', 502, 'STENCI_APPOINTMENT_HISTORY_INVALID')
        const items = data.items.map(row => ({
          appointmentId: row?.id ? String(row.id) : null,
          patientId: row?.patient?.id ? String(row.patient.id) : null,
          scheduleId: row?.schedule?.id ? String(row.schedule.id) : row?.scheduleId ? String(row.scheduleId) : null,
          scheduleName: typeof row?.schedule?.name === 'string' ? row.schedule.name.slice(0, 180) : null,
          professionalId: row?.professional?.id ? String(row.professional.id) : null,
          professionalName: typeof row?.professional?.name === 'string' ? row.professional.name.slice(0, 180) : null,
          startDate: row?.startDate || null,
          endDate: row?.endDate || null,
          status: typeof row?.status === 'string' ? row.status : null,
          slot: row?.slot === true,
          planId: row?.insurance?.planId || row?.insurance?.plan?.id ? String(row.insurance.planId || row.insurance.plan.id) : null,
        })).filter(row => id(row.appointmentId) && row.patientId === patientId && id(row.scheduleId) && row.startDate && row.status)
        if(items.length!==data.items.length)throw fail('O histórico contém agendamentos sem identificação completa.',502,'STENCI_APPOINTMENT_HISTORY_INVALID')
        return { items, total: items.length, fetchedAt: new Date().toISOString() }
      })
    },
    readAppointment(locator, { includeContact = false } = {}) {
      return run(async service => {
        const source = await appointment(service, locator), result = publicAppointment(source)
        if (!includeContact || !source.patient?.id) return result
        const person = await service.client.request(`/v1/patients/${source.patient.id}`, { base:'apiX' })
        return {...result,patientName:patientName(person)||patientName(person?.patient)||patientName(source.patient),phone:patientPhone(person)||patientPhone(person?.patient)||patientPhone(source.patient),contactChecked:true}
      })
    },
    async setStatus(locator, status, expectedPatientId = null, { futureOnly = false } = {}) {
      if (!['scheduled', 'confirmed', 'patient_canceled', 'professional_canceled'].includes(status)) throw fail('Situação de agendamento não permitida.')
      let response,attempted=false
      try {
        response = await run(async service => {
          const source = await appointment(service, locator)
          if (expectedPatientId && String(source.patient?.id || '') !== String(expectedPatientId)) throw fail('O agendamento não pertence ao paciente deste caso.', 409, 'ABSENCE_PATIENT_MISMATCH')
          if (status === 'confirmed' && !['scheduled', 'confirmed'].includes(source.status)) throw fail('Este agendamento não aceita mais confirmação.', 409, 'STENCI_CONFIRMATION_NOT_ACTIVE')
          if (futureOnly && (millis(source.startDate) <= Date.now() || !['scheduled', 'confirmed', status].includes(source.status))) throw fail('O agendamento já começou ou não pode ser cancelado neste fluxo.', 409, 'ABSENCE_APPOINTMENT_NOT_FUTURE')
          if (source.status === status) return source
          attempted=true
          return service.client.request(`/v1/appointments/${locator.appointmentId}`, { base: 'apiX', method: 'PUT', body: { status, arrivedAt: null } })
        })
      } catch (error) {
        const current = await this.readAppointment(locator).catch(() => null)
        if (current?.status === status && (!expectedPatientId || current.patientId === expectedPatientId)) return current
        if(attempted)throw fail('A alteração foi iniciada e precisa de conferência. Consulte a operação antes de repetir.',502,'STENCI_WRITE_AMBIGUOUS')
        throw error
      }
      const current = await this.readAppointment(locator).catch(() => null)
      if (current?.status !== status || (expectedPatientId && current.patientId !== expectedPatientId) || String(response?.id || '') !== locator.appointmentId) throw fail('A alteração de situação não pôde ser reconciliada.', 502, 'STENCI_WRITE_AMBIGUOUS')
      return current
    },
    replicateAppointment(locator, target, expectedPatientId = null, { sourceStatus, expectedMembers, appendOnly, preservePastSource, expectedExpenseTerms } = {}) {
      return run(service => require('./whatsappSeriesReplication').replicate({ service, locator, target, expectedPatientId, sourceStatus, expectedMembers, appendOnly, preservePastSource, expectedExpenseTerms, appointment, calendar, availableTarget, millis, publicAppointment }))
    },
    receptionHistory(patientId, checkActive) {
      return run(service => receptionRead.readHistory(service.client, patientId), checkActive)
    },
    receptionAppointment(locator) {
      return run(async service => {
        try { return receptionRead.projectAppointment(await appointment(service, locator)) }
        catch (error) { if (error.code !== 'STENCI_APPOINTMENT_NOT_FOUND') throw error; return null }
      })
    },
    receptionDay(date) {
      return run(service => receptionRead.readDay(service.client, date))
    },
    receptionSeries(locator, patientId, bundleId, checkActive) {
      return run(async service => {
        const source = await appointment(service, locator)
        if (source.patient?.id !== patientId || source.bundleId !== bundleId) throw fail('O paciente ou a série mudou no Stenci.', 409, 'RECEPTION_PROPOSAL_CHANGED')
        const series = await require('./whatsappSeriesReplication').readSeries(service, source, calendar, checkActive)
        return series.items.map(row => ({ ...receptionRead.projectAppointment(row), ...expenseProfile(row) }))
      }, checkActive)
    },
    receptionReplacementTarget(target, patientId) {
      return run(async service => {
        if (!id(target?.scheduleId) || !id(patientId) || !localDateTime(target.startDate) || target.date !== target.startDate.slice(0, 10))
          throw fail('O horário da tentativa anterior está incompleto.', 409, 'RECEPTION_REPLACEMENT_RECOVERY_UNVERIFIED')
        const rows = await calendar(service, target.date, target.scheduleId)
        return rows.filter(row => row.patient?.id === patientId && millis(row.startDate) === millis(target.startDate))
          .map(row => receptionRead.projectAppointment(row))
      })
    },
    receptionSlots(rows, count, now = new Date(), excluded = () => false, options = {}) {
      const planner = require('./receptionAuditSlots')
      const dates = planner.recurrence(rows, now, options)
      return run(async service => {
        const targets = []
        for (const [index, candidate] of dates.entries()) {
          await options.onProgress?.({ date: candidate.date, index: index + 1, total: dates.length, found: targets.length, needed: count })
          const day = await calendar(service, candidate.date, rows[0].scheduleId)
          const option = planner.pickSlot(day, rows, candidate, overlaps, excluded)
          if (option) targets.push(option)
          else if (options.onFitIn) {
            const fitIn = planner.fitInOption(day, rows[0], candidate, excluded)
            if (fitIn) options.onFitIn(fitIn)
          }
          if (targets.length === count) break
        }
        return targets
      }, options.checkActive)
    },
    receptionVerifySlots(rows, targets) {
      return run(async service => {
        for (const target of targets) {
          const available = await availableTarget(service, target, 120, rows[0].planId)
          if (!available.professional.specialties.includes(rows[0].specialty) ||
              (rows[0].placeId && available.placeId && available.placeId !== rows[0].placeId))
            throw fail('A especialidade ou a unidade da vaga mudou.', 409, 'RECEPTION_PROPOSAL_CHANGED')
        }
      })
    },
    receptionSetStatus(expected, status, mode) {
      const locator = { appointmentId: expected.id, date: expected.date, scheduleId: expected.scheduleId }
      const rules = require('./receptionAuditRules')
      let attempted = false
      return run(async service => {
        const read = async () => {
          try {
            return receptionRead.projectAppointment(await appointment(service, locator))
          } catch (error) {
            if (error.code !== 'STENCI_APPOINTMENT_NOT_FOUND') throw error
            const day = await receptionRead.readDay(service.client, locator.date)
            const row = day.items.find(item => item.id === expected.id && item.scheduleId === expected.scheduleId)
            if (!row) throw error
            return row
          }
        }
        const current = await read()
        const now = new Date()
        if (!rules.sameScope(current, expected) || current.bundleId !== expected.bundleId ||
            !rules.booked.has(current.status) || (mode === 'future' ? !rules.inFuture(current, now) : !rules.past(current, now)) ||
            ((mode === 'future' || status === 'missed') && current.arrived))
          throw fail('O agendamento mudou após a conferência.', 409, 'RECEPTION_PROPOSAL_CHANGED')
        const allowed = mode === 'future' ? ['patient_canceled', 'professional_canceled'] : ['missed', 'rescheduled', 'patient_canceled', 'professional_canceled', 'finished']
        if (!allowed.includes(status)) throw fail('Situação de correção inválida.', 422, 'RECEPTION_STATUS_INVALID')
        attempted = true
        try {
          await service.client.request('/v1/appointments/' + expected.id, {
            base: 'apiX', method: 'PUT', query: { toCalendar: true },
            body: status === 'finished' ? { status } : { status, arrivedAt: null },
          })
        } catch {
          // A timeout can happen after Stenci accepted the transition.
        }
        const changed = await read().catch(() => null)
        if (!changed || changed.status !== status || !rules.sameScope({ ...changed, status: expected.status }, expected) || changed.bundleId !== expected.bundleId)
          throw fail('A alteração precisa ser conferida no Stenci antes de outra tentativa.', 502, 'STENCI_WRITE_AMBIGUOUS')
        return changed
      }).catch(error => {
        if (attempted && error.code !== 'STENCI_WRITE_AMBIGUOUS')
          throw fail('A alteração precisa ser conferida no Stenci antes de outra tentativa.', 502, 'STENCI_WRITE_AMBIGUOUS')
        throw error
      })
    },
    async copyAppointment(locator, target, expectedPatientId = null, requireActive = false) {
      const source = await run(service => appointment(service, locator))
      if (!source.patient?.id) throw fail('O agendamento original não possui paciente confirmado.', 409, 'STENCI_SOURCE_INCOMPLETE')
      if (expectedPatientId && String(source.patient.id) !== String(expectedPatientId)) throw fail('O agendamento informado não pertence ao paciente deste caso.', 409, 'RESUMPTION_PATIENT_MISMATCH')
      return writeAndReconcile(target, source.patient.id, async service => {
        const fresh = await appointment(service, locator)
        if (expectedPatientId && String(fresh.patient?.id || '') !== String(expectedPatientId)) throw fail('O agendamento informado não pertence ao paciente deste caso.', 409, 'RESUMPTION_PATIENT_MISMATCH')
        const planId = fresh.insurance?.planId || fresh.insurance?.plan?.id
        if (requireActive && (!['scheduled','confirmed'].includes(fresh.status) || !planId)) throw fail('O agendamento mudou ou precisa de conferência do plano.',409,'STENCI_RESCHEDULE_SOURCE_INACTIVE')
        const available = await availableTarget(service, target, 120, requireActive ? planId : null)
        const body = createBodyFrom(fresh, target, available.professional, available.placeId)
        return service.client.request('/v1/appointments', { base: 'apiX', method: 'POST', query: { toCalendar: true }, body })
      })
    },
    async copyAppointmentFitIn(locator, target, expectedPatientId = null) {
      if (!id(target.scheduleId) || !id(target.professionalId) || !localDateTime(target.startDate) || target.endDate !== target.startDate)
        throw fail('Destino do encaixe inválido.')
      const source = await run(service => appointment(service, locator))
      if (!source.patient?.id || !source.professional?.id) throw fail('O agendamento original não possui paciente e profissional confirmados.', 409, 'STENCI_SOURCE_INCOMPLETE')
      if (expectedPatientId && String(source.patient.id) !== String(expectedPatientId)) throw fail('O agendamento informado não pertence ao paciente deste alerta.', 409, 'AUDIT_PATIENT_MISMATCH')
      if (String(source.scheduleId || '') !== target.scheduleId || String(source.professional.id) !== target.professionalId)
        throw fail('O encaixe precisa permanecer na mesma agenda e com o mesmo profissional.', 409, 'AUDIT_FIT_IN_TARGET_MISMATCH')
      let response
      try {
        response = await run(async service => {
          const fresh = await appointment(service, locator)
          if (String(fresh.patient?.id || '') !== String(source.patient.id) || String(fresh.professional?.id || '') !== target.professionalId)
            throw fail('O agendamento original mudou no Stenci. Atualize a sugestão.', 409, 'AUDIT_SOURCE_CHANGED')
          const rows = await calendar(service, target.startDate.slice(0, 10), target.scheduleId)
          const planId = fresh.insurance?.planId || fresh.insurance?.plan?.id
          const normal = rows.some(row => row.status === 'available' && !row.patient && !row.id && row.isSlot === false &&
            Array.isArray(row.available?.professionals) && row.available.professionals.some(item => String(item.id) === target.professionalId) &&
            (!planId || (Array.isArray(row.available?.insurancePlans) && row.available.insurancePlans.map(String).includes(String(planId)))))
          if (normal) throw fail('Existe horário normal disponível para esse profissional. Atualize a sugestão antes de criar um encaixe.', 409, 'STENCI_NORMAL_SLOT_AVAILABLE')
          const sameMinute = rows.some(row => row.startDate === target.startDate && row.status !== 'available' && row.id)
          if (!sameMinute) throw fail('O horário habitual não está presente na agenda selecionada.', 409, 'STENCI_FIT_IN_POSITION_MISSING')
          return service.client.request('/v1/appointments', { base: 'apiX', method: 'POST', query: { toCalendar: true }, body: createFitInBodyFrom(fresh, target) })
        })
      } catch (error) {
        const reconciled = await run(service => reconcileFitIn(service, target, source.patient.id)).catch(() => null)
        if (reconciled) return publicAppointment(reconciled)
        throw error
      }
      const reconciled = await run(service => reconcileFitIn(service, target, source.patient.id, response?.id)).catch(() => null)
      if (!reconciled) throw fail('O Stenci respondeu, mas o encaixe não pôde ser reconciliado na agenda.', 502, 'STENCI_WRITE_AMBIGUOUS')
      return publicAppointment(reconciled)
    },
    replacementOptions(locator,input={}) {
      return run(async service=>{
        const source=await appointment(service,locator)
        if(!['scheduled','confirmed','missed','patient_canceled','rescheduled'].includes(source.status))throw fail('Esta ocorrência não aceita reposição.',409,'STENCI_REPLACEMENT_SOURCE_INVALID')
        const series=await require('./whatsappSeriesReplication').readSeries(service,source,calendar),planning=require('./whatsappReplacementPlanning'),context=planning.context(series,source)
        if(!context.patternConfirmed&&!input.weekdays)return {context,items:[],requiresPatientPreference:true,reserved:false,bookingEnabled:false}
        const dates=planning.candidates(context,input),items=[],duration=millis(source.endDate)-millis(source.startDate),planId=source.insurance?.planId||source.insurance?.plan?.id
        if(!planId||!Number.isFinite(duration)||duration<=0||duration>120*60000)throw fail('Confira plano e duração da série.',409,'STENCI_RESCHEDULE_SOURCE_INCOMPLETE')
        for(const candidate of dates){const rows=await calendar(service,candidate.date,locator.scheduleId)
          for(const row of rows){if(row.startDate!==candidate.startDate||row.status!=='available'||row.id||row.patient||row.isSlot!==false||millis(row.endDate)-millis(row.startDate)!==duration||!row.available?.insurancePlans?.includes(planId)||!row.available?.professionals?.some(p=>String(p.id)===String(source.professional.id)))continue
            if(rows.some(other=>other!==row&&overlaps(other,millis(row.startDate),millis(row.endDate))))continue
            items.push({date:candidate.date,scheduleId:locator.scheduleId,professionalId:source.professional.id,startDate:row.startDate,endDate:row.endDate})
          }
        }
        return {context,items,reserved:false,bookingEnabled:!context.blockers.some(x=>x!=='PATTERN_NEEDS_PATIENT_CHOICE'),fitInSupported:false,checkedAt:new Date().toISOString()}
      })
    },
    async rescheduleAvailability(locator, dates) {
      if (!Array.isArray(dates) || !dates.length || dates.length > 7 || dates.some(d => !dateOnly(d))) throw fail('Informe de 1 a 7 datas válidas.')
      return run(async service => {
        const source = await appointment(service, locator)
        if (!source.patient?.id || !source.professional?.id || !['scheduled','confirmed','missed','patient_canceled','rescheduled'].includes(source.status)) throw fail('O agendamento não aceita consulta de reposição.',409,'STENCI_RESCHEDULE_SOURCE_INACTIVE')
        const planId = source.insurance?.planId || source.insurance?.plan?.id
        const duration = millis(source.endDate)-millis(source.startDate)
        if (!planId || !Number.isFinite(duration) || duration<=0 || duration>120*60000) throw fail('Confira o plano e a duração do agendamento na recepção.',409,'STENCI_RESCHEDULE_SOURCE_INCOMPLETE')
        const items=[]
        for(const date of [...new Set(dates)]) {
          const rows=await calendar(service,date,locator.scheduleId)
          if(rows.some(r=>!Number.isFinite(millis(r.startDate))||!Number.isFinite(millis(r.endDate)))) throw fail('A agenda retornou horários incompletos.',502,'STENCI_CALENDAR_INVALID')
          for(const row of rows) {
            if(row.scheduleId!==locator.scheduleId||row.status!=='available'||row.id||row.patient||row.isSlot!==false||millis(row.startDate)<=Date.now()||millis(row.endDate)-millis(row.startDate)!==duration||!row.available?.insurancePlans?.includes(planId)||!row.available?.professionals?.some(p=>String(p.id)===String(source.professional.id))) continue
            const overlap=rows.some(other=>other!==row&&overlaps(other,millis(row.startDate),millis(row.endDate)))
            if(overlap)continue
            items.push({date,scheduleId:locator.scheduleId,professionalId:String(source.professional.id),startDate:row.startDate,endDate:row.endDate})
          }
        }
        return {source:publicAppointment(source),durationMinutes:duration/60000,items,checkedAt:new Date().toISOString(),reserved:false,sameSchedule:true,sameProfessional:true}
      })
    },
    async rescheduleAppointment(locator, target) {
      const source = await run(service => appointment(service, locator))
      if (!source.patient?.id) throw fail('O agendamento original não possui paciente confirmado.', 409, 'STENCI_SOURCE_INCOMPLETE')
      if (!['scheduled','confirmed'].includes(source.status)) throw fail('O agendamento não está ativo para remarcação.',409,'STENCI_RESCHEDULE_SOURCE_INACTIVE')
      if(source.bundleId||source.bundle?.total>1)throw fail('Para sessões de uma série, use a reposição no final preservando a origem.',409,'STENCI_SERIES_REPLACEMENT_REQUIRED')
      if (target.scheduleId === locator.scheduleId) {
        return writeAndReconcile(target, source.patient.id, async service => {
          const fresh = await appointment(service, locator)
          if (!['scheduled','confirmed'].includes(fresh.status) || String(fresh.patient?.id)!==String(source.patient.id)) throw fail('O agendamento mudou durante a conferência.',409,'STENCI_RESCHEDULE_SOURCE_INACTIVE')
          const planId = fresh.insurance?.planId || fresh.insurance?.plan?.id
          if (!planId) throw fail('Confira o plano do agendamento antes de remarcar.',409,'STENCI_RESCHEDULE_SOURCE_INCOMPLETE')
          const available = await availableTarget(service, target, 120, planId)
          return service.client.request(`/v1/appointments/${locator.appointmentId}`, { base: 'apiX', method: 'PUT', body: { scheduleId: target.scheduleId, startDate: target.startDate, endDate: target.endDate, professional: available.professional, originalKey: fresh.key, status: fresh.status, slot: false } })
        })
      }
      const created = await this.copyAppointment(locator, target, String(source.patient.id), true)
      try { await this.setStatus(locator, 'professional_canceled') }
      catch (error) {
        const current = await this.readAppointment(locator).catch(() => null)
        if (current?.status !== 'professional_canceled') throw fail('O novo horário foi criado, mas o original ainda precisa ser cancelado por um atendente.', 409, 'STENCI_MOVE_PARTIAL')
      }
      return { ...created, sourceStatus: 'professional_canceled' }
    },
    async block(target, notes) {
      return writeAndReconcile(target, null, async service => {
        const available = await availableTarget(service, target, 24 * 60)
        return service.client.request('/v1/appointments', { base: 'apiX', method: 'POST', query: { toCalendar: true }, body: { scheduleId: target.scheduleId, startDate: target.startDate, endDate: target.endDate, professional: available.professional, type: null, status: 'blocked', notes: String(notes || '').slice(0, 500) } })
      })
    },
    async releaseBlock(locator) {
      const readAfterRelease = async () => {
        try { return await this.readAppointment(locator) }
        catch (error) {
          if (error.code === 'STENCI_APPOINTMENT_NOT_FOUND') return null
          throw error
        }
      }
      let source
      try { source = await run(service => appointment(service, locator)) }
      catch (error) { throw error }
      if (source.status !== 'blocked' || source.patient) throw fail('O agendamento informado não é um bloqueio livre da agenda.', 409, 'STENCI_BLOCK_RELEASE_MISMATCH')
      try {
        const response = await run(service => service.client.request(`/v1/appointments/${locator.appointmentId}`, { base: 'apiX', method: 'DELETE' }))
        if (response?.acknowledged !== true || Number(response?.deletedCount) !== 1) throw fail('O Stenci não confirmou a exclusão do bloqueio.', 502, 'STENCI_BLOCK_RELEASE_AMBIGUOUS')
      } catch (error) {
        const current = await readAfterRelease()
        if (current) throw error
      }
      const current = await readAfterRelease()
      if (current) throw fail('O bloqueio ainda aparece na agenda após a exclusão.', 502, 'STENCI_BLOCK_RELEASE_AMBIGUOUS')
      return { appointmentId: locator.appointmentId, scheduleId: locator.scheduleId, status: 'released', released: true }
    },
  }
}

module.exports = { createWhatsAppStenci, publicAppointment }
