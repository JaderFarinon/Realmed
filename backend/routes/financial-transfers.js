const express = require('express')
const auth = require('../middleware/auth')
const { modulePermission, permissionMiddleware } = require('../middleware/permission')
const { getStenciConfig } = require('../../integrations/stenci/config')
const { fail } = require('../services/whatsappAutomation')
const transfers = require('../services/financialTransfers')

function createFinancialTransfersRouter(db, config = getStenciConfig) {
  const router = express.Router()
  const view = modulePermission('financial_transfers')
  const edit = modulePermission('financial_transfers', 'edit')
  const admin = permissionMiddleware(['admin', 'masteradmin'])
  const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try { res.json(await fn(req)) }
    catch (error) {
      if (!error.status) console.error('[Repasses]', error.code || error.name)
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível consultar ou salvar o repasse.' })
    }
  }
  const id = value => {
    const number = Number(value)
    if (!Number.isSafeInteger(number) || number < 1 || number > 4294967295) throw fail('Identificador inválido.', 422)
    return number
  }
  router.get('/financial-transfers/options', auth, view, handle(() => transfers.options(db)))
  router.get('/financial-transfers', auth, view, handle(req => {
    const { branchId } = config()
    if (!branchId || branchId.length > 64) throw fail('Unidade Stenci indisponível.', 503)
    return db.transaction(trx => transfers.report(trx, branchId, req.query), { readOnly: true })
  }))
  router.get('/financial-transfer-settings', auth, admin, handle(() => transfers.getSettings(db)))
  router.put('/financial-transfer-settings', auth, admin, handle(req => transfers.saveSettings(db, req.body)))
  router.get('/insurance-providers/:id/transfer-rates', auth, view, modulePermission('insurance_providers'),
    handle(req => transfers.listRates(db, id(req.params.id))))
  router.put('/insurance-providers/:id/transfer-rates/:linkId', auth, edit, modulePermission('insurance_providers', 'edit'),
    handle(req => transfers.saveRate(db, id(req.params.id), id(req.params.linkId), req.body, req.user.id)))
  return router
}

module.exports = { createFinancialTransfersRouter }
