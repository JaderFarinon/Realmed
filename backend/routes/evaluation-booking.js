const express = require('express');
const rateLimit = require('express-rate-limit');
const crypto = require('node:crypto');
const rules = require('../services/evaluationBooking');
const { createBookingConnector } = require('../services/evaluationBookingStenci');
const { getStenciConfig } = require('../../integrations/stenci/config');
const writes = require('../services/whatsappAppointmentWrites');
const { createFromEvaluation } = require('../services/evaluationTreatment');
const parameterRules = require('../services/parameterRules');

function createEvaluationBooking({ db, connector = createBookingConnector(), now = Date.now, branch = () => getStenciConfig().branchId, adminMiddleware } = {}) {
  const publicRouter = express.Router(), privateRouter = express.Router();
  const contexts = rules.createContexts({ now });
  const birthFailures = new Map(), hashSecret = crypto.randomBytes(32);
  const fingerprint = cpf => crypto.createHmac('sha256', hashSecret).update(cpf).digest('hex');
  function birthQuota(cpf, increment = false) {
    for (const [key, value] of birthFailures) if (value.expiresAt <= now()) birthFailures.delete(key);
    const key = fingerprint(cpf), entry = birthFailures.get(key) || { count: 0, expiresAt: now() + 15 * 60000 };
    if (entry.count >= 5) throw rules.fail('Não foi possível confirmar o cadastro. Aguarde 15 minutos ou entre em contato com a recepção.', 429, 'BOOKING_BIRTH_LIMIT');
    if (increment) { if (birthFailures.size >= 10000 && !birthFailures.has(key)) throw rules.fail('Tente novamente mais tarde.', 503); entry.count++; birthFailures.set(key, entry); }
  }
  async function config() {
    const row = await db('evaluation_booking_config').where({ id: 1 }).first();
    const settings = typeof row?.settings === 'string' ? JSON.parse(row.settings) : row?.settings;
    return { ...rules.DEFAULT_CONFIG, ...settings, revision: row?.revision || 0 };
  }
  async function active() {
    const settings = await config();
    if (!settings.enabled || !connector.ready(settings)) throw rules.fail('O agendamento online está em preparação. Entre em contato com a recepção.', 503, 'BOOKING_NOT_CONFIGURED');
    return settings;
  }
  async function unchanged(settings) {
    if ((await config()).revision !== settings.revision) throw rules.fail('A disponibilidade foi atualizada pela clínica. Consulte novamente.', 409, 'BOOKING_CONFIG_CHANGED');
  }
  async function forDate(settings, options, placeId, date) {
    rules.checkDate(date, settings, now());
    const location = rules.scopeLocation(settings, options, placeId);
    const configured = await parameterRules.list(db, 'evaluation', branch(), date);
    if (!configured.length) return { scope: location, signature: '' };
    const mapped = configured.some(rule => rule.professionalIds.length)
      ? await db('physiotherapy_rotation_agendas').whereIn('schedule_id', location.scheduleIds)
        .where({ place_id: location.placeId }).select('schedule_id', 'professional_id')
      : [];
    const owners = new Map(mapped.map(row => [row.schedule_id, row.professional_id]));
    const applied = location.scheduleIds.map(id => {
      const rule = parameterRules.resolve(configured, { on: date, placeId: location.placeId, professionalId: owners.get(id) });
      const available = !rule || (rule.parameters.enabled && date <= rules.dateBounds({ horizonDays: rule.parameters.horizonDays }, now()).maxDate);
      return { id, available, rule };
    });
    const scheduleIds = applied.filter(row => row.available).map(row => row.id);
    if (!scheduleIds.length) throw rules.fail('O agendamento nesta unidade está indisponível para a data escolhida.', 409, 'BOOKING_DATE_OUTSIDE_POLICY');
    const scope = { ...location, scheduleIds };
    const availablePlans = new Set(rules.configuredInsurances(scope, options).map(plan => plan.key));
    for (const field of ['insuranceKeys', 'cardRequiredKeys', 'expiryRequiredKeys']) {
      scope[field] = scope[field].filter(key => availablePlans.has(key));
    }
    return { scope, signature: JSON.stringify(applied.map(({ id, available, rule }) => [id, available, rule?.id, rule?.revision])) };
  }
  async function stillApplies(settings, options, placeId, date, signature) {
    await unchanged(settings);
    if ((await forDate(settings, options, placeId, date)).signature !== signature) {
      throw rules.fail('As regras de agendamento mudaram. Escolha o horário novamente.', 409, 'BOOKING_CONFIG_CHANGED');
    }
  }
  function bookingBranch(settings) {
    const id = branch();
    return settings.enabled && connector.ready(settings) && typeof connector.quote === 'function' &&
      typeof connector.book === 'function' && typeof id === 'string' && id.trim() && id.length <= 64 ? id.trim() : null;
  }
  const canConfirm = settings => Boolean(bookingBranch(settings));
  const editable = item => {
    if (item.operationKey) throw rules.fail('Confira o resultado da confirmação antes de continuar.', 409, 'BOOKING_CONFIRMATION_STARTED');
  };
  async function operation(item) {
    if (!item.operationKey) return null;
    try { return await writes.getOperation(db, item.branch, item.operationKey, { publicEvaluation: true }); }
    catch (error) { if (error.code !== 'STENCI_OPERATION_NOT_FOUND') throw error; return null; }
  }
  function receipt(item, row) {
    if (row?.status === 'SUCCEEDED') return {
      status: 'confirmed', protocol: String(row.operationId), startDate: row.result.startDate,
      unit: item.quote.unit, address: item.quote.address,
    };
    if (row?.status === 'FAILED') return { status: 'failed' };
    return { status: item.operationKey ? 'review' : 'not_submitted' };
  }
  const handle = fn => async (req, res) => {
    try { await fn(req, res); }
    catch (error) {
      // Vendor messages and request bodies can contain patient data. Never expose/log them.
      if (error.code === 'BOOKING_BIRTH_LIMIT') res.set('Retry-After', '900');
      const code = error.bookingSafe || error.status ? error.code : 'BOOKING_UPSTREAM_FAILED';
      res.status(error.status || 502).json({ error: error.bookingSafe ? error.message : 'Não foi possível concluir a operação. Confira o resultado ou fale com a recepção.', code });
    }
  };
  const context = (req, operation) => contexts.run(req.get('X-Booking-Context'), operation);
  const verified = item => { if (!item.verified) throw rules.fail('Confirme a data de nascimento para continuar.', 403, 'BOOKING_BIRTH_REQUIRED'); };
  const noStore = (_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); next(); };
  publicRouter.use(noStore);
  publicRouter.use(rateLimit({ windowMs: 60000, limit: 40, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Muitas consultas. Aguarde um minuto e tente novamente.' } }));
  publicRouter.get('/config', handle(async (_req, res) => {
    const settings = await config();
    res.json({ enabled: settings.enabled && connector.ready(settings), confirmationEnabled: canConfirm(settings), confirmationMessage: rules.CONTRACT_MESSAGE, unit: 'Realmed', address: settings.address, contact: settings.contact, horizonDays: settings.horizonDays, ...rules.dateBounds(settings, now()), serverNow: new Date(now()).toISOString(), timeZone: rules.TIME_ZONE, leadMinutes: 120, durationMinutes: 20 });
  }));
  publicRouter.post('/identify', rateLimit({ windowMs: 15 * 60000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Muitas consultas de CPF. Aguarde 15 minutos ou fale com a recepção.' } }), handle(async (req, res) => {
    if (!rules.validCpf(req.body?.cpf)) throw rules.fail('Informe um CPF válido.');
    const settings = await active(), cpf = rules.digits(req.body.cpf);
    birthQuota(cpf);
    const patient = await connector.lookup(settings, cpf);
    await unchanged(settings);
    const token = contexts.create({ cpf, patient, verified: !patient, details: null });
    res.json({ context: token, needsBirthDate: Boolean(patient), expiresInSeconds: 1800 });
  }));
  publicRouter.post('/birth-date', handle(async (req, res) => res.json(await context(req, async item => {
    await active();
    if (!item.patient) throw rules.fail('Preencha os dados para o novo cadastro.');
    birthQuota(item.cpf);
    if (!rules.dateOnly(req.body?.birthDate) || req.body.birthDate !== item.patient.birthDate) {
      birthQuota(item.cpf, true); item.attempts++;
      throw rules.fail('A data de nascimento não confere. Verifique o preenchimento ou fale com a recepção.', 422, 'BOOKING_BIRTH_MISMATCH');
    }
    item.verified = true;
    return { verified: true };
  }))));
  publicRouter.post('/catalogs', handle(async (req, res) => res.json(await context(req, async item => {
    verified(item);
    const settings = await active(), options = await connector.options(settings);
    rules.validateSelection(settings, options); await unchanged(settings);
    const insurances = rules.configuredInsurances(settings, options);
    const patient = item.patient;
    const insuranceKey = patient ? options.insurances.find(p => p.insuranceId === patient.insuranceId && p.planId === patient.planId)?.key : '';
    return { insurances, locations:rules.bookingLocations(settings,options), existing: Boolean(patient), patient: patient ? { name: patient.name, birthDate: patient.birthDate, phone: patient.phone.replace(/^55(?=\d{11}$)/, ''), insuranceKey: insurances.some(p => p.key === insuranceKey) ? insuranceKey : '', cardNumber: patient.cardNumber, cardExpiry: patient.cardExpiry } : null };
  }))));
  publicRouter.post('/details', handle(async (req, res) => res.json(await context(req, async item => {
    verified(item);
    editable(item);
    const settings = await active(), options = await connector.options(settings);
    const details = rules.normalizeDetails(req.body, item, settings, options, now());
    if (canConfirm(settings) && !item.patient && !['female', 'male'].includes(req.body?.gender)) throw rules.fail('Informe o sexo para cadastrar o paciente.', 422, 'BOOKING_GENDER_REQUIRED');
    await unchanged(settings);
    item.details = { ...details, gender: item.patient ? null : req.body?.gender };
    item.quote = null;
    return { prepared: true }; // Preparation only: nothing is created or changed in Stenci.
  }))));
  publicRouter.post('/availability', handle(async (req, res) => res.json(await context(req, async item => {
    verified(item);
    if (!item.details) throw rules.fail('Confira seus dados antes de escolher o horário.');
    const settings = await active(), date = req.body?.date;
    // Date validation also runs after the upstream read, with a fresh server clock.
    const bounds = rules.dateBounds(settings, now());
    if (!rules.dateOnly(date) || date < bounds.minDate || date > bounds.maxDate) throw rules.fail('Escolha uma data dentro do período disponível.');
    const options = await connector.options(settings);
    const { scope: scoped, signature } = await forDate(settings, options, item.details.placeId, date);
    const data = await connector.availability(scoped, date);
    await stillApplies(settings, options, item.details.placeId, date, signature);
    const slots = rules.makeGrid({ date, config: scoped, ...data, insuranceKey: item.details.insuranceKey, now: now() });
    return { date, placeId:scoped.placeId,unit:scoped.unit, slots, serverNow: new Date(now()).toISOString(), confirmationEnabled: canConfirm(settings) };
  }))));
  publicRouter.post('/quote', handle(async (req, res) => res.json(await context(req, async item => {
    verified(item);
    editable(item);
    const settings = await active(), branchId = bookingBranch(settings);
    if (!branchId) throw rules.fail(rules.CONTRACT_MESSAGE, 503, 'BOOKING_WRITE_CONTRACT_PENDING');
    if (!item.details) throw rules.fail('Confira seus dados antes de escolher o horário.');
    const options = await connector.options(settings), date = req.body?.date;
    const { scope: scoped, signature } = await forDate(settings, options, item.details.placeId, date);
    if (!rules.clean(scoped.address)) throw rules.fail('O endereço da unidade precisa de conferência pela recepção.', 503, 'BOOKING_LOCATION_PENDING');
    const quoted = await connector.quote(scoped, item.details, date, req.body?.time);
    await stillApplies(settings, options, item.details.placeId, date, signature);
    const token = crypto.randomBytes(32).toString('base64url'), expiresAt = now() + 180000;
    item.quote = { token, expiresAt, revision: settings.revision, branchId, quoted, date, signature, unit: scoped.unit, address: scoped.address };
    return { token, expiresAt: new Date(expiresAt).toISOString(), startDate: quoted.target.startDate, unit: scoped.unit, address: scoped.address };
  }))));
  publicRouter.post('/confirm', rateLimit({ windowMs: 15 * 60000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false }), handle(async (req, res) => {
    const result = await context(req, async item => {
      verified(item);
      if (!item.operationKey && !canConfirm(await config())) throw rules.fail(rules.CONTRACT_MESSAGE, 503, 'BOOKING_WRITE_CONTRACT_PENDING');
      const quote = item.quote;
      if (!quote || req.body?.token !== quote.token || req.body?.confirmed !== true) throw rules.fail('Revise o horário e confirme a proposta apresentada.');
      if (item.operationKey) return receipt(item, await operation(item));
      const settings = await active(), branchId = bookingBranch(settings);
      if (!branchId) throw rules.fail(rules.CONTRACT_MESSAGE, 503, 'BOOKING_WRITE_CONTRACT_PENDING');
      if (quote.expiresAt <= now() || quote.branchId !== branchId || quote.revision !== settings.revision) throw rules.fail('O horário precisa ser revisado novamente. Consulte a agenda.', 409, 'BOOKING_QUOTE_EXPIRED');
      const options = await connector.options(settings);
      const { scope: scoped, signature } = await forDate(settings, options, item.details.placeId, quote.date);
      const target = quote.quoted.target;
      if (signature !== quote.signature || !scoped.scheduleIds.includes(target.scheduleId)) throw rules.fail('A agenda mudou. Revise o horário.', 409, 'BOOKING_CONFIG_CHANGED');
      item.branch = branchId;
      item.operationKey = 'public-evaluation:' + crypto.randomUUID();
      try {
        const row = await writes.execute({
          db, branchId, operationKey: item.operationKey, kind: 'PUBLIC_EVALUATION_BOOKING',
          input: { startDate: target.startDate, scheduleId: target.scheduleId },
          targetKey: `${branchId}:${target.scheduleId}:${target.startDate}`,
          executor: () => connector.book(scoped, item, quote.quoted, () => stillApplies(settings, options, item.details.placeId, quote.date, signature)),
          onSuccess: (trx, booking) => createFromEvaluation(trx, { result: booking, branch: branchId, context: item, quoted: quote.quoted, channel: 'online' }),
        });
        return receipt(item, row);
      } catch (error) {
        const prior = await operation(item);
        if (prior?.status === 'SUCCEEDED' || prior?.status === 'AMBIGUOUS' || prior?.status === 'PENDING') return receipt(item, prior);
        if (prior?.status === 'FAILED' || error.status === 409) {
          item.operationKey = null;
          item.quote = null;
        }
        throw error;
      }
    });
    res.status(result.status === 'confirmed' ? 201 : 200).json(result);
  }));
  publicRouter.post('/result', handle(async (req, res) => res.json(await context(req, async item => {
    verified(item);
    return receipt(item, await operation(item));
  }))));
  publicRouter.delete('/context', handle(async (req, res) => { contexts.remove(req.get('X-Booking-Context')); res.status(204).end(); }));

  privateRouter.use(noStore, ...(adminMiddleware || [require('../middleware/auth'), require('../middleware/permission').permissionMiddleware(['admin', 'masteradmin'])]));
  privateRouter.get('/config', handle(async (_req, res) => {
    const settings = await config();
    res.json({ settings, confirmationEnabled: canConfirm(settings) });
  }));
  privateRouter.post('/options', handle(async (req, res) => {
    const settings = await config();
    res.json(await connector.options({ ...settings, useInstitutionalConnection: req.body?.useInstitutionalConnection === true }));
  }));
  privateRouter.post('/availability', handle(async (req, res) => {
    const settings = await active(), date = req.body?.date, insuranceKey = req.body?.insuranceKey;
    const bounds = rules.dateBounds(settings, now());
    if (!rules.dateOnly(date) || date < bounds.minDate || date > bounds.maxDate) throw rules.fail('Escolha uma data dentro do período disponível.');
    if (!settings.insuranceKeys.includes(insuranceKey)) throw rules.fail('Selecione um convênio e plano disponíveis para avaliação.');
    const options = await connector.options(settings), placeId = req.body?.placeId;
    const { scope: scoped, signature } = await forDate(settings, options, placeId, date);
    const data = await connector.availability(scoped, date);
    await stillApplies(settings, options, placeId, date, signature);
    res.json({ date, placeId:scoped.placeId,unit:scoped.unit, slots: rules.makeGrid({ date, config: scoped, ...data, insuranceKey, now: now() }), serverNow: new Date(now()).toISOString(), confirmationEnabled: canConfirm(settings) });
  }));
  privateRouter.put('/config', handle(async (req, res) => {
    const settings = rules.normalizeConfig(req.body);
    // The clinic can always disable public reads, including during a Stenci outage.
    if (settings.enabled) rules.validateSelection(settings, await connector.options(settings));
    const revision = await db.transaction(async trx => {
      const current = await trx('evaluation_booking_config').where({ id: 1 }).forUpdate().first();
      if (Number(req.body?.revision) !== current.revision) throw rules.fail('Outra pessoa alterou esta configuração. Recarregue antes de salvar.', 409, 'BOOKING_CONFIG_CONFLICT');
      const revision = current.revision + 1;
      await trx('evaluation_booking_config').where({ id: 1 }).update({ settings: JSON.stringify(settings), revision, updated_by: req.user.id, updated_at: trx.fn.now() });
      await trx('evaluation_booking_audit').insert({ settings: JSON.stringify(settings), revision, actor_id: req.user.id });
      return revision;
    });
    res.json({ settings: { ...settings, revision }, confirmationEnabled: canConfirm(settings) });
  }));
  return { publicRouter, privateRouter };
}
module.exports = { createEvaluationBooking };
