const test=require('node:test'),assert=require('node:assert/strict');
const {missing,assertComplete,proceduresSQL}=require('../services/centralRequirements');
const types=['CONSULTATION','PHYSIOTHERAPY','ELECTROSTIMULATION'];
const docs=['CONSULTATION_GUIDE','PHYSIOTHERAPY_GUIDE','ELECTROSTIMULATION'].map(document_type=>({document_type,document_role:'GENERATED'}));
const procedures=types.map(type=>({type,requested_quantity:1}));
test('central requires each procedure type and each usable document independently',()=>{
 assert.deepEqual(missing(procedures,docs),[]);
 for(let i=0;i<3;i++){
  assert.equal(missing(procedures.filter((_,j)=>i!==j),docs).length,1);
  assert.equal(missing(procedures,docs.filter((_,j)=>i!==j)).length,1);
  assert.equal(missing(procedures,docs.map((d,j)=>i===j?{...d,deleted_at:'2026-11-10'}:d)).length,1);
  assert.equal(missing(procedures,docs.map((d,j)=>i===j?{...d,document_role:'RECEIVED',is_usable:0}:d)).length,1);
 }
 assert.equal(missing([...procedures,{type:'OTHER',requested_quantity:5}],docs).length,0);
 assert.equal(missing(procedures.map(p=>({...p,requested_quantity:0})),docs).length,3);
 assert.deepEqual(missing(procedures,docs.map(d=>({...d,document_role:'RECEIVED',is_usable:1}))),[]);
 for(const type of types)assert.ok(proceduresSQL.includes(type));
});
test('API central requirement assertion rejects missing types instead of inferring from documents',async()=>{
 let rows=procedures.slice(1);
 const db=table=>{const q={join:()=>q,leftJoin:()=>q,where:()=>q,whereNull:()=>q,first:async()=>null,select:()=>Promise.resolve(rows),then:(resolve,reject)=>Promise.resolve(table==='guide_process_documents'?docs:rows).then(resolve,reject)};return q;};
 await assert.rejects(assertComplete(db,{id:1}),e=>e.status===422&&e.code==='CENTRAL_REQUIREMENTS_MISSING'&&e.missing.length===1);
 rows=procedures;await assertComplete(db,{id:1});
});
test('continuations waive the consultation procedure and require positive quantities for therapy',()=>{
 const therapyDocs=docs.slice(1), required=therapyDocs.map(doc=>doc.document_type);
 for (const process of [{continuation_of_id:10},{legacy_continuation:1}]) {
  assert.deepEqual(missing(procedures.slice(1),therapyDocs,required,process),[]);
  assert.deepEqual(missing(procedures,therapyDocs,required,process),[]);
  assert.deepEqual(missing([{...procedures[1],requested_quantity:0},procedures[2]],therapyDocs,required,process),['Procedimento: Sessão de fisioterapia']);
 }
 assert.deepEqual(missing(procedures.slice(1),therapyDocs,required,{legacy_continuation:0}),['Procedimento: Consulta / avaliação']);
});
test('insurer requirements waive document types independently of the corresponding procedures',()=>{
 const { requiredForProcess }=require('../services/guideWorkflow');
 const required=requiredForProcess({require_electrostimulation_guide:0});
 assert.deepEqual(missing(procedures,docs.slice(0,2),required),[]);
 assert.deepEqual(missing(procedures.slice(0,2),docs.slice(0,2),required),['Procedimento: Eletroestimulação']);
 const none=requiredForProcess({require_consultation_guide:false,require_physiotherapy_guide:false,require_electrostimulation_guide:false});
 assert.deepEqual(missing(procedures,[],none),[]);
});
