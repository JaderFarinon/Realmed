const { createHash } = require('node:crypto')
const { dateOnly } = require('./evaluationBooking')

async function createFromEvaluation(trx, { result, branch, actorId, channel, context, quoted }) {
  const externalId = String(result?.patientId || '')
  const appointmentId = String(result?.appointmentId || '')
  const assessmentDate = dateOnly(String(result?.startDate || '').slice(0, 10))
  if (!result?.reconciled || !externalId || externalId.length > 120 || !appointmentId || !assessmentDate) {
    throw new Error('Evaluation receipt is incomplete')
  }
  const reference = createHash('sha256').update(JSON.stringify([branch, appointmentId])).digest('hex')
  const origin = { external_source: 'STENCI_EVALUATION', external_reference: reference }
  const current = await trx('guide_processes').where(origin).first('id')
  if (current) return { ...result, treatmentId: current.id }

  const { cpf, details } = context
  const formattedCpf = cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  const identity = { external_source: 'STENCI', external_id: externalId }
  const candidates = await trx('patients').where(query => query.where(identity).orWhereIn('cpf', [cpf, formattedCpf])).orderBy('id').forUpdate()
  if (candidates.length > 1) throw new Error('Evaluation patient identity requires review')
  let patientId = candidates[0]?.id
  if (patientId) {
    const patient = candidates[0]
    if (patient.external_id !== externalId || patient.external_source !== 'STENCI') {
      const birthDate = patient.birth_date instanceof Date ? patient.birth_date.toISOString().slice(0, 10) : String(patient.birth_date).slice(0, 10)
      if (patient.external_id || ![null, '', 'LOCAL'].includes(patient.external_source) || birthDate !== details.birthDate) throw new Error('Evaluation patient identity requires review')
      await trx('patients').where({ id: patientId }).update(identity)
    }
  } else {
    ;[patientId] = await trx('patients').insert({
      ...identity, cpf, full_name: details.name,
      birth_date: details.birthDate, phone: context.patient?.phone || details.phone,
    })
  }

  const provider = await trx('insurance_providers').where({
    external_source: 'STENCI', external_id: quoted.insurance.insuranceId, active: true,
  }).first('id')
  let patientInsuranceId = null
  if (provider) {
    const plan = {
      patient_id: patientId, insurance_provider_id: provider.id,
      plan_external_id: quoted.insurance.planId, card_number: details.cardNumber, active: true,
    }
    const existing = await trx('patient_insurances').where(plan).first('id')
    if (existing) patientInsuranceId = existing.id
    else {
      ;[patientInsuranceId] = await trx('patient_insurances').insert({
        ...plan, plan: quoted.insurance.planName || null, card_expiration: details.cardExpiry || null,
      })
    }
  }
  const [treatmentId] = await trx('guide_processes').insert({
    ...origin, patient_id: patientId, patient_insurance_id: patientInsuranceId,
    assessment_date: assessmentDate, created_by: actorId || null,
  })
  await trx('guide_processes').where({ id: treatmentId }).update({ treatment_root_id: treatmentId })
  await trx('guide_process_history').insert({
    guide_process_id: treatmentId, user_id: actorId || null, action: 'TREATMENT_CREATED',
    metadata: JSON.stringify({ channel, appointmentId }),
  })
  return { ...result, treatmentId }
}

module.exports = { createFromEvaluation }
