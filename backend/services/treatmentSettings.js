const fail = (message, status) => { throw Object.assign(new Error(message), { status }) }
const singleton = db => db('treatment_settings').where({ id: 1 })

function settings(row) {
  if (!row) fail('A configuração de Gestão de Tratamentos está indisponível.', 503)
  return {
    validate_authorization_date_order: Number(row.validate_authorization_date_order) !== 0,
    revision: Number(row.revision),
  }
}

async function getSettings(db, lockForDecision = false) {
  const query = singleton(db)
  if (lockForDecision) query.forShare()
  return settings(await query.first())
}

async function saveSettings(db, input, actorId) {
  const enabled = input?.validate_authorization_date_order
  const revision = input?.revision
  if (typeof enabled !== 'boolean' || !Number.isSafeInteger(revision) || revision < 0)
    fail('Informe uma configuração válida e sua revisão atual.', 422)

  return db.transaction(async trx => {
    const current = settings(await singleton(trx).forUpdate().first())
    if (current.revision !== revision) fail('Outra pessoa alterou esta configuração. Recarregue antes de salvar.', 409)
    if (current.validate_authorization_date_order === enabled) return current

    const updated = { validate_authorization_date_order: enabled, revision: revision + 1 }
    await singleton(trx).update({ ...updated, updated_by: actorId, updated_at: trx.fn.now() })
    return updated
  })
}

module.exports = { getSettings, saveSettings }
