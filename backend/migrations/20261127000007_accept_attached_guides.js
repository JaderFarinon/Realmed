const { documentsCompleteSQL, requiredDocuments } = require('../services/guideWorkflow')

exports.up = async db => {
  const unreviewed = (trx, table = 'guide_process_documents') => trx(table)
    .where({ document_role: 'RECEIVED' })
    .whereIn('document_type', requiredDocuments)
    .whereNull('deleted_at')
    .whereNull('is_usable')

  await db.transaction(async trx => {
    const candidates = await trx('guide_processes as gp')
      .whereNull('gp.deleted_at')
      .whereNotIn('gp.billing_status', ['BILLED', 'DELIVERED'])
      .whereExists(unreviewed(trx, 'guide_process_documents as d')
        .whereColumn('d.guide_process_id', 'gp.id'))
      .orderBy('gp.id')
      .forUpdate()
      .pluck('gp.id')

    for (let offset = 0; offset < candidates.length; offset += 500) {
      const ids = candidates.slice(offset, offset + 500)
      await unreviewed(trx).whereIn('guide_process_id', ids).update({ is_usable: true })
      await trx('guide_processes as gp')
        .whereIn('gp.id', ids)
        .whereRaw(documentsCompleteSQL)
        .update({
          document_status: 'COMPLETE',
          authorization_status: trx.raw("CASE WHEN authorization_status = 'NOT_READY' THEN 'READY' ELSE authorization_status END"),
        })
    }
  })
}

exports.down = async () => {} // Preserve accepted attachments during application rollback.
