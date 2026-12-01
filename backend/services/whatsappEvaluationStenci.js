// Contracts captured on 26/11/2026. No standalone patient POST and no default prices.
const rules = require('./evaluationBooking')
const { complete } = require('./evaluationBookingStenci')
const same = (a, b) => String(a || '') === String(b || '')
const stamp = value => rules.timestamp(value)
const ambiguous = () => rules.fail('A gravação precisa ser conferida na agenda. Não repita o agendamento.', 502, 'STENCI_WRITE_AMBIGUOUS')

function priceFrom(rows, serviceId, insurance) {
  const matches = rows.filter(x => same(x.expense?.id, serviceId) && same(x.insurance?.id, insurance.insuranceId) && same(x.insurance?.plan?.id, insurance.planId))
  if (matches.length !== 1) throw rules.fail('O valor deste procedimento precisa de conferência pela recepção.', 409, 'BOOKING_PRICE_REVIEW')
  const row = matches[0], d = row.definition
  if (!row.id || !row.code || !row.table?.id || !row.source || row.hasAggregates !== false || !row.expense?.specialty?.code || !d ||
      !['insuranceValue', 'particularValue'].every(k => typeof d[k] === 'number' && Number.isFinite(d[k]) && d[k] >= 0))
    throw rules.fail('A tabela não retornou valores completos para agendamento.', 409, 'BOOKING_PRICE_REVIEW')
  return { expense: { id: row.expense.id, code: row.code, name: row.expense.name, type: row.expense.type, specialty: row.expense.specialty }, totalInsurance: d.insuranceValue, totalParticular: d.particularValue, tableId: row.table.id, source: row.source, priceId: row.id }
}
function patientBody(context, details, insurance, current) {
  if (context.patient) {
    if (!same(current?.id, context.patient.externalId) || rules.digits(current.identity?.value) !== context.cpf || String(current.birthDate || '').slice(0, 10) !== details.birthDate)
      throw rules.fail('O cadastro mudou e precisa ser conferido pela recepção.', 409, 'BOOKING_PATIENT_REVIEW')
    // Existing registration is read-only; changes made in the conversation must not overwrite it.
    const fields = ['id','identity','secondaryIdentity','name','socialName','birthDate','gender','civilStatus','profession','phone','cellphone','email','notes','alert','motherName','fatherName']
    const result = Object.fromEntries(fields.filter(k => current[k] !== undefined).map(k => [k,current[k]]))
    if (current.address || current.addresses?.[0]) result.address = current.address || current.addresses[0]
    if (current.patient?.insurance || current.insurance) result.insurance = current.patient?.insurance || current.insurance
    if (current.patient?.cns !== undefined || current.cns !== undefined) result.cns = current.patient?.cns ?? current.cns
    return { ...result, canSave: false }
  }
  if (!['female', 'male'].includes(details.gender)) throw rules.fail('Informe o sexo biológico do novo cadastro.', 422, 'BOOKING_GENDER_REQUIRED')
  return { canSave: true, id: null, identity: { type: 'cpf', value: context.cpf }, secondaryIdentity: null,
    name: details.name, socialName: '', birthDate: details.birthDate, gender: details.gender, civilStatus: '', profession: null,
    phone: '', cellphone: details.phone, email: '', address: { id: '', type: '', postalCode: '', addressLine1: '', addressLine2: '', neighborhood: '', city: '', state: '' },
    notes: '', alert: '', cns: null, insurance: { id: insurance.insuranceId, planId: insurance.planId, record: details.cardNumber, validity: details.cardExpiry }, motherName: null, fatherName: null }
}
function assertReceipt(response, target, context, details, price) {
  const expense = response?.expenses?.find(x => same(x.expense?.id, price.expense.id))
  const pricing = expense?.pricing
  if (!response?.id || !response.patient?.id || response.status !== 'scheduled' || response.scheduleId !== target.scheduleId || response.startDate !== target.startDate || response.endDate !== target.endDate ||
      rules.digits(response.patient.identity?.value) !== context.cpf || String(response.patient.birthDate || '').slice(0, 10) !== details.birthDate ||
      (context.patient && !same(response.patient.id, context.patient.externalId)) ||
      !pricing?.priced || !same(pricing.tableId, price.tableId) || !same(pricing.expenseInsuranceId, price.priceId) ||
      expense.quantity !== 1 || expense.totalInsurance !== price.totalInsurance || expense.totalParticular !== price.totalParticular) throw ambiguous()
}
function reconciliation(rows, target, appointmentId) {
  const overlapping = rows.filter(x => x.id && stamp(x.startDate) < stamp(target.endDate) && stamp(x.endDate) > stamp(target.startDate))
  return overlapping.length === 1 && same(overlapping[0].id, appointmentId) && overlapping[0].status === 'scheduled' && overlapping[0].startDate === target.startDate && overlapping[0].endDate === target.endDate
}
function proposalChanges(a,b) {
  const fields=value=>({
    scheduleId:value.target?.scheduleId,professionalId:value.target?.professionalId,placeId:value.target?.placeId,
    startDate:value.target?.startDate,endDate:value.target?.endDate,specialty:value.target?.specialty,
    insuranceId:value.insurance?.insuranceId,planId:value.insurance?.planId,
    priceId:value.price?.priceId,tableId:value.price?.tableId,source:value.price?.source,
    expenseId:value.price?.expense?.id,expenseCode:value.price?.expense?.code,expenseType:value.price?.expense?.type,expenseSpecialty:value.price?.expense?.specialty?.code,
    totalInsurance:value.price?.totalInsurance,totalParticular:value.price?.totalParticular,
  });
  const left=fields(a),right=fields(b);
  return Object.keys(left).filter(key=>JSON.stringify(left[key])!==JSON.stringify(right[key]));
}
function createEvaluationWriter({ run, options, lookup, now = Date.now }) {
  async function calendar(service, date, scheduleId) {
    return complete(await service.client.request('/v1/calendar', { base: 'apiX', query: { type: 'elective', date, scheduleId } }))
  }
  async function proposal(service, settings, details, date, time, expectedTarget) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) throw rules.fail('Escolha um horário válido.')
    const catalogs = await options(service)
    rules.validateSelection(settings, catalogs)
    const insurance = catalogs.insurances.find(x => x.key === details.insuranceKey && settings.insuranceKeys.includes(x.key))
    if (!insurance) throw rules.fail('Convênio/plano indisponível para avaliação.')
    const serviceRow = catalogs.services.find(x => x.id === settings.serviceId)
    const raw = {}, calendars = {}
    for (const scheduleId of settings.scheduleIds) {
      raw[scheduleId] = await calendar(service, date, scheduleId)
      calendars[scheduleId] = raw[scheduleId].map(x => ({ scheduleId: x.scheduleId, startDate: x.startDate, endDate: x.endDate, status: x.status, occupied: Boolean(x.id || x.patient), isSlot: x.isSlot, planIds: x.available?.insurancePlans }))
    }
    if (!rules.makeGrid({ date, config: settings, options: catalogs, calendars, insuranceKey: details.insuranceKey, now: now() }).find(x => x.time === time)?.available)
      throw rules.fail('O horário escolhido não está mais disponível. Consulte outras opções.', 409, 'STENCI_SLOT_CONFLICT')
    const startDate = `${date}T${time}`, endDate = new Date(stamp(startDate) + 20 * 60000 - 3 * 3600000).toISOString().slice(0, 16)
    let target
    for (const scheduleId of settings.scheduleIds) {
      if (expectedTarget && expectedTarget.scheduleId !== scheduleId) continue
      if (!insurance.scheduleIds.includes(scheduleId) || !serviceRow.scheduleIds.includes(scheduleId)) continue
      // A single real 20-minute position is supported. Do not invent reserves over minute positions.
      const rows = raw[scheduleId].filter(x => stamp(x.startDate) < stamp(endDate) && stamp(x.endDate) > stamp(startDate))
      if (rows.length !== 1 || rows[0].startDate !== startDate || rows[0].endDate !== endDate || rows[0].id || rows[0].patient || rows[0].status !== 'available' || rows[0].isSlot !== false || !rows[0].available?.insurancePlans?.includes(insurance.planId)) continue
      const professionals = rows[0].available?.professionals || []
      if (professionals.length !== 1 || !professionals[0].id || professionals[0].specialties?.length !== 1) continue
      target = { scheduleId, startDate, endDate, professionalId: professionals[0].id, specialty: professionals[0].specialties[0], placeId: catalogs.schedules.find(x => x.id === scheduleId)?.placeId }
      break
    }
    if (!target) throw rules.fail('Esta grade precisa de conferência pela recepção antes do agendamento.', 409, 'BOOKING_POSITION_REVIEW')
    const prices = []
    for (let offset = 0; offset < 300; offset += 30) {
      const data = await service.client.request(`/v1/professionals/${target.professionalId}/expense-prices`, { base: 'apiX', query: { search: serviceRow.name, insuranceId: insurance.insuranceId, planId: insurance.planId, date, limit: 30, offset, scheduleId: target.scheduleId } })
      if (!Array.isArray(data?.items) || typeof data.hasMore !== 'boolean') throw rules.fail('Não foi possível consultar a tabela completa.', 502, 'BOOKING_PRICE_REVIEW')
      prices.push(...data.items)
      if (!data.hasMore) {
        const price = priceFrom(prices, settings.serviceId, insurance)
        if (price.expense.specialty.code !== target.specialty) throw rules.fail('Especialidade do valor e da agenda divergentes.', 409, 'BOOKING_PRICE_REVIEW')
        return { target, price, insurance }
      }
    }
    throw rules.fail('Não foi possível consultar a tabela completa.', 502, 'BOOKING_PRICE_REVIEW')
  }
  return {
    quote: (settings, details, date, time) => run(settings, service => proposal(service, settings, details, date, time)),
    book: (settings, context, quoted, validateConfig) => run(settings, async service => {
      const fresh = await proposal(service, settings, context.details, quoted.target.startDate.slice(0, 10), quoted.target.startDate.slice(11), quoted.target)
      const changedFields=proposalChanges(fresh,quoted)
      if (changedFields.length) throw Object.assign(rules.fail('O valor ou a agenda mudou. Revise a proposta antes de confirmar.', 409, 'BOOKING_PRICE_CHANGED'),{changedFields})
      const current = await lookup(service, context.cpf)
      if ((current?.externalId || null) !== (context.patient?.externalId || null)) throw rules.fail('O cadastro foi alterado ou criado em outra janela. Confira novamente.', 409, 'BOOKING_PATIENT_REVIEW')
      let patient = null
      if (current) patient = await service.client.request(`/v1/patients/${current.externalId}`, { base: 'apiX' })
      const registration = patientBody(context, context.details, fresh.insurance, patient)
      await validateConfig()
      const t = fresh.target, insurance = { id: fresh.insurance.insuranceId, planId: fresh.insurance.planId, record: context.details.cardNumber, validity: context.details.cardExpiry }
      const finalRows = (await calendar(service, t.startDate.slice(0, 10), t.scheduleId)).filter(x => stamp(x.startDate) < stamp(t.endDate) && stamp(x.endDate) > stamp(t.startDate))
      if (stamp(t.startDate) < now() + 2 * 3600000 || finalRows.length !== 1 || finalRows[0].status !== 'available' || finalRows[0].id || finalRows[0].patient || finalRows[0].isSlot !== false || finalRows[0].startDate !== t.startDate || finalRows[0].endDate !== t.endDate ||
          !finalRows[0].available?.insurancePlans?.includes(insurance.planId) || !finalRows[0].available?.professionals?.some(p => p.id === t.professionalId && p.specialties?.includes(t.specialty)))
        throw rules.fail('O horário mudou durante a conferência. Escolha outra opção.', 409, 'STENCI_SLOT_CONFLICT')
      const body = { scheduleId: t.scheduleId, startDate: t.startDate, endDate: t.endDate,
        professional: { id: t.professionalId, name: '', council: { record: '', name: '', state: '' }, specialty: t.specialty }, patient: registration, insurance,
        status: 'scheduled', expenses: [{ id: null, isNew: true, selected: true, accountId: null, expense: fresh.price.expense, return: false, quantity: 1, factor: 1, totalInsurance: fresh.price.totalInsurance, totalParticular: fresh.price.totalParticular }],
        arrivedAt: null, notes: '', slot: false, reserves: 1, indicated: null, asoClient: null, type: null, markerId: null, placeId: t.placeId || null, attendanceMode: 'in_person' }
      // From this point every failure is potentially a committed write, including logoff failure.
      context.writeAttempted = true
      let response
      try { response = await service.client.request('/v1/appointments', { base: 'apiX', method: 'POST', query: { toCalendar: true }, body }) } catch { throw ambiguous() }
      assertReceipt(response, t, context, context.details, fresh.price)
      if (!reconciliation(await calendar(service, t.startDate.slice(0, 10), t.scheduleId), t, response.id)) throw ambiguous()
      return { appointmentId: response.id, patientId: response.patient.id, scheduleId: t.scheduleId, professionalId: t.professionalId, startDate: t.startDate, endDate: t.endDate, status: 'scheduled', reconciled: true }
    }).catch(error => { if (context.writeAttempted) throw ambiguous(); throw error }),
  }
}
module.exports = { createEvaluationWriter, priceFrom, patientBody, assertReceipt, reconciliation, proposalChanges }
