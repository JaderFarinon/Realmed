const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const { isFacialLoginRequest } = require('./services/facialLoginAttempts')

const db = require('./db')
const authRoutes = require('./routes/auth')
const usuariosRoutes = require('./routes/usuarios')
const permissoesRoutes = require('./routes/permissoes')
const guideCenterRoutes = require('./routes/guide-center').router
const guideOperationsRoutes = require('./routes/guide-operations')
const documentGenerationRoutes = require('./routes/document-generation')
const physiotherapyEvaluationRoutes = require('./routes/physiotherapy-evaluations')
const { createStenciRouter } = require('./routes/stenci')

const PORT = Number(process.env.PORT || 3005)

function createApp() {
  const app = express()

  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY)
  app.use(helmet())
  app.use(cors({ exposedHeaders: ['Retry-After'] }))
  app.use(express.json({ limit: '5mb' }))
  app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1000,
    // Public facial endpoints have their own attempt/cooldown and challenge limits.
    skip: isFacialLoginRequest,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Muitas requisições. Tente novamente mais tarde.' },
  }))

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
  app.use('/docs',require('./routes/integrationDocs').createIntegrationDocsRouter({db:require('./routes/guide-center').knex,loginLimiter:authRoutes.loginLimiter,onLogin:userId=>require('./services/whatsappAutomation').audit(require('./routes/guide-center').knex,'API_DOCS_LOGIN','api_user',userId,{actorId:userId})}))
  app.use('/api/public/events', require('./routes/public-events').createPublicEventsRouter(require('./routes/guide-center').knex))
  const evaluationBooking = require('./routes/evaluation-booking').createEvaluationBooking({ db: require('./routes/guide-center').knex })
  app.use('/api/public/evaluation-booking', evaluationBooking.publicRouter)
  app.use('/api/evaluation-booking', evaluationBooking.privateRouter)
  const patientPortal = require('./routes/patient-portal').createPatientPortal(require('./routes/guide-center').knex)
  app.use('/api/public/patient-portal', patientPortal.publicRouter)
  app.use('/api/patient-portal', patientPortal.privateRouter)
  const whatsapp = require('./routes/whatsapp').createWhatsAppRouters({ db: require('./routes/guide-center').knex })
  app.use('/api/integrations/whatsapp/v1', whatsapp.integrationRouter)
  app.use('/api/whatsapp', whatsapp.adminRouter)
  const live = require('./services/treatmentLiveUpdates').createTreatmentLiveUpdates()
  app.use(live.observe)
  const config = require('./knexfile')[process.env.NODE_ENV || 'development'] || require('./knexfile').development
  const guardDb = require('knex')({ ...config, pool: {min:0,max:4} })
  const editing = require('./routes/treatment-edit-locks').createEditLocks(require('./routes/guide-center').knex, guardDb)
  app.locals.editLockDb = guardDb
  app.use(editing.guard)
  app.use('/api', editing.router)
  app.get('/api/treatment-updates', require('./middleware/auth'), require('./middleware/permission').modulePermission('guide_processes'), live.stream)
  app.use('/api/auth', authRoutes)
  app.use('/api/notifications', require('./routes/notifications').createNotificationsRouter(require('./routes/guide-center').knex))
  app.use('/api/events', require('./routes/events').createEventsRouter(require('./routes/guide-center').knex))
  app.use('/api/indicators', require('./routes/indicators').createIndicatorsRouter(require('./routes/guide-center').knex))
  app.use('/api/treatment-audit', require('./routes/treatment-audit').createTreatmentAuditRouter(require('./routes/guide-center').knex))
  app.use('/api/reception-audit', require('./routes/reception-audit').createReceptionAuditRouter(require('./routes/guide-center').knex))
  app.use('/api', require('./routes/financial-transfers').createFinancialTransfersRouter(require('./routes/guide-center').knex))
  app.use('/api', require('./routes/parameter-rules').createParameterRulesRouter(require('./routes/guide-center').knex))
  app.use('/api/physio', require('./routes/physiotherapist-mode'))
  app.use('/api/supplier', require('./routes/supplier-purchase-orders').createSupplierPurchaseOrdersRouter(require('./routes/guide-center').knex))
  app.use('/api/patient-preview', require('./routes/patient-preview').createPatientPreviewRouter(require('./routes/guide-center').knex))
  app.use('/api/usuarios', usuariosRoutes)
  app.use('/api/permissoes', permissoesRoutes)
  app.use('/api', guideCenterRoutes)
  app.use('/api', require('./routes/guide-billing'))
  app.use('/api', require('./routes/physiotherapy-rotation').createRouter())
  app.use('/api', guideOperationsRoutes)
  app.use('/api', documentGenerationRoutes)
  app.use('/api', require('./routes/procedure-codes'))
  app.use('/api', require('./routes/insurance-procedures'))
  app.use('/api', physiotherapyEvaluationRoutes)
  app.use('/api/inventory', require('./routes/inventory'))
  app.use('/api/billing', require('./routes/billing'))
  app.use('/api/integrations/stenci', createStenciRouter())

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }))
  app.use((error, _req, res, _next) => {
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'O arquivo excede o limite permitido de 5 MB.' })
    console.error('[API] Erro não tratado:', error)
    res.status(500).json({ error: 'Erro interno do servidor.' })
  })

  return app
}

async function start() {
  const connection = await db.getConnection()
  try {
    await connection.query('SELECT 1')
  } finally {
    connection.release()
  }
  require('./services/billingCollectorWorker').startWorker(require('./routes/guide-center').knex)
  require('./services/receptionAuditCollection').startWorker(require('./routes/guide-center').knex)
  require('./services/whatsappHolidayAudience').startWorker(require('./routes/guide-center').knex)
  require('./services/whatsappPatientNotifications').startWorker(require('./routes/guide-center').knex)
  // Partner integrations pull all audiences through their authorized APIs.

  return createApp().listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`API disponível na porta ${PORT}`)
    // Preload models using the library's bundled sample, never a person's camera image.
    void require('./services/physiotherapistFaceRecognition').prepare().catch(error => {
      console.error('[Modo Fisioterapeuta] pré-carregamento indisponível', error.code || error.name)
    })
  })
}

if (require.main === module) {
  start().catch((error) => {
    console.error('[MySQL] Não foi possível iniciar a API:', error.message)
    process.exitCode = 1
  })
}

module.exports = { createApp, start }
