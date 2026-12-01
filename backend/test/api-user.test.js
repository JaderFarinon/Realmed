const test = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { createApiUserAuth, credentialVersion, AUDIENCE } = require('../middleware/apiUserAuth')
const { catalog, matchEndpoint, normalizeEndpoints } = require('../services/apiEndpointCatalog')
const secret = 'test-api-user-secret-only-for-local-validation'
function fixture() {
  const user = { id: 7, status: 'active', role: 'user', account_type: 'API', auth_provider: 'LOCAL', password_hash: 'stored-password-hash' }
  const grants = new Set(['GET /health'])
  const db = table => {
    let filters
    return { where(value) { filters = value; return this }, async first() {
      if (table === 'users') return Object.entries(filters).every(([k,v]) => user[k] === v) ? user : null
      if (table === 'api_user_endpoint_permissions') return filters.user_id === user.id && grants.has(filters.endpoint_key) ? { user_id: user.id } : null
      throw new Error('Unexpected table')
    } }
  }
  const token = overrides => jwt.sign({ id: user.id, accountType: 'API', credentialVersion: credentialVersion(user.password_hash), ...overrides }, secret, { audience: AUDIENCE, expiresIn: '2h' })
  const auth = createApiUserAuth({ db, secret })
  async function call({ path = '/health', method = 'GET', bearer = token() } = {}) {
    const result = { status: 200 }, req = { method, path, get: () => bearer ? `Bearer ${bearer}` : '' }
    const res = { set() {}, status(v) { result.status = v; return this }, json(v) { result.body = v; return this } }
    await auth(req, res, () => { result.allowed = true })
    return result
  }
  return { user, grants, token, call }
}
test('API endpoint catalog is explicit, unique and separates method, path and parameters', () => {
  assert.equal(new Set(catalog.map(x => x.key)).size, catalog.length)
  assert.equal(matchEndpoint('GET', '/appointments/scheduled').key, 'GET /appointments/scheduled')
  assert.equal(matchEndpoint('GET', '/appointments/abc').key, 'GET /appointments/{appointmentId}')
  assert.equal(matchEndpoint('GET', '/appointments/abc/status'), undefined)
  assert.equal(matchEndpoint('GET', '/unknown'), undefined)
  assert.deepEqual(normalizeEndpoints(['GET /health', 'GET /health']), ['GET /health'])
  assert.throws(() => normalizeEndpoints(['*']), { status: 422 })
  assert.throws(() => normalizeEndpoints('GET /health'), { status: 422 })
})
test('API users can access only explicitly selected endpoints; no staff or static token bypass', async () => {
  const f = fixture()
  assert.equal((await f.call()).allowed, true)
  assert.equal((await f.call({ path: '/capabilities' })).status, 403)
  assert.equal((await f.call({ method: 'POST' })).status, 403)
  assert.equal((await f.call({ path: '/unknown' })).status, 403)
  assert.equal((await f.call({ bearer: 'old-shared-service-token' })).status, 401)
  assert.equal((await f.call({ bearer: jwt.sign({id:7,role:'admin'},secret) })).status, 401)
  assert.equal((await f.call({ bearer: f.token({ accountType: 'STAFF' }) })).status, 403)
})
test('permission revocation, account block and password rotation affect the next API request', async () => {
  const f = fixture(), oldToken = f.token()
  assert.equal((await f.call({ bearer: oldToken })).allowed, true)
  f.grants.clear()
  assert.equal((await f.call({ bearer: oldToken })).status, 403)
  f.grants.add('GET /health'); f.user.status = 'blocked'
  assert.equal((await f.call({ bearer: oldToken })).status, 401)
  f.user.status = 'active'; f.user.password_hash = 'different-password-hash'
  assert.equal((await f.call({ bearer: oldToken })).status, 401)
  assert.equal((await f.call()).allowed, true)
})
test('API auth fails closed on database errors and excludes supplier, Stenci and elevated accounts', async () => {
  for (const update of [{account_type:'SUPPLIER'},{auth_provider:'STENCI'},{role:'admin'}]) {
    const f = fixture(), token = f.token(); Object.assign(f.user, update)
    assert.equal((await f.call({bearer:token})).status, 401)
  }
  const middleware = createApiUserAuth({ db() { throw new Error('database unavailable') }, secret })
  const f = fixture(), result = {}
  await middleware({get:()=>`Bearer ${f.token()}`,method:'GET',path:'/health'}, {set(){},status(v){result.status=v;return this},json(){return this}},()=>assert.fail('must not allow'))
  assert.equal(result.status,503)
})
