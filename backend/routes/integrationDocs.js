const express=require('express'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),bcrypt=require('bcryptjs'),rateLimit=require('express-rate-limit')
const {credentialVersion}=require('../middleware/apiUserAuth')
const docsRoot=path.resolve(__dirname,'../integration-docs')
const filenames=['index.html','integracao-whatsapp.html','whatsapp-realmed-openapi.yaml','realmed-whatsapp.postman_collection.json','fluxo-whatsapp-realmed.drawio','fluxos-whatsapp-realmed.html']
const files=new Map(filenames.map(name=>['/'+name,name]));files.set('/','index.html')
const lifetime=3600000,escape=x=>String(x).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const tokenHash=x=>crypto.createHash('sha256').update(x).digest('hex')
const dummyHash=bcrypt.hashSync('realmed-docs-unknown-account-no-login',10)
const destination=x=>typeof x==='string'&&x.startsWith('/docs/')&&files.has(x.slice(5))?x:'/docs/'
function policy(filename){
 const text=filename?.endsWith('.html')?fs.readFileSync(path.join(docsRoot,filename),'utf8'):''
 const hashes=[...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([,s])=>`'sha256-${crypto.createHash('sha256').update(s.replace(/\r\n?/g,'\n')).digest('base64')}'`)
 return `default-src 'none'; script-src ${hashes.join(' ')||"'none'"}; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`
}
function loginPage(next,message=''){
 return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Entrar nas documentações | Realmed</title><style>*{box-sizing:border-box}body{margin:0;background:#f3f6f8;color:#182734;font:16px/1.55 system-ui,sans-serif}main{width:min(100% - 2rem,29rem);margin:clamp(2rem,10vh,6rem) auto;padding:clamp(1.25rem,5vw,2rem);background:#fff;border:1px solid #dce4e9;border-radius:.875rem}h1{margin:.5rem 0;line-height:1.2;font-size:1.75rem}.brand{color:#105477;font-weight:750}p{margin:0 0 1.2rem}label{display:block;margin:.9rem 0 .35rem;font-weight:600}input,button{width:100%;min-height:2.75rem;padding:.55rem .75rem;border:1px solid #738b9c;border-radius:.4rem;font:inherit}button{margin-top:1.25rem;border-color:#105477;color:#fff;background:#105477;font-weight:700;cursor:pointer}:focus-visible{outline:3px solid #2c76a1;outline-offset:2px}.error{color:#a12420;margin-top:1rem}</style></head><body><main><div class="brand">REALMED</div><h1>Documentações técnicas</h1><p>Entre com o usuário e a senha da sua conta API Realmed.</p>${message?`<p class="error" role="alert">${escape(message)}</p>`:''}<form method="post" action="/docs/login"><input type="hidden" name="destino" value="${escape(next)}"><label for="username">Usuário</label><input id="username" name="username" autocomplete="username" maxlength="300" required><label for="password">Senha</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="4096" required><button type="submit">Entrar</button></form></main></body></html>`
}
function createIntegrationDocsRouter({db,secure=process.env.NODE_ENV==='production',loginLimiter,now=()=>Date.now(),hasher=bcrypt,onLogin=async()=>{}}={}){
 if(!db)throw Error('Banco obrigatório para o acesso às documentações.')
 const router=express.Router(),sessions=new Map(),cookieName=secure?'__Secure-realmed_docs':'realmed_docs',cookieOptions={secure,httpOnly:true,sameSite:'lax',path:'/docs'}
 const limiter=loginLimiter||rateLimit({windowMs:900000,limit:10,skipSuccessfulRequests:true,standardHeaders:'draft-8',legacyHeaders:false,message:'Muitas tentativas. Aguarde 15 minutos.'})
 const readCookie=req=>{const values=(req.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));const token=values.length===1?values[0].slice(cookieName.length+1):'';return /^[a-f0-9]{64}$/.test(token)?tokenHash(token):null}
 const userQuery=()=>db('users').where({status:'active',account_type:'API',auth_provider:'LOCAL',role:'user'})
 const sameOrigin=(req,res,next)=>req.get('sec-fetch-site')==='cross-site'||req.get('origin')!==`${secure?'https':req.protocol}://${req.get('host')}`?res.status(403).type('text').send('Origem não autorizada.'):next()
 const unavailable=res=>res.status(503).send(loginPage('/docs/','Acesso temporariamente indisponível. Tente novamente.'))
 router.use((_req,res,next)=>{res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex','Content-Security-Policy':policy(),'Referrer-Policy':'same-origin'});next()})
 router.get('/login',(req,res)=>res.send(loginPage(destination(req.query.destino))))
 router.post('/login',sameOrigin,express.urlencoded({extended:false,limit:'12kb',parameterLimit:3}),limiter,async(req,res)=>{
  const {username,password,destino}=req.body||{},next=destination(destino)
  if(typeof username!=='string'||!username.trim()||username.length>300||typeof password!=='string'||!password||password.length>4096)return res.status(400).send(loginPage(next,'Informe o usuário e a senha da sua conta API.'))
  try{
   const user=await userQuery().where({username:username.trim()}).first('id','password_hash')
   const valid=Buffer.byteLength(password,'utf8')<=72&&await hasher.compare(password,user?.password_hash||dummyHash)
   if(!user?.password_hash||!valid)return res.status(401).send(loginPage(next,'Usuário ou senha inválidos, ou conta API indisponível.'))
   const stamp=now();for(const[key,value]of sessions)if(value.expires<=stamp)sessions.delete(key)
   sessions.delete(readCookie(req));if(sessions.size>=2000)return unavailable(res)
   await onLogin(user.id)
   const token=crypto.randomBytes(32).toString('hex');sessions.set(tokenHash(token),{userId:user.id,version:credentialVersion(user.password_hash),expires:stamp+lifetime})
   res.cookie(cookieName,token,{...cookieOptions,maxAge:lifetime});return res.redirect(303,next)
  }catch{return unavailable(res)}
 })
 router.post('/logout',sameOrigin,(req,res)=>{sessions.delete(readCookie(req));res.clearCookie(cookieName,cookieOptions);res.redirect(303,'/docs/login')})
 router.use(async(req,res)=>{
  if(!['GET','HEAD'].includes(req.method))return res.status(405).set('Allow','GET, HEAD').end()
  const file=files.get(req.path);if(!file)return res.sendStatus(404)
  const key=readCookie(req),session=sessions.get(key)
  try{
   const user=session&&session.expires>now()?await userQuery().where({id:session.userId}).first('id','password_hash'):null
   if(!user?.password_hash||credentialVersion(user.password_hash)!==session?.version){if(key){sessions.delete(key);res.clearCookie(cookieName,cookieOptions)}return res.redirect(303,'/docs/login?destino='+encodeURIComponent('/docs'+req.path))}
   res.set('Content-Security-Policy',policy(file))
   if(/\.(json|yaml|drawio)$/.test(file))res.attachment(file)
   return res.sendFile(file,{root:docsRoot,lastModified:false,cacheControl:false})
  }catch{return unavailable(res)}
 })
 return router
}
module.exports={createIntegrationDocsRouter,filenames,docsRoot}
