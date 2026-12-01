// Uses only a disposable local database; never updates the Realmed database.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const dependency = name => require(path.join(root, 'backend/node_modules', name));
async function main() {
  const env = dependency('dotenv').parse(fs.readFileSync(path.join(root, 'backend/.env')));
  assert.ok(['localhost','127.0.0.1','::1'].includes(env.DB_HOST), 'Local database required');
  const connection = {host:env.DB_HOST,port:Number(env.DB_PORT),user:env.DB_USER,password:env.DB_PASS};
  const name = `realmed_users_verify_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const admin = await dependency('mysql2/promise').createConnection(connection);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'realmed-users-'));
  let db, server, pool, created = false;
  const routers = [];
  try {
    await admin.query('CREATE DATABASE ??', [name]); created = true;
    const secret = crypto.randomBytes(32).toString('hex');
    Object.assign(env, {DB_NAME:name,JWT_SECRET:secret,PERMISSIONS_ENABLED:'true',NODE_ENV:'test'});
    const envPath = path.join(temp,'.env');
    fs.writeFileSync(envPath, Object.entries(env).map(([k,v])=>`${k}=${JSON.stringify(String(v))}`).join('\n'), {mode:0o600});
    process.env.DOTENV_CONFIG_PATH = envPath; process.chdir(temp);
    db = dependency('knex')({client:'mysql2',connection:{...connection,database:name}});
    await db.migrate.latest({directory:path.join(root, 'backend/migrations')});
    const [person] = await db('people').insert({full_name:'Verification admin'});
    const [actor] = await db('users').insert({username:'verify-admin',person_id:person,role:'admin',status:'active'});
    const express = dependency('express'), jwt = dependency('jsonwebtoken');
    const app = express(); app.use(express.json());
    for (const [url,file] of [['usuarios','usuarios'],['permissoes','permissoes']]) {
      const router = require(path.join(root,'backend/routes',file)); routers.push(router); app.use('/api/'+url,router);
    }
    pool = require(path.join(root,'backend/db'));
    const auth = require(path.join(root,'backend/middleware/auth'));
    app.use('/api/auth',require(path.join(root,'backend/routes/auth')).createAuthRouter({db:pool,jwtSecret:secret,logger:{info(){},error(){}}}));
    app.use('/api/integrations/whatsapp/v1',require(path.join(root,'backend/routes/whatsapp')).createWhatsAppRouters({db,apiJwtSecret:secret,branchId:'api-user-test-branch'}).integrationRouter);
    const {modulePermission} = require(path.join(root,'backend/middleware/permission'));
    app.get('/api/protected',auth,modulePermission('patients'),(_req,res)=>res.json({ok:true}));
    server = app.listen(0,'127.0.0.1'); await new Promise(resolve=>server.once('listening',resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const token = id=>jwt.sign({id,role:'admin'},secret); // stale role must never bypass DB checks
    async function call(method,url,body,status=200,as=actor) {
      const response = await fetch(base+url,{method,headers:{Authorization:`Bearer ${token(as)}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const data = response.status===204?null:await response.json();
      assert.equal(response.status,status,`${method} ${url}: ${JSON.stringify(data)}`); return data;
    }
    const payload = {nome:'Verification staff',login:'01234567890',role:'user',status:'active'};
    await call('POST','/usuarios',{...payload,senha:'local-password'},400);
    await call('POST','/usuarios',{...payload,role:'doctor'},400);
    const user = await call('POST','/usuarios',payload,201);
    assert.equal(user.documento,'01234567890'); assert.equal(user.stenciLinked,false);
    assert.equal((await db('users').where({id:user.id}).first()).password,null);
    assert.equal((await db('user_permissions').where({user_id:user.id})).length,0);
    await call('POST','/usuarios',payload,409);
    await call('GET','/usuarios',undefined,403,user.id);
    await call('GET','/permissoes/users',undefined,403,user.id);
    await call('GET',`/permissoes/${user.id}`);
    await call('GET','/protected',undefined,403,user.id);
    await call('POST',`/permissoes/${user.id}`,{permissions:[{moduleKey:'patients',canView:true,canCreate:true}]});
    await call('GET','/protected',undefined,200,user.id);
    await call('POST',`/permissoes/${user.id}`,{permissions:[{moduleKey:'patients',canView:false,canEdit:true}]});
    const rights = (await call('GET',`/permissoes/${user.id}`)).permissions[0];
    assert.equal(rights.canEdit,false);
    await call('GET','/protected',undefined,403,user.id);
    await call('POST',`/permissoes/${user.id}`,{role:'admin',permissions:[]});
    await call('GET','/usuarios',undefined,200,user.id);
    await call('GET','/protected',undefined,200,user.id);
    await call('POST',`/permissoes/${user.id}`,{role:'user',permissions:[]});
    await call('GET','/usuarios',undefined,403,user.id);
    await call('GET','/protected',undefined,403,user.id);
    await call('PUT',`/usuarios/${actor}`,{nome:'Admin',login:'verify-admin',role:'user',status:'active'},403);
    await call('DELETE',`/usuarios/${actor}`,undefined,400);
    await db('users').where({id:user.id}).update({stenci_user_id:'test-stenci'});
    await call('PUT',`/usuarios/${user.id}`,{...payload,login:'other'},422);
    await call('DELETE',`/usuarios/${user.id}`,undefined,204);
    assert.equal((await db('users').where({id:user.id}).first()).status,'blocked');
    assert.ok(await db('people').where({id:user.personId}).first());
    assert.equal((await db('permission_audit').where({user_id:user.id})).length,6);
    await call('GET','/protected',undefined,401,user.id);
    await call('DELETE',`/usuarios/${user.id}`,undefined,204);
    assert.equal((await db('permission_audit').where({user_id:user.id})).length,6);
    const apiPayload = {nome:'API disposable verification',login:'verify-api',authProvider:'LOCAL',accountType:'API',role:'admin',status:'active',senha:'Disposable API password 2026!',confirmarSenha:'Disposable API password 2026!',apiEndpoints:['GET /health']};
    const apiUser = await call('POST','/usuarios',apiPayload,201);
    assert.equal(apiUser.accountType,'API');assert.equal(apiUser.role,'user');
    assert.equal((await db('user_permissions').where({user_id:apiUser.id})).length,0);
    const catalog = await call('GET','/usuarios/api-endpoints');assert.ok(catalog.items.length>=45);
    const grants = await call('GET',`/usuarios/${apiUser.id}/api-permissions`);assert.deepEqual(grants.endpoints,['GET /health']);
    const apiLogin = async password => {
      const response = await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:apiPayload.login,password})});
      const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.expiresInSeconds,7200);assert.equal(data.user.accountType,'API');return data.token;
    };
    let apiToken = await apiLogin(apiPayload.senha);
    const apiCall = async (url,status=200,tokenValue=apiToken) => {
      const response=await fetch(base+url,{headers:{Authorization:`Bearer ${tokenValue}`}});const data=await response.json();assert.equal(response.status,status,`${url}: ${JSON.stringify(data)}`);return data;
    };
    await apiCall('/integrations/whatsapp/v1/health');
    await apiCall('/integrations/whatsapp/v1/capabilities',403);
    await apiCall('/usuarios',403);await apiCall('/auth/me',403);await apiCall('/protected',403);
    process.env.PERMISSIONS_ENABLED='false';await apiCall('/protected',403);process.env.PERMISSIONS_ENABLED='true';
    await call('POST',`/permissoes/${apiUser.id}`,{permissions:[]},422);
    await call('PUT',`/usuarios/${apiUser.id}/physiotherapist`,{professionalId:null},422);
    await call('PUT',`/usuarios/${apiUser.id}/api-permissions`,{revision:grants.revision,endpoints:['GET /capabilities']});
    await apiCall('/integrations/whatsapp/v1/health',403);await apiCall('/integrations/whatsapp/v1/capabilities');
    await call('PUT',`/usuarios/${apiUser.id}/api-permissions`,{revision:grants.revision,endpoints:['GET /health']},409);
    await call('PUT',`/usuarios/${apiUser.id}/api-permissions`,{revision:grants.revision+1,endpoints:['*']},422);
    await apiCall('/integrations/whatsapp/v1/capabilities');
    const nextPassword='Rotated API password 2026!';
    await call('PUT',`/usuarios/${apiUser.id}`,{...apiPayload,senha:nextPassword,confirmarSenha:nextPassword});
    await apiCall('/integrations/whatsapp/v1/capabilities',401);
    apiToken=await apiLogin(nextPassword);await apiCall('/integrations/whatsapp/v1/capabilities');
    await call('DELETE',`/usuarios/${apiUser.id}`,undefined,204);await apiCall('/integrations/whatsapp/v1/capabilities',401);
    assert.ok((await db('permission_audit').where({user_id:apiUser.id})).length>=4);
    console.log('PASS: user permissions, API account creation/login, endpoint grant/revoke, revision conflict, denied internal/staff access, password rotation, block and audit. Disposable local accounts only.');
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    for(const router of routers) await router.knex.destroy();
    if(pool) await pool.end();
    if(db) await db.destroy();
    if(created && /^realmed_users_verify_\d+_[a-f0-9]{6}$/.test(name)) await admin.query('DROP DATABASE ??',[name]);
    await admin.end(); process.chdir(root);
    if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep)) throw new Error('Unexpected temporary directory');
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error({code:error.code||error.name,message:error.code?.startsWith('ER_')?'Database verification failed':error.message});process.exitCode=1});
