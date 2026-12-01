const express = require('express')
const auth = require('../middleware/auth')
const { modulePermission } = require('../middleware/permission')
const { getStenciConfig } = require('../../integrations/stenci/config')
const scheduling = require('../services/treatmentAuditScheduling')
const appointmentWrites = require('../services/whatsappAppointmentWrites')
const { fail } = require('../services/whatsappAutomation')
const { dateText } = require('../services/billingAgendaCollection')

function createTreatmentAuditRouter(db, service = require('../services/treatmentAudit'), readAuditBatch = require('../services/billingCollectorWorker').serviceBatch(), stenciConnector = null) {
  const router = express.Router()
  const stenci = stenciConnector || require('../services/whatsappStenci').createWhatsAppStenci()
  const branch = () => {
    const value = String(getStenciConfig().branchId || '')
    if (!value || value.length > 64) throw fail('A unidade Stenci desta instalação não está configurada.', 503, 'STENCI_BRANCH_NOT_CONFIGURED')
    return value
  }
  const source = async appointmentId => {
    if (!/^[a-f0-9]{24,32}$/i.test(String(appointmentId || ''))) throw fail('Agendamento inválido.', 400, 'AUDIT_APPOINTMENT_INVALID')
    const row = await db('billing_stenci_appointments').where({ branch_id: branch(), external_id: String(appointmentId) })
      .select('external_id', 'service_date', 'schedule_id', 'schedule_name', 'patient_external_id', 'patient_name', 'start_at', 'status').first()
    if (!row || row.status !== 'rescheduled') throw fail('A remarcação não está mais pendente na auditoria.', 409, 'AUDIT_ALERT_RESOLVED')
    return row
  }
  const handle = operation => async (req, res) => {
    try { await operation(req, res) } catch (error) {
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível concluir a correção.', code: error.code || 'TREATMENT_AUDIT_CORRECTION_ERROR' })
    }
  }
  router.get('/', auth, modulePermission('guide_processes'), async (req, res) => {
    try {
      const period = service.resolvePeriod({ dateFrom: req.query.date_from, dateTo: req.query.date_to })
      const result = await service.load(db, getStenciConfig().branchId, { coverageFrom: period.from, coverageTo: period.to })
      const search = String(req.query.search || '').trim().toLocaleLowerCase('pt-BR')
      const stage = String(req.query.stage || '')
      const severity = String(req.query.severity || '')
      const inScope = row => row.evidenceDate >= period.from && row.evidenceDate <= period.to && (!stage || row.stage === stage) && (!severity || row.severity === severity)
      const fixedAlerts = result.alerts.filter(inScope)
      const appointmentChecks = (result.appointmentChecks || []).filter(inScope)
      const attribution = service.enrichAppointmentActors
        ? await service.enrichAppointmentActors(db, getStenciConfig().branchId, [...fixedAlerts, ...appointmentChecks], { readBatch: readAuditBatch })
        : { alerts: [...fixedAlerts, ...appointmentChecks], limitations: [] }
      const fixedIds = new Set(fixedAlerts.map(row => row.id))
      const attributedFixed = attribution.alerts.filter(row => fixedIds.has(row.id))
      const attributedChecks = attribution.alerts.filter(row => !fixedIds.has(row.id))
      const reconciliation = service.reconcileAppointmentHistories
        ? await service.reconcileAppointmentHistories(db, getStenciConfig().branchId, attributedChecks, {
          readBatch: readAuditBatch,
          forceRefresh: String(req.query.refresh_history || '') === '1',
        })
        : { open: attributedChecks, corrected: [], limitations: [] }
      const openAlerts = [...attributedFixed, ...reconciliation.open]
      const matchesSearch = row => [row.patientName, row.title, row.detail, row.insuranceName, row.agendaReference, row.referenceUser, row.responsibleUser, row.correctionSchedule, row.correctionProfessional]
        .some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(search))
      const visible = search ? openAlerts.filter(matchesSearch) : openAlerts
      const correctedAlerts = search ? reconciliation.corrected.filter(matchesSearch) : reconciliation.corrected
      const { appointmentChecks: _privateChecks, ...publicResult } = result
      res.set('Cache-Control', 'no-store').json({
        ...publicResult,
        alerts: visible,
        correctedAlerts,
        limitations: [...result.limitations, ...attribution.limitations, ...reconciliation.limitations],
        summary: service.summarize(visible),
        filteredTotal: visible.length,
        correctedTotal: correctedAlerts.length,
        period,
      })
    } catch (error) {
      console.error('[Auditoria de tratamentos]', error)
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível calcular a auditoria de tratamentos.' })
    }
  })
  router.get('/appointments/:appointmentId/suggestion', auth, modulePermission('guide_processes', 'edit'), handle(async (req, res) => {
    if (String(req.query.alert_type || '') !== 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT') throw fail('Este tipo de alerta ainda não possui agendamento assistido.', 409, 'AUDIT_CORRECTION_NOT_AVAILABLE')
    const context = await scheduling.buildContext(stenci, await source(req.params.appointmentId))
    res.set('Cache-Control', 'no-store').json(context)
  }))
  router.post('/appointments/:appointmentId/schedule', auth, modulePermission('guide_processes', 'edit'), handle(async (req, res) => {
    if (String(req.body?.alertType || '') !== 'RESCHEDULE_WITHOUT_NEW_APPOINTMENT') throw fail('Este tipo de alerta ainda não possui agendamento assistido.', 409, 'AUDIT_CORRECTION_NOT_AVAILABLE')
    const row = await source(req.params.appointmentId)
    const context = await scheduling.buildContext(stenci, row)
    const selection = scheduling.validateSelection(context, req.body)
    const requestKey = String(req.get('Idempotency-Key') || '')
    if (!/^[A-Za-z0-9._:-]{8,100}$/.test(requestKey)) throw fail('Atualize a sugestão antes de confirmar novamente.', 400, 'IDEMPOTENCY_KEY_REQUIRED')
    const locator = { appointmentId: String(row.external_id), date: dateText(row.service_date), scheduleId: String(row.schedule_id) }
    const target = selection.target
    const result = await appointmentWrites.execute({
      db, branchId: branch(), operationKey: `audit:${req.user.id}:${requestKey}`, kind: selection.mode === 'FIT_IN' ? 'AUDIT_RESCHEDULE_FIT_IN' : 'AUDIT_RESCHEDULE_CREATE',
      input: { alertType: req.body.alertType, mode: selection.mode, sourceAppointmentId: locator.appointmentId, target },
      targetKey: `${branch()}:${target.scheduleId}:${target.startDate}`, sourceAppointmentId: locator.appointmentId, actorId: req.user.id,
      executor: () => selection.mode === 'FIT_IN'
        ? stenci.copyAppointmentFitIn(locator, target, String(row.patient_external_id))
        : stenci.copyAppointment(locator, target, String(row.patient_external_id)),
    })
    await db('stenci_patient_appointment_history_cache').where({ branch_id: branch(), patient_id: String(row.patient_external_id) }).del()
    res.status(201).set('Cache-Control', 'no-store').json(result)
  }))
  return router
}
module.exports = { createTreatmentAuditRouter }
