const express = require('express')
const auth = require('../middleware/auth')
const { permissionMiddleware } = require('../middleware/permission')
const rules = require('../services/parameterRules')

function createParameterRulesRouter(db) {
  const router = express.Router()
  const admin = permissionMiddleware(['admin', 'masteradmin'])
  const handle = action => async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try { res.json(await action(req, rules.branchId())) }
    catch (error) { if (!error.status) return next(error); res.status(error.status).json({ error: error.message }) }
  }
  router.get('/parameter-rules/:module', auth, admin, handle(async (req, branch) => ({
    ...(await rules.catalogs(db, branch)), items: await rules.list(db, req.params.module, branch),
  })))
  router.post('/parameter-rules/:module', auth, admin, handle((req, branch) =>
    rules.save(db, req.params.module, branch, req.body, req.user.id)))
  router.put('/parameter-rules/:module/:id', auth, admin, handle((req, branch) =>
    rules.save(db, req.params.module, branch, req.body, req.user.id, Number(req.params.id))))
  return router
}

module.exports = { createParameterRulesRouter }
