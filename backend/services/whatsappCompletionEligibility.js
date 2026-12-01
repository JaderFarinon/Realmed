const {fail}=require('./whatsappAutomation')
const time=x=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(String(x))?x:String(x)+(String(x).length===16?':00-03:00':'-03:00'))
async function eligible(connector,patientId,appointmentId){
 if(!connector?.history)throw fail('A conferência atual do histórico está indisponível.',503,'COMPLETION_HISTORY_REQUIRED')
 const history=await connector.history(patientId)
 if(!Array.isArray(history?.items))throw fail('Histórico incompleto para conferir conclusão.',503,'COMPLETION_HISTORY_INCOMPLETE')
 const origin=history.items.find(x=>x.appointmentId===appointmentId&&x.patientId===patientId)
 if(!origin||origin.status!=='finished')return false
 const at=time(origin.startDate)
 if(!Number.isFinite(at)||history.items.some(x=>x.patientId!==patientId||!Number.isFinite(time(x.startDate))))throw fail('Histórico incompleto para conferir conclusão.',503,'COMPLETION_HISTORY_INCOMPLETE')
 return !history.items.some(x=>['scheduled','confirmed','waiting','in_attendance'].includes(x.status)&&time(x.startDate)>at)
}
module.exports={eligible}
