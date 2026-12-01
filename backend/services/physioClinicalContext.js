const {serialize}=require('./evaluationValidation');
const {dateText}=require('./billingAgendaCollection');
const {bodyFocus}=require('./physioBodyFocus');
const fail=(message,code,status=409)=>{throw Object.assign(new Error(message),{code,status})};
async function treatmentOptions(db,patientId){
 return db('guide_processes as g').join('patients as p','p.id','g.patient_id')
  .leftJoin('physiotherapy_evaluations as e','e.guide_process_id','g.id')
  .where({'p.external_source':'STENCI','p.external_id':patientId}).whereNull('g.deleted_at')
  .select('g.id','g.guide_number','g.treatment_root_id','g.continuation_of_id','g.legacy_continuation','g.created_at','g.assessment_date','g.medical_diagnosis','g.cid','g.treatment_status','e.status as evaluation_status','e.evaluation_date','e.responsible_name')
  .orderBy('g.created_at','desc').orderBy('g.id','desc');
}
async function readEvaluation(db,patientId,processId){
 const options=await treatmentOptions(db,patientId);
 const process=options.find(item=>Number(item.id)===Number(processId));
 if(!process)throw Object.assign(new Error('Este tratamento não pertence ao paciente do agendamento.'),{status:404});
 const evaluation=await db('physiotherapy_evaluations').where({guide_process_id:process.id,status:'COMPLETED'}).first();
 return {process,evaluation:serialize(evaluation)};
}
const appointmentBindings = (db, branchId, appointmentId) => db('physio_evolutions as e')
 .where({'e.branch_id':branchId,'e.appointment_external_id':appointmentId});

async function evolutionContext(db, {branchId, appointment, date, processId, bodyPointKey, lock=false}) {
 const query = appointmentBindings(db, branchId, appointment.id)
  .leftJoin('guide_processes as g', 'g.id', 'e.guide_process_id')
  .select('e.*','g.treatment_root_id as bound_root_id').orderBy('e.id');
 const bindings = await (lock ? query.forUpdate() : query);
 const sameAppointment = row => String(row.patient_external_id)===String(appointment.patient_id) &&
  String(row.schedule_external_id)===String(appointment.schedule_id) && dateText(row.service_date)===date;
 if(bindings.some(row=>!sameAppointment(row)))
  fail('O prontuário está vinculado a outro agendamento. Confira no Stenci.','PHYSIO_EVOLUTION_CONFLICT');

 const treatments=await treatmentOptions(db,appointment.patient_id);
 const byId=new Map(treatments.map(row=>[row.id,row]));
 const currentByRoot=new Map();
 for(const treatment of treatments){
  const root=treatment.treatment_root_id||treatment.id;
  if(!currentByRoot.has(root))currentByRoot.set(root,treatment);
 }
 for(const row of bindings){
  if(row.guide_process_id===null)continue;
  const root=row.bound_root_id||row.guide_process_id;
  currentByRoot.set(root,byId.get(row.guide_process_id)||{id:row.guide_process_id});
 }
 const legacy=bindings.find(row=>row.guide_process_id===null);
 const byTreatment=new Map();
 for(const row of bindings){
  const key=row.guide_process_id??0;
  if(!byTreatment.has(key))byTreatment.set(key,[]);
  byTreatment.get(key).push(row);
 }
 const evolutionState=id=>{
  const items=byTreatment.get(id)||[];
  return items.find(row=>row.state!=='FINISHED')?.state ||
   (items.some(row=>!row.body_point_key)?'FINISHED':items.length?'PARTIAL':null);
 };
 const options=Array.from(currentByRoot.values(), row=>({
  id:row.id, guide_number:row.guide_number, assessment_date:row.assessment_date,
  medical_diagnosis:row.medical_diagnosis, cid:row.cid, treatment_status:row.treatment_status,
  evolution_state:evolutionState(row.id),
 }));
 if(legacy)options.push({id:0,evolution_state:legacy.state});
 let selected=null;
 if(processId!=null){
  const parsed=(typeof processId==='string'&&/^\d+$/.test(processId))?Number(processId):processId;
  if(!Number.isSafeInteger(parsed)||parsed<0||parsed>4294967295)
   fail('Selecione um tratamento válido.','PHYSIO_TREATMENT_INVALID',422);
  if(!options.some(item=>item.id===parsed)&&!(parsed===0&&!options.length))
   fail('Este tratamento não está disponível para o paciente do agendamento.','PHYSIO_TREATMENT_UNAVAILABLE',404);
  selected=parsed;
 }else if(legacy||!options.length)selected=0;
 else if(options.length===1)selected=options[0].id;
 const focus=selected===null?null:await bodyFocus(db,selected,byTreatment.get(selected)||[],bodyPointKey);
 const binding=focus?.binding||null;
 const hasFinalized=bindings.some(row=>row.state==='FINISHED'&&row.stenci_record_id);
 // The Stenci counter belongs to this appointment and cannot identify which of several treatments is ending.
 const progress=currentByRoot.size>1?null:(appointment.session_progress||null);
 return {selected,binding,focus,options,progress,hasFinalized,pendingOther:bindings.some(row=>row!==binding&&row.state!=='FINISHED')};
}

// Choose one verified match so that several notes from the same session never duplicate an appointment in reports.
function joinAppointmentEvolution(db, query) {
 return query.leftJoin('physio_evolutions as e', function () {
  this.on('e.id','=',db.raw(`(
   SELECT candidate.id FROM physio_evolutions AS candidate
   WHERE candidate.branch_id = a.branch_id AND candidate.appointment_external_id = a.appointment_id
     AND candidate.patient_external_id = a.patient_id AND candidate.service_date = a.service_date
     AND candidate.schedule_external_id = JSON_UNQUOTE(JSON_EXTRACT(a.snapshot, '$.scheduleId'))
   ORDER BY (candidate.state = 'FINISHED' AND candidate.stenci_record_id IS NOT NULL) DESC, candidate.id
   LIMIT 1)`));
 });
}
module.exports={treatmentOptions,readEvaluation,evolutionContext,joinAppointmentEvolution};
