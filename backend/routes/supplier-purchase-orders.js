const express = require('express')
const auth = require('../middleware/auth')
const collaboration = require('../services/purchaseOrderCollaboration')

function createSupplierPurchaseOrdersRouter(db) {
  const router = express.Router()
  router.use(auth)

  const run = handler => async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (!error.status) console.error('[Portal do fornecedor]', error.code || error.name)
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível concluir a operação.' })
    }
  }

  router.get('/purchase-orders', run(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(await collaboration.listForSupplier(db, req.user.id))
  }))

  router.get('/purchase-orders/:id', run(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(await collaboration.detailForSupplier(db, req.user.id, req.params.id))
  }))

  router.put('/purchase-orders/:id/response', run(async (req, res) => {
    res.json(await collaboration.respond(db, req.user.id, req.params.id, req.body))
  }))

  router.put('/purchase-orders/:id/shipping', run(async (req, res) => {
    res.json(await collaboration.updateShipping(db, req.user.id, req.params.id, req.body))
  }))

  return router
}

module.exports = { createSupplierPurchaseOrdersRouter }
