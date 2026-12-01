const procedureLabels = {CONSULTATION:'Consulta / avaliação',PHYSIOTHERAPY:'Sessão de fisioterapia',ELECTROSTIMULATION:'Eletroestimulação'};
const documentLabels = {CONSULTATION_GUIDE:'Guia de consulta / avaliação',PHYSIOTHERAPY_GUIDE:'Guia de fisioterapia',ELECTROSTIMULATION:'Guia de eletroestimulação'};
const workflow = require('./guideWorkflow');
const { isContinuation, continuationSQL } = require('./guideContinuity');
function missing(procedures, documents, required = workflow.requiredDocuments, process) {
  const continuation = isContinuation(process);
  return [
    ...Object.entries(procedureLabels)
      .filter(([type]) => !(continuation && type === 'CONSULTATION') && !procedures.some(p => p.type === type && Number(p.requested_quantity) > 0))
      .map(([,label]) => 'Procedimento: '+label),
    ...required.filter(type => !workflow.isDocumentComplete(documents,[type])).map(type => documentLabels[type]),
  ];
}
async function assertComplete(db, process) {
  const processId = process.id;
  const [procedures,documents,required] = await Promise.all([
    db('guide_process_procedures as crp').join('procedures as cr','cr.id','crp.procedure_id').where('crp.guide_process_id',processId).select('cr.type','crp.requested_quantity'),
    db('guide_process_documents').where({guide_process_id:processId}).whereNull('deleted_at'),
    workflow.requiredForTreatment(db, processId),
  ]);
  const pending = missing(procedures,documents,required,process);
  if (pending.length) throw Object.assign(new Error('Complete a Central de Guias antes de continuar. Falta: '+pending.join('; ')+'.'),{status:422,code:'CENTRAL_REQUIREMENTS_MISSING',missing:pending});
}
const proceduresSQL = `(SELECT COUNT(DISTINCT cr.type)
  FROM guide_process_procedures crp JOIN procedures cr ON cr.id=crp.procedure_id
  WHERE crp.guide_process_id=gp.id AND cr.type IN ('CONSULTATION','PHYSIOTHERAPY','ELECTROSTIMULATION')
  AND (cr.type <> 'CONSULTATION' OR NOT ${continuationSQL}) AND crp.requested_quantity>0)
  = (CASE WHEN ${continuationSQL} THEN 2 ELSE 3 END)`;
module.exports={procedureLabels,documentLabels,missing,assertComplete,proceduresSQL};
