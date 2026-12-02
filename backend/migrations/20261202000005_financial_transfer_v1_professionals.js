const table = 'financial_transfer_v1_professionals'
exports.config = { transaction: false }

exports.up = async db => {
  if (!await db.schema.hasTable(table)) {
    await db.schema.createTable(table, t => {
      t.increments('id')
      t.string('external_id', 24).unique().nullable()
    })
  }
  await db.transaction(async trx => {
    const linked = await trx('professionals').where({ external_source: 'STENCI' }).whereNotNull('external_id').select('id', 'external_id')
    const existing = new Map(linked.filter(row => /^[a-f0-9]{24}$/i.test(row.external_id))
      .map(row => [row.id, row.external_id.toLowerCase()]))
    const lines = await trx('financial_transfer_lines').where({ version: 'V1' }).distinct('professional_id')
    for (const row of lines) if (!existing.has(row.professional_id)) existing.set(row.professional_id, null)
    const months = await trx('financial_transfer_months').where({ version: 'V1' }).pluck('professionals')
    for (const month of months) {
      for (const person of typeof month === 'string' ? JSON.parse(month) : month) {
        if (Number.isSafeInteger(person.id) && person.id > 0 && !existing.has(person.id)) existing.set(person.id, null)
      }
    }
    const rows = [...existing].map(([id, external_id]) => ({ id, external_id }))
    for (let offset = 0; offset < rows.length; offset += 150) {
      await trx(table).insert(rows.slice(offset, offset + 150)).onConflict('id').ignore()
    }
  })
}

exports.down = async () => {} // Keep identities used by generated V1 reports on rollback.
