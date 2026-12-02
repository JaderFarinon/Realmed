const express = require('express')
const auth = require('../middleware/auth')
const { modulePermission, permissionMiddleware } = require('../middleware/permission')
const { getStenciConfig } = require('../../integrations/stenci/config')
const { fail } = require('../services/whatsappAutomation')
const transfers = require('../services/financialTransfers')
const months = require('../services/financialTransferMonths')
const { createFinancialTransferV1Jobs } = require('../services/financialTransferV1Jobs')
const { run } = require('../services/financialTransferV1Worker')
const { generateMonthlyTransferPdf } = require('../services/financialTransferPdf')
const { getAuthenticatedStenciService, normalizeStenciSessionError } = require('../services/authenticatedStenciService')
const { localToday } = require('../services/billingAgendaCollection')

function createFinancialTransfersRouter(db, config = getStenciConfig) {
  const router = express.Router()
  const view = modulePermission('financial_transfers')
  const edit = modulePermission('financial_transfers', 'edit')
  const create = modulePermission('financial_transfers', 'create')
  const remove = modulePermission('financial_transfers', 'delete')
  const admin = permissionMiddleware(['admin', 'masteradmin'])
  const v1Jobs = createFinancialTransferV1Jobs(db, config)
  const handleError = (res, error) => {
    if (!error.status) console.error('[Repasses]', error.code || error.name)
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível consultar ou salvar o repasse.',
      ...(error.status && error.code ? { code: error.code } : {}) })
  }
  const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try { res.json(await fn(req)) }
    catch (error) { handleError(res, error) }
  }
  const id = value => {
    const number = Number(value)
    if (!Number.isSafeInteger(number) || number < 1 || number > 4294967295) throw fail('Identificador inválido.', 422)
    return number
  }
  function branch() {
    const { branchId } = config()
    if (!branchId || branchId.length > 64) throw fail('Unidade Stenci indisponível.', 503)
    return branchId
  }
  const read = fn => db.transaction(fn, { readOnly: true })
  router.get('/financial-transfers/options', auth, view, handle(() => transfers.options(db)))
  router.get('/financial-transfers', auth, view, handle(req => read(trx => transfers.report(trx, branch(), req.query))))
  router.get('/financial-transfer-months/options', auth, view,
    (req, res, next) => req.query.monthId === undefined ? next() : edit(req, res, next), handle(async req => {
    const version = months.transferVersion(req.query.version)
    const legacy = version === 'V1'
    const generationAvailable = !legacy || req.user.authProvider === 'STENCI'
    const selection = req.query.monthId === undefined ? null
      : await read(trx => months.generationSelection(trx, branch(), id(req.query.monthId), version))
    let currentProfessionals = []
    if (legacy && generationAvailable) {
      const context = getAuthenticatedStenciService(req, { configFactory: config })
      try { currentProfessionals = await context.service.listFinancialTransferV1Professionals() }
      catch (error) { throw normalizeStenciSessionError(error, context.sid, context.sessionStore) }
    }
    return read(async trx => {
      const today = localToday()
      const options = legacy ? { professionals: currentProfessionals, from: today.slice(0, 7) + '-01', to: today }
        : await transfers.options(trx)
      const settings = await transfers.getSettings(trx)
      return { ...options,
        version, insurers: await months.periodOptions(trx, version),
        origin: legacy ? 'STENCI_ACCOUNT' : settings.origin, allowMultiplePerMonth: settings.allowMultiplePerMonth,
        generationAvailable, selection }
    })
  }))
  router.get('/financial-transfer-months', auth, view, handle(req => months.list(db, branch(), months.transferVersion(req.query.version))))
  router.get('/financial-transfer-months/v1-jobs/:jobId', auth, view,
    handle(req => v1Jobs.status(req.params.jobId, req.user.id, branch())))
  router.post('/financial-transfer-months', auth, view, create, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const version = months.transferVersion(req.body?.version)
      if (version === 'V1') return res.status(202).json(await v1Jobs.start(req, branch()))
      return res.json(await months.generate(db, branch(), req.body, req.user.id))
    } catch (error) { handleError(res, error) }
  })
  router.post('/financial-transfer-months/:id/recalculate', auth, view, edit, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const targetId = id(req.params.id), branchId = branch()
      const version = months.transferVersion(req.body?.version)
      if (version === 'V1') return res.status(202).json(await v1Jobs.start(req, branchId, targetId))
      return res.json(await months.generate(db, branchId, req.body, req.user.id, new Date(), targetId))
    } catch (error) { handleError(res, error) }
  })
  router.get('/financial-transfer-months/:id', auth, view,
    handle(req => read(trx => months.detail(trx, branch(), id(req.params.id)))))
  router.delete('/financial-transfer-months/:id', auth, view, remove,
    handle(req => months.removeMonth(db, branch(), id(req.params.id), id(req.query.revision))))
  router.post('/financial-transfer-months/:id/overlaps/transfer', auth, view, edit,
    handle(req => months.transferOverlaps(db, branch(), id(req.params.id), req.user.id, req.body || {})))
  router.get('/financial-transfer-months/:id/lines', auth, view,
    handle(req => read(trx => months.lines(trx, branch(), id(req.params.id), req.query))))
  router.get('/financial-transfer-months/:id/print', auth, view,
    handle(req => read(trx => months.printable(trx, branch(), id(req.params.id)))))
  router.get('/financial-transfer-months/:id/pdf', auth, view, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const report = await read(trx => months.printable(trx, branch(), id(req.params.id)))
      if (report.version !== 'V2') throw fail('O PDF da V1 está disponível por profissional.', 404)
      const pdf = await generateMonthlyTransferPdf(report)
      res.attachment(`repasse-v2-${report.referenceMonth}-${report.id}.pdf`).send(pdf)
    } catch (error) { handleError(res, error) }
  })
  router.get('/financial-transfer-months/:id/professionals/:professionalId/:format', auth, view, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const { format } = req.params
      if (!['pdf', 'xlsx'].includes(format)) throw fail('Formato de relatório inválido.', 422)
      const report = await read(trx => months.exportV1(trx, branch(), id(req.params.id), id(req.params.professionalId)))
      const data = await run('export', { ...report, format })
      res.attachment(`repasse-v1-${report.referenceMonth}-${report.id}-${id(req.params.professionalId)}.${format}`).send(data)
    } catch (error) { handleError(res, error) }
  })
  router.get('/financial-transfer-months/:id/lines/:lineId/history', auth, view,
    handle(req => read(trx => months.history(trx, branch(), id(req.params.id), id(req.params.lineId)))))
  router.post('/financial-transfer-months/:id/lines/actions', auth, view,
    (req, res, next) => (req.body?.action === 'DELETE' ? remove : edit)(req, res, next),
    handle(req => months.mutate(db, branch(), id(req.params.id), req.user.id, req.body)))
  router.get('/financial-transfer-settings', auth, admin, handle(() => transfers.getSettings(db)))
  router.put('/financial-transfer-settings', auth, admin, handle(req => transfers.saveSettings(db, req.body)))
  router.get('/financial-transfer-settings/periods', auth, admin,
    handle(req => months.periodOptions(db, months.transferVersion(req.query.version))))
  router.put('/financial-transfer-settings/periods/:id', auth, admin,
    handle(req => months.savePeriod(db, id(req.params.id), req.body, req.user.id, months.transferVersion(req.query.version))))
  router.get('/insurance-providers/:id/transfer-rates', auth, view, modulePermission('insurance_providers'),
    handle(req => transfers.listRates(db, id(req.params.id))))
  router.put('/insurance-providers/:id/transfer-rates/:linkId', auth, edit, modulePermission('insurance_providers', 'edit'),
    handle(req => transfers.saveRate(db, id(req.params.id), id(req.params.linkId), req.body, req.user.id)))
  return router
}

module.exports = { createFinancialTransfersRouter }
