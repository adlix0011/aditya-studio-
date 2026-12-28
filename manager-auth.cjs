'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const scrypt=require('node:util').promisify(crypto.scrypt);
module.exports=({dataDir,getDb,mongoConfigured,readBody,isOwnerAuthed,requireAdminAuth,establishAdminSession=()=>{}})=>{
 const sessionAge=30*86400;
 const file=path.join(dataDir,'manager-private.json');let queue=Promise.resolve();
 const serial=fn=>{const next=queue.then(fn,fn);queue=next.catch(()=>{});return next};
 const hash=v=>crypto.createHash('sha256').update(String(v||'')).digest('hex');
 const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
 const desktop=req=>!/Android|iPhone|iPad|iPod|Mobile/i.test(req.headers['user-agent']||'')&&/Windows NT|Macintosh|X11|CrOS/.test(req.headers['user-agent']||'')&&req.headers['sec-ch-ua-mobile']!=='?1';
 const cookies=req=>Object.fromEntries(String(req.headers.cookie||'').split(';').map(v=>v.trim().split('=')));
 function db(){const d=getDb();if(mongoConfigured()&&!d)fail('Database connecting. Please retry.',503);return d}
 async function load(){const d=db();if(d)return d.collection('manager_auth').findOne({_id:'primary'});try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}}
 function devices(a){return Array.isArray(a?.devices)?a.devices:(a?.pcHash?[{pcHash:a.pcHash,sessionHash:a.sessionHash||'',expires:a.expires||0}]:[])}
 async function save(value){value={...value,devices:devices(value)};delete value.pcHash;delete value.sessionHash;delete value.expires;const d=db();if(d)return d.collection('manager_auth').replaceOne({_id:'primary'},{...value,_id:'primary'},{upsert:true});fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(value),{mode:0o600});fs.renameSync(file+'.tmp',file)}
 function cookie(req,res,name,value,age){const secure=req.socket.encrypted||String(req.headers['x-forwarded-proto']).split(',')[0]==='https';const old=res.getHeader?.('Set-Cookie')||[];res.setHeader('Set-Cookie',[...(Array.isArray(old)?old:[old]),name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'')])}
 const publicUser=a=>({role:'manager',mobile:a.mobile,fullName:'Studio Manager',scope:':studio-manager',verified:true,skills:[],photo:'',address:'',village:'',presentDays:[],attendancePoints:0});
 async function authorize(req,res){
  req.managerAccount=null;const c=cookies(req);if(!c.as_manager_session||!c.as_manager_pc||!desktop(req))return;
  const device=a=>devices(a).find(d=>d.pcHash===hash(c.as_manager_pc));
  const valid=a=>a?.enabled&&device(a)?.sessionHash===hash(c.as_manager_session)&&device(a)?.expires>Date.now();
  const a=await load();if(!valid(a))return;
  if(res&&device(a).expires<Date.now()+(sessionAge-86400)*1000){
   await serial(async()=>{const latest=await load();if(!valid(latest))return;await save({...latest,devices:devices(latest).map(d=>d.pcHash===hash(c.as_manager_pc)?{...d,expires:Date.now()+sessionAge*1000}:d)});cookie(req,res,'as_manager_session',c.as_manager_session,sessionAge);cookie(req,res,'as_manager_pc',c.as_manager_pc,365*86400);req.managerAccount=publicUser(latest)});
  }else req.managerAccount=publicUser(a);
 }
 async function handle(req,res){
  const route=(req.url||'').split('?')[0];if(route==='/admin'&&(req.method!=='GET'||req.managerAccount||isOwnerAuthed(req)))return false;
  if(!['/admin','/manager','/admin/manager-setup','/api/manager/login','/api/manager/logout','/api/manager/setup','/api/manager/disable'].includes(route))return false;
  const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  try{
   if(route==='/manager'&&req.method==='GET'&&req.managerAccount){res.writeHead(302,{Location:'/admin','Cache-Control':'no-store'});res.end();return true;}
   const setup=route==='/admin/manager-setup'||route==='/api/manager/setup'||route==='/api/manager/disable';
   if(setup&&!isOwnerAuthed(req)){
    if(req.method==='GET'){res.writeHead(302,{Location:'/admin/two-factor?next=%2Fadmin%2Fmanager-setup','Cache-Control':'no-store'});res.end();}
    else json(401,{ok:false,message:'Owner admin session expired. Open Manager setup and complete Admin verification again.',loginUrl:'/admin/two-factor?next=%2Fadmin%2Fmanager-setup'});
    return true;
   }
   if(setup)establishAdminSession(req,res);
   if(req.method==='GET'&&(route==='/admin'||route==='/manager'||route==='/admin/manager-setup')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(__dirname,'manager-login.html')));return true}
   if(req.method!=='POST')fail('Method not allowed.',405);
   if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
   if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON required.',415);
   if(!desktop(req))fail('Use the approved PC browser for Manager access.',403);
   const body=await readBody(req,4000);
   await serial(async()=>{
    if(route==='/api/manager/setup'){
     const mobile=String(body.mobile||'').trim(),password=String(body.password||'');if(!/^[6-9]\d{9}$/.test(mobile)||password.length<4||password.length>128)fail('Enter a mobile number and password (4–128 characters).');
     const previous=await load(),reset=body.reset===true;
     let account=previous;
     if(previous&&!reset){
      const actual=await scrypt(password,previous.salt,64),wanted=Buffer.from(previous.passwordHash,'hex');
      if(mobile!==previous.mobile||actual.length!==wanted.length||!crypto.timingSafeEqual(actual,wanted))fail('Use the existing Manager mobile and password to add a PC, or select Reset account and both PCs.');
     }else{const salt=crypto.randomBytes(16).toString('hex');account={mobile,salt,passwordHash:(await scrypt(password,salt,64)).toString('hex'),devices:[]};}
     const approved=devices(account),existing=cookies(req).as_manager_pc,known=existing&&approved.some(d=>d.pcHash===hash(existing));
     if(!known&&approved.length>=2)fail('Two PCs are already approved. Use an approved browser or reset both PC approvals.',409);
     const pc=known?existing:crypto.randomBytes(32).toString('hex');
     await save({...account,devices:known?approved:[...approved,{pcHash:hash(pc),sessionHash:'',expires:0}],enabled:true,failures:0,lockedUntil:0,updatedAt:new Date().toISOString()});
     cookie(req,res,'as_manager_pc',pc,365*86400);if(!known)cookie(req,res,'as_manager_session','',0);json(200,{ok:true,approvedPCs:known?approved.length:approved.length+1});return;
    }
    const a=await load();
    if(route==='/api/manager/disable'){if(a)await save({...a,enabled:false,devices:devices(a).map(d=>({...d,sessionHash:'',expires:0}))});json(200,{ok:true});return}
    const c=cookies(req);
    if(route==='/api/manager/logout'){if(req.managerAccount&&a)await save({...a,devices:devices(a).map(d=>d.pcHash===hash(c.as_manager_pc)?{...d,sessionHash:'',expires:0}:d)});cookie(req,res,'as_manager_session','',0);json(200,{ok:true});return}
    if(!a?.enabled||!devices(a).some(d=>d.pcHash===hash(c.as_manager_pc)))fail('This PC is not approved. Open Manager setup using the owner admin account on this PC.',403);
    if(a.lockedUntil>Date.now())fail('Too many incorrect attempts. Try again after 15 minutes.',429);
    const actual=await scrypt(String(body.password||''),a.salt,64),wanted=Buffer.from(a.passwordHash,'hex');
    if(String(body.mobile||'')!==a.mobile||actual.length!==wanted.length||!crypto.timingSafeEqual(actual,wanted)){
     const failures=(a.lockedUntil&&a.lockedUntil<=Date.now()?0:a.failures||0)+1;await save({...a,failures,lockedUntil:failures>=5?Date.now()+15*60000:0});fail('Mobile number or password is incorrect.',401);
    }
    const token=crypto.randomBytes(32).toString('hex');await save({...a,devices:devices(a).map(d=>d.pcHash===hash(c.as_manager_pc)?{...d,sessionHash:hash(token),expires:Date.now()+sessionAge*1000}:d),failures:0,lockedUntil:0});cookie(req,res,'as_manager_session',token,sessionAge);json(200,{ok:true});
   });
  }catch(e){json(e.status||500,{ok:false,message:e.status?e.message:'Manager access is temporarily unavailable.'})}
  return true;
 }
 return {authorize,handle};
};
