const express = require('express')
const auth = require('../middleware/auth')
const { modulePermission } = require('../middleware/permission')
const { getStenciConfig } = require('../../integrations/stenci/config')
const { fail } = require('../services/whatsappAutomation')
const reports = require('../services/receptionAudit')
const proposals = require('../services/receptionAuditProposals')
const batches = require('../services/receptionAuditBatch')
const collection = require('../services/receptionAuditCollection')
const { createWhatsAppStenci } = require('../services/whatsappStenci')

function createReceptionAuditRouter(db, { stenci = createWhatsAppStenci(), config = getStenciConfig,
  applicationEnabled = () => process.env.STENCI_RECEPTION_AUDIT_APPLY_ENABLED === 'true' } = {}) {
  const router = express.Router()
  const view = modulePermission('reception_audit')
  const edit = modulePermission('reception_audit', 'edit')
  const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const branch = config().branchId
      if (typeof branch !== 'string' || !branch || branch.length > 64)
        throw fail('A unidade Stenci não está configurada.', 503, 'STENCI_BRANCH_NOT_CONFIGURED')
      await fn(req, res, branch)
    } catch (error) {
      if (!error.status) console.error('[Auditoria da recepção]', error.code || error.name)
      res.status(error.status || 500).json({
        error: error.status ? error.message : 'Não foi possível concluir a auditoria da agenda.',
        code: error.code || 'RECEPTION_AUDIT_FAILED',
      })
    }
  }
  router.get('/', auth, view, handle(async (req, res, branch) => {
    res.json({ ...await reports.report(db, branch, new Date(), req.query), applicationEnabled: applicationEnabled() })
  }))
  router.get('/appointments', auth, view, handle(async (req, res, branch) => {
    res.json(await reports.appointmentsInPeriod(db, branch, req.query))
  }))
  router.get('/finalized-issues', auth, view, handle(async (req, res, branch) => {
    res.json(await require('../services/receptionAuditFinalized').finalizedIssuesInPeriod(db, branch, req.query))
  }))
  router.post('/refresh', auth, view, handle(async (req, res, branch) => {
    await collection.refresh(db, branch, req.body?.date, new Date(), req.body || {})
    res.sendStatus(202)
  }))
  router.get('/appointments/:id/history', auth, view, handle(async (req, res, branch) => {
    res.json({ items: await proposals.historyForAudit(db, stenci, branch, req.params.id) })
  }))
  router.get('/appointments/:id/series', auth, view, handle(async (req, res, branch) => {
    res.json(req.query.live === 'automatic'
      ? await proposals.automaticReview(db, stenci, branch, req.params.id)
      : await reports.seriesForAudit(db, branch, req.params.id))
  }))
  router.post('/proposals', auth, view, edit, handle(async (req, res, branch) => {
    res.status(201).json(await proposals.propose(db, stenci, branch, req.user.id, req.body || {}))
  }))
  router.post('/proposals/:id/apply', auth, view, edit, handle(async (req, res, branch) => {
    if (!applicationEnabled()) throw fail('A aplicação de correções está desabilitada nesta etapa de conferência.', 409, 'RECEPTION_APPLY_DISABLED')
    const result = await proposals.startApply(db, stenci, branch, req.user.id, req.params.id, req.body?.confirmed)
    res.status(result.status === 'PENDING' ? 202 : 200).json(result)
  }))
  router.get('/proposals/:id/result', auth, view, edit, handle(async (req, res, branch) => {
    res.json(await proposals.executionResult(db, branch, req.user.id, req.params.id))
  }))
  router.post('/batches', auth, view, edit, handle(async (req, res, branch) => {
    if (req.body?.execute === true && !applicationEnabled())
      throw fail('A aplicação de correções está desabilitada.', 409, 'RECEPTION_APPLY_DISABLED')
    res.status(202).json(await batches.prepare(db, stenci, branch, req.user.id, req.body || {}, new Date(), applicationEnabled))
  }))
  router.get('/batches/:id', auth, view, edit, handle(async (req, res, branch) => {
    res.json(await batches.get(db, branch, req.user.id, req.params.id))
  }))
  router.post('/batches/:id/cancel', auth, view, edit, handle(async (req, res, branch) => {
    res.json(await batches.cancel(db, branch, req.user.id, req.params.id))
  }))
  router.post('/batches/:id/apply', auth, view, edit, handle(async (req, res, branch) => {
    if (!applicationEnabled()) throw fail('A aplicação de correções está desabilitada nesta etapa de conferência.', 409, 'RECEPTION_APPLY_DISABLED')
    const result = await batches.approve(db, stenci, branch, req.user.id, req.params.id, req.body?.confirmed, new Date(), req.body?.anchorIds ?? null)
    res.status(result.status === 'PENDING' ? 202 : 200).json(result)
  }))
  router.post('/notifications/:eventId/retry',auth,view,edit,handle(async(req,res,branch)=>res.json(await require('../services/whatsappPatientNotifications').retry(db,branch,req.params.eventId,req.user.id,req.body?.confirmed))))
  return router
}
module.exports = { createReceptionAuditRouter }
