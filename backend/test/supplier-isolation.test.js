const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const jwt = require('jsonwebtoken')

process.env.JWT_SECRET ||= 'supplier-isolation-test-secret'
const auth = require('../middleware/auth')

test('supplier JWT reaches only its portal and own account endpoints', async () => {
  const app = express()
  app.get('/api/auth/me', auth, (_req, res) => res.json({ ok: true }))
  app.get('/api/supplier/purchase-orders', auth, (_req, res) => res.json({ ok: true }))
  app.get('/api/inventory/products', auth, (_req, res) => res.json({ ok: true }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    const token = jwt.sign({ id: 9, role: 'user', accountType: 'SUPPLIER', supplierId: 3 }, process.env.JWT_SECRET)
    const request = path => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal((await request('/api/auth/me')).status, 200)
    assert.equal((await request('/api/supplier/purchase-orders')).status, 200)
    const denied = await request('/api/inventory/products')
    assert.equal(denied.status, 403)
    assert.equal((await denied.json()).code, 'PERMISSION_DENIED')
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})
