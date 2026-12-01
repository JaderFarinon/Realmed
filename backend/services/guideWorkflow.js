const { isContinuation, continuationSQL, consultationWaived } = require('./guideContinuity')

const documentSettings = {
  CONSULTATION_GUIDE: 'require_consultation_guide',
  PHYSIOTHERAPY_GUIDE: 'require_physiotherapy_guide',
  ELECTROSTIMULATION: 'require_electrostimulation_guide',
}
const requiredDocuments = Object.keys(documentSettings)
const documentSettingFields = Object.values(documentSettings)

const requiredByPolicy = (policy, type) => ![false, 0, '0'].includes(policy?.[documentSettings[type]])
const requiredForProcess = (policy = {}, process = policy) => requiredDocuments.filter(type =>
  !consultationWaived(process, type) && requiredByPolicy(policy, type))

async function requiredForTreatment(db, processId) {
  const policy = await db('guide_processes as gp')
    .leftJoin('patient_insurances as pi', 'pi.id', 'gp.patient_insurance_id')
    .leftJoin('insurance_providers as ip', 'ip.id', 'pi.insurance_provider_id')
    .where('gp.id', processId)
    .first('gp.continuation_of_id', 'gp.legacy_continuation', ...documentSettingFields.map(field => `ip.${field}`))
  return requiredForProcess(policy)
}

const usableGuideSQL = type => `EXISTS(SELECT 1 FROM guide_process_documents rd WHERE rd.guide_process_id=gp.id AND rd.document_type='${type}' AND rd.deleted_at IS NULL AND (rd.document_role='GENERATED' OR rd.is_usable=1))`
const completeGuideSQL = (type, requirement) => `(${usableGuideSQL(type)} OR ${requirement}${type === 'CONSULTATION_GUIDE' ? ` OR ${continuationSQL}` : ''})`
const policyWaiverSQL = type => `EXISTS(
  SELECT 1 FROM patient_insurances dpi JOIN insurance_providers dip ON dip.id=dpi.insurance_provider_id
  WHERE dpi.id=gp.patient_insurance_id AND dip.${documentSettings[type]}=0)`
const documentsCompleteSQL = requiredDocuments.map(type => completeGuideSQL(type, policyWaiverSQL(type))).join(' AND ')

const documentTransition = (complete, currentAuthorizationStatus, continuation=false) => ({
  document_status: complete ? 'COMPLETE' : 'INCOMPLETE',
  authorization_status: complete
    ? (currentAuthorizationStatus === 'NOT_READY' ? 'READY' : currentAuthorizationStatus)
    : (continuation && currentAuthorizationStatus==='READY' ? 'READY' : (['NOT_READY','READY'].includes(currentAuthorizationStatus) ? 'NOT_READY' : currentAuthorizationStatus)),
})

async function syncDocumentStatus(trx, processId) {
  const process = await trx('guide_processes').where({id:processId}).first()
  const required = await requiredForTreatment(trx, processId)
  const present = await trx('guide_process_documents').where({guide_process_id:processId}).whereIn('document_type',required).whereNull('deleted_at').where(query=>query.where({document_role:'GENERATED'}).orWhere({is_usable:true})).distinct('document_type')
  const transition = documentTransition(present.length === required.length, process.authorization_status, isContinuation(process))
  require('./treatmentStages').assertFieldsOpen(process, transition)
  await trx('guide_processes').where({id:processId}).update(transition)
  return transition
}

async function syncInsuranceDocumentStatus(trx, insuranceId, policy) {
  const complete = requiredDocuments.filter(type => requiredByPolicy(policy, type))
    .map(type => completeGuideSQL(type, '0=1')).join(' AND ') || '1=1'
  await trx('guide_processes as gp').whereNull('gp.deleted_at')
    .whereIn('gp.patient_insurance_id', trx('patient_insurances').where({ insurance_provider_id: insuranceId }).select('id'))
    .whereNotIn('gp.billing_status', ['BILLED', 'DELIVERED'])
    .update({
      document_status: trx.raw(`CASE WHEN ${complete} THEN 'COMPLETE' ELSE 'INCOMPLETE' END`),
      authorization_status: trx.raw(`CASE
        WHEN gp.authorization_status='NOT_READY' AND (${complete}) THEN 'READY'
        WHEN gp.authorization_status='READY' AND gp.continuation_of_id IS NULL AND gp.legacy_continuation=0 AND NOT (${complete}) THEN 'NOT_READY'
        ELSE gp.authorization_status END`),
    })
}

const isDocumentComplete = (documents,required=requiredDocuments) => required.every((type) => documents.some((document) =>
  document.document_type === type && !document.deleted_at && (document.document_role === 'GENERATED' || document.is_usable === true || document.is_usable === 1)))

module.exports = { documentTransition, isDocumentComplete, requiredDocuments, requiredForProcess, requiredForTreatment,
  documentSettingFields, documentsCompleteSQL, syncDocumentStatus, syncInsuranceDocumentStatus }
