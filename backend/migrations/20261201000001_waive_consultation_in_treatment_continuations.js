const { continuationSQL } = require('../services/guideContinuity')
const { documentsCompleteSQL } = require('../services/guideWorkflow')

exports.up = async db => {
  await db('guide_processes as gp')
    .whereNull('gp.deleted_at')
    .whereNotIn('gp.billing_status', ['BILLED', 'DELIVERED'])
    .where('gp.document_status', 'INCOMPLETE')
    .whereRaw(continuationSQL)
    .whereRaw(documentsCompleteSQL)
    .update({
      document_status: 'COMPLETE',
      authorization_status: db.raw("CASE WHEN gp.authorization_status = 'NOT_READY' THEN 'READY' ELSE gp.authorization_status END"),
    })
}

exports.down = async () => {} // Preserve clinic decisions and the recalculated status during code rollback.
