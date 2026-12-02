const { randomUUID } = require('node:crypto')
const { getAuthenticatedStenciService, normalizeStenciSessionError } = require('./authenticatedStenciService')
const { fail } = require('./whatsappAutomation')
const { prepareV1, saveV1 } = require('./financialTransferMonths')
const { run } = require('./financialTransferV1Worker')

function createFinancialTransferV1Jobs(db, config) {
  const jobs = new Map()
  const running = new Set()

  async function assertCanGenerate(actorId, action) {
    const user = await db('users').where({ id: actorId, status: 'active' }).first('role', 'account_type')
    if (user?.account_type === 'STAFF') {
      if (['admin', 'masteradmin'].includes(user.role) || process.env.PERMISSIONS_ENABLED === 'false') return
      const permission = await db('user_permissions').where({ user_id: actorId, module_key: 'financial_transfers' })
        .first('can_view', action)
      if (permission?.can_view && permission[action]) return
    }
    throw fail('A permissão para gerar repasses mudou durante a consulta.', 403)
  }

  async function start(req, branchId, targetId) {
    const context = getAuthenticatedStenciService(req, { configFactory: config })
    const prepared = await prepareV1(db, branchId, req.body, new Date(), targetId)
    const scope = JSON.stringify([branchId, targetId || prepared.referenceMonth])
    if (running.has(scope)) throw fail('Já existe um processamento em andamento. Aguarde a conclusão.', 409)
    if (running.size >= 2) throw fail('Há outras gerações V1 em andamento. Tente novamente após a conclusão.', 429)
    const jobId = randomUUID()
    const actorId = req.user.id
    running.add(scope)
    jobs.set(jobId, { actorId, branchId, result: { status: 'RUNNING' } })
    const finish = async () => {
      try {
        await run('check')
        const data = await context.service.financialTransferV1(prepared.query, jobId)
        await assertCanGenerate(actorId, targetId ? 'can_edit' : 'can_create')
        const result = await saveV1(db, branchId, actorId, prepared, data)
        const { id, total, skipped, overlaps, revision } = result
        jobs.get(jobId).result = { status: 'COMPLETE', id, total, skipped, overlaps, revision }
      } catch (cause) {
        const error = normalizeStenciSessionError(cause, context.sid, context.sessionStore)
        if (!error.status) console.error('[Repasses V1]', error.code || error.name)
        jobs.get(jobId).result = { status: 'FAILED', error: error.status ? error.message : 'Não foi possível processar o repasse V1.',
          ...(error.status && error.code ? { code: error.code } : {}) }
      } finally {
        running.delete(scope)
        setTimeout(() => jobs.delete(jobId), 30 * 60_000).unref()
      }
    }
    void finish()
    return { jobId, status: 'RUNNING' }
  }

  function status(jobId, actorId, branchId) {
    const job = jobs.get(jobId)
    if (!job || job.actorId !== actorId || job.branchId !== branchId) throw fail('Geração V1 não encontrada. Atualize a lista de repasses.', 404)
    return job.result
  }

  return { start, status }
}

module.exports = { createFinancialTransferV1Jobs }
