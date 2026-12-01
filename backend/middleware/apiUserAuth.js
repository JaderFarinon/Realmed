const jwt = require('jsonwebtoken')
const crypto = require('node:crypto')
const { matchEndpoint } = require('../services/apiEndpointCatalog')
const credentialVersion = hash => crypto.createHash('sha256').update(String(hash || '')).digest('hex')
const AUDIENCE = 'realmed-api-user'
function createApiUserAuth({ db, secret = process.env.JWT_SECRET }) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const denied = (status, error, code) => res.status(status).json({ error, code })
    if (!secret) return denied(503, 'Autenticação da API não configurada.', 'API_AUTH_NOT_CONFIGURED')
    const match = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') || '')
    if (!match) return denied(401, 'Informe o token do usuário API.', 'API_AUTH_REQUIRED')
    let identity
    try { identity = jwt.verify(match[1], secret, { algorithms: ['HS256'], audience: AUDIENCE }) }
    catch { return denied(401, 'Token API inválido ou expirado. Faça login novamente.', 'API_TOKEN_INVALID') }
    if (identity.accountType !== 'API' || !Number.isSafeInteger(identity.id) || typeof identity.credentialVersion !== 'string')
      return denied(403, 'Esta API exige um usuário do tipo API.', 'API_ACCOUNT_REQUIRED')
    try {
      const user = await db('users').where({ id: identity.id, status: 'active', account_type: 'API', auth_provider: 'LOCAL', role: 'user' }).first('id', 'password_hash')
      if (!user?.password_hash || credentialVersion(user.password_hash) !== identity.credentialVersion)
        return denied(401, 'Conta ou credencial API indisponível. Faça login novamente.', 'API_ACCESS_DISABLED')
      const endpoint = matchEndpoint(req.method, req.path)
      const grant = endpoint && await db('api_user_endpoint_permissions').where({ user_id: user.id, endpoint_key: endpoint.key }).first('user_id')
      if (!grant) return denied(403, 'Este usuário API não tem acesso a este endpoint.', 'API_ENDPOINT_DENIED')
      req.apiUser = { id: user.id, endpointKey: endpoint.key }
      return next()
    } catch {
      return denied(503, 'Não foi possível conferir o acesso à API.', 'API_ACCESS_UNAVAILABLE')
    }
  }
}
module.exports = { createApiUserAuth, credentialVersion, AUDIENCE }
