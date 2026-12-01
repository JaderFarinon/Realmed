const express = require('express')
const crypto = require('node:crypto')
const r = require('../services/evaluationBooking')
const writes = require('../services/whatsappAppointmentWrites')
const { createBookingConnector } = require('../services/evaluationBookingStenci')
const { createFromEvaluation } = require('../services/evaluationTreatment')

function createWhatsAppEvaluations({ db, branch, connector = createBookingConnector(), now = Date.now }) {
  const router = express.Router(), contexts = r.createContexts({ now })
  const hash = value => crypto.createHash('sha256').update(value).digest('hex')
  const attempts = new Map()
  async function settings() {
    const row = await db('evaluation_booking_config').where({ id: 1 }).first()
    const config = { ...r.DEFAULT_CONFIG, ...(typeof row?.settings === 'string' ? JSON.parse(row.settings) : row?.settings), revision: row?.revision || 0 }
    if (!config.enabled || !connector.ready(config)) throw r.fail('Agendamento de avaliações não configurado pela clínica.', 503, 'BOOKING_NOT_CONFIGURED')
    return config
  }
  async function unchanged(config) { if ((await settings()).revision !== config.revision) throw r.fail('A configuração mudou. Revise os horários novamente.', 409, 'BOOKING_CONFIG_CHANGED') }
  const handle = fn => async (req, res) => {
    try { await fn(req, res) } catch (error) {
      if (error.status === 429) res.set('Retry-After', '900')
      res.status(error.bookingSafe || error.status ? error.status : 502).json({ error: error.bookingSafe ? error.message : 'Não foi possível concluir a operação. Consulte seu resultado antes de repetir.', code: error.code || 'BOOKING_UPSTREAM_FAILED',...(error.code==='BOOKING_PRICE_CHANGED'&&Array.isArray(error.changedFields)?{changedFields:error.changedFields}:{}) })
    }
  }
  const context = (req, fn) => contexts.run(req.get('X-Booking-Context'), item => {
    if (item.branch !== branch()) throw r.fail('Contexto inexistente.', 404)
    if (!item.verified) throw r.fail('Confirme a data de nascimento.', 403, 'BOOKING_BIRTH_REQUIRED')
    return fn(item)
  })
  const editable = item => { if (item.operationKey) throw r.fail('Esta consulta já iniciou uma gravação. Confira a operação antes de continuar.', 409, 'STENCI_OPERATION_PENDING') }
  router.get('/catalogs', handle(async (_req, res) => {
    const config = await settings(), options = await connector.options(config)
    r.validateSelection(config, options); await unchanged(config)
    const locations = r.bookingLocations(config,options)
    res.json({ unit: locations.length===1?locations[0].name:null, address: locations.length===1?locations[0].address:null, locations, contact: config.contact, insurances: r.configuredInsurances(config, options), ...r.dateBounds(config, now()), durationMinutes: 20, leadMinutes: 120, timeZone: r.TIME_ZONE })
  }))
  router.post('/availability', handle(async (req, res) => {
    const config = await settings(), { date, insuranceKey } = req.body || {}
    const bounds = r.dateBounds(config, now())
    if (!r.dateOnly(date) || date < bounds.minDate || date > bounds.maxDate || !config.insuranceKeys.includes(insuranceKey)) throw r.fail('Data ou convênio fora das opções disponíveis.')
    const options = await connector.options(config), scoped = r.scopeLocation(config,options,req.body?.placeId)
    const data = await connector.availability(scoped, date); await unchanged(config)
    res.json({ date, placeId:scoped.placeId,unit:scoped.unit, slots: r.makeGrid({ date, config:scoped, ...data, insuranceKey, now: now() }), serverNow: new Date(now()).toISOString(), reserved: false })
  }))
  router.post('/identify', handle(async (req, res) => {
    if (!r.validCpf(req.body?.cpf)) throw r.fail('Informe um CPF válido.')
    const config = await settings(), cpf = r.digits(req.body.cpf), patient = await connector.lookup(config, cpf)
    await unchanged(config)
    const token = contexts.create({ branch: branch(), cpf, patient, verified: !patient, details: null, quote: null })
    res.json({ context: token, needsBirthDate: Boolean(patient), expiresInSeconds: 1800 })
  }))
  router.post('/birth-date', handle(async (req, res) => res.json(await contexts.run(req.get('X-Booking-Context'), async item => {
    if (item.branch !== branch()) throw r.fail('Contexto inexistente.', 404)
    await settings(); editable(item)
    if (!item.patient) throw r.fail('Preencha os dados do novo cadastro.')
    for (const [key, value] of attempts) if (value.until <= now()) attempts.delete(key)
    const key = hash(item.cpf), prior = attempts.get(key) || { count: 0, until: now() + 900000 }
    if (prior.count >= 5) throw r.fail('Aguarde 15 minutos ou fale com a recepção.', 429, 'BOOKING_BIRTH_LIMIT')
    if (!r.dateOnly(req.body?.birthDate) || req.body.birthDate !== item.patient.birthDate) {
      if (attempts.size >= 10000 && !attempts.has(key)) throw r.fail('Tente mais tarde.', 503)
      prior.count++; attempts.set(key, prior)
      throw r.fail('A data de nascimento não confere.', 422, 'BOOKING_BIRTH_MISMATCH')
    }
    item.verified = true
    return { verified: true, patient: { name: item.patient.name, birthDate: item.patient.birthDate, phone: item.patient.phone } }
  }))))
  router.post('/details', handle(async (req, res) => res.json(await context(req, async item => {
    editable(item)
    const config = await settings(), options = await connector.options(config)
    const details = r.normalizeDetails(req.body, item, config, options, now())
    if (!item.patient && !['female', 'male'].includes(req.body?.gender)) throw r.fail('Informe o sexo biológico do novo cadastro.', 422, 'BOOKING_GENDER_REQUIRED')
    await unchanged(config)
    item.details = { ...details, gender: item.patient ? null : req.body.gender }; item.quote = null
    return { prepared: true, savedInStenci: false }
  }))))
  router.post('/quote', handle(async (req, res) => res.json(await context(req, async item => {
    editable(item)
    if (!item.details) throw r.fail('Confira os dados do cadastro primeiro.')
    const config = await settings(), scoped = r.scopeLocation(config,await connector.options(config),item.details.placeId)
    if (!r.clean(scoped.address)) throw r.fail('A clínica precisa conferir o endereço da unidade antes de agendar.', 503, 'BOOKING_LOCATION_PENDING')
    const quoted = await connector.quote(scoped, item.details, req.body?.date, req.body?.time)
    await unchanged(config)
    const quoteToken = crypto.randomBytes(32).toString('base64url'), expiresAt = now() + 180000
    item.quote = { quoted, quoteToken, expiresAt, revision: config.revision }
    return { quoteToken, expiresAt: new Date(expiresAt).toISOString(), startDate: quoted.target.startDate, endDate: quoted.target.endDate, placeId:scoped.placeId,unit: scoped.unit, address: scoped.address,
      totalInsurance: quoted.price.totalInsurance, totalParticular: quoted.price.totalParticular, reserved: false }
  }))))
  router.post('/book', handle(async (req, res) => res.status(201).json(await context(req, async item => {
    const config = await settings(), operationKey = req.get('Idempotency-Key')
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(operationKey || '')) throw r.fail('Envie uma Idempotency-Key válida.', 400, 'IDEMPOTENCY_KEY_REQUIRED')
    if (req.body?.confirmed !== true || req.body?.quoteToken !== item.quote?.quoteToken) throw r.fail('Confirme explicitamente a proposta apresentada.')
    if (item.operationKey && item.operationKey !== operationKey) throw r.fail('Consulte a operação anterior; não use outra chave.', 409, 'STENCI_OPERATION_PENDING')
    if (!item.operationKey && (item.quote.expiresAt <= now() || config.revision !== item.quote.revision)) throw r.fail('A proposta expirou. Consulte e revise novamente.', 409, 'BOOKING_QUOTE_EXPIRED')
    const scoped = r.scopeLocation(config,await connector.options(config),item.details.placeId), t = item.quote.quoted.target
    if (!scoped.scheduleIds.includes(t.scheduleId)) throw r.fail('A unidade ou a agenda mudou. Revise a proposta.',409,'BOOKING_CONFIG_CHANGED')
    item.operationKey = operationKey
    return writes.execute({ db, branchId: branch(), actorId: req.apiUser?.id || null, operationKey, kind: 'EVALUATION_BOOKING', input: { contextHash: hash(req.get('X-Booking-Context')), quoteToken: item.quote.quoteToken, date: t.startDate.slice(0, 10), time: t.startDate.slice(11) },
      targetKey: `${branch()}:${t.scheduleId}:${t.startDate}`, executor: () => connector.book(scoped, item, item.quote.quoted, () => unchanged(config)),
      onSuccess: (trx, result) => createFromEvaluation(trx, { result, branch: branch(), actorId: req.apiUser?.id, context: item, quoted: item.quote.quoted, channel: 'whatsapp' }),
    })
  }))))
  return router
}
module.exports = { createWhatsAppEvaluations }
