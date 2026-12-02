const express=require('express');
const auth=require('../middleware/auth');
const {permissionMiddleware}=require('../middleware/permission');
const requests=require('../services/physioScheduleRequests');
const {getStenciConfig}=require('../../integrations/stenci/config');
const {createWhatsAppStenci}=require('../services/whatsappStenci');
const writes=require('../services/whatsappAppointmentWrites');
function createNotificationsRouter(db, {config=getStenciConfig, connector=createWhatsAppStenci()} = {}){
  const router=express.Router();
  router.use(auth,permissionMiddleware(['admin','masteradmin']));
  const query=userId=>db('system_notifications as n').leftJoin('system_notification_reads as r',function(){this.on('r.notification_id','=','n.id').andOn('r.user_id','=',db.raw('?', [userId]))}).where('n.audience','ADMIN');
  router.get('/',async(req,res,next)=>{
    try{
      const before=req.query.before==null?null:Number(req.query.before);
      if(before!==null&&(!Number.isSafeInteger(before)||before<1))return res.status(400).json({error:'Página de notificações inválida.'});
      const list=query(req.user.id).leftJoin('physio_schedule_requests as q','q.notification_id','n.id')
        .select('n.id','n.type','n.title','n.message','n.created_at','r.read_at','q.id as schedule_request_id').orderBy('n.id','desc').limit(21);
      if(before)list.where('n.id','<',before);
      const [items,count]=await Promise.all([list,query(req.user.id).whereNull('r.read_at').count({total:'n.id'}).first()]);
      res.set('Cache-Control','no-store').json({items:items.slice(0,20),unread:Number(count.total),hasMore:items.length>20});
    }catch(e){next(e)}
  });
  const handleRequest=action=>async(req,res,next)=>{
    res.set('Cache-Control','no-store')
    try{res.json(await action(config().branchId,Number(req.params.id),req))}
    catch(error){if(!error.status)return next(error);res.status(error.status).json({error:error.message,code:error.code})}
  }
  router.get('/schedule-requests',async(req,res,next)=>{
    res.set('Cache-Control','no-store')
    try{res.json(await requests.list(db,config().branchId,req.query))}
    catch(error){if(!error.status)return next(error);res.status(error.status).json({error:error.message,code:error.code})}
  })
  router.get('/schedule-requests/:id',handleRequest((branch,id)=>requests.detail(db,branch,id)))
  router.post('/schedule-requests/:id/approve',handleRequest((branch,id,req)=>requests.approve(db,connector,writes,branch,id,req.user.id,req.body?.confirmed)))
  router.post('/schedule-requests/:id/reject',handleRequest((branch,id,req)=>requests.reject(db,branch,id,req.user.id,req.body?.confirmed)))
  router.post('/:id/read',async(req,res,next)=>{
    try{
      const id=Number(req.params.id);
      if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Notificação inválida.'});
      if(!await db('system_notifications').where({id,audience:'ADMIN'}).first())return res.status(404).json({error:'Notificação não encontrada.'});
      await db('system_notification_reads').insert({notification_id:id,user_id:req.user.id}).onConflict(['notification_id','user_id']).ignore();
      res.status(204).end();
    }catch(e){next(e)}
  });
  return router;
}
module.exports={createNotificationsRouter};
