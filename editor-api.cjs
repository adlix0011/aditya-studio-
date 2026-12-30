'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
const activityChanges=require('./editor-activity.cjs');
const {clock:attendanceClock,attendance,presentAward}=require('./editor-attendance.cjs');
module.exports=function createEditorApi({dataDir,getDb,mongoConfigured,readBody,isAdminAuthed=()=>false}){
  const file=path.join(dataDir,'editor-data.json');
  let queue=Promise.resolve(),actor='Studio admin';
  const serial=fn=>{const run=async()=>{actor='Studio admin';return fn()};const job=queue.then(run,run);queue=job.catch(()=>{});return job;};
  function fail(message,status=400){const e=Error(message);e.status=status;throw e;}
  function db(){const value=getDb();if(mongoConfigured()&&!value)fail('Editor database connecting. Please retry shortly.',503);return value;}
  function local(){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return {};throw e;}}
  async function get(kind,id){const mongo=db();return mongo?await mongo.collection('editor_'+kind).findOne({_id:id}):local()[kind]?.[id];}
  async function list(kind){const mongo=db();const rows=mongo?await mongo.collection('editor_'+kind).find({}).toArray():Object.values(local()[kind]||{});if(kind==='accounts')for(const user of rows){const info=attendance(user);if(JSON.stringify(user.attendanceEntries||{})!==JSON.stringify(info.attendanceEntries))await put('accounts',user.mobile,{...user,...info});Object.assign(user,info);}return rows;}
  async function rawPut(kind,id,value){const mongo=db();if(mongo){await mongo.collection('editor_'+kind).replaceOne({_id:id},{...value,_id:id},{upsert:true});return;}
    const data=local();data[kind]??={};data[kind][id]=value;const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data));fs.renameSync(tmp,file);
  }
  async function rawRemove(kind,id){const mongo=db();if(mongo){await mongo.collection('editor_'+kind).deleteOne({_id:id});return;}const data=local();if(data[kind])delete data[kind][id];const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data));fs.renameSync(tmp,file);}
  async function recordChanges(kind,before,after,id){
    for(const event of activityChanges(kind,before,after,id)){
      const key=crypto.randomUUID();await rawPut('activity',key,{id:key,at:new Date().toISOString(),actor:event.type==='attendance'&&event.message.includes(': absent')?'Attendance system':actor,...event});
    }
  }
  async function put(kind,id,value){const before=['accounts','work'].includes(kind)?await get(kind,id):null;await rawPut(kind,id,value);await recordChanges(kind,before,value,id);}
  async function remove(kind,id){const before=['accounts','work'].includes(kind)?await get(kind,id):null;await rawRemove(kind,id);await recordChanges(kind,before,null,id);}
  const clean=user=>{const {passwordHash,salt,version,_id,...safe}=user;return safe;};
  const text=(v,max)=>String(v||'').trim().slice(0,max);
  const mobile=v=>text(v,30).replace(/[\s()-]/g,'').replace(/^(?:\+91|91|0)(?=\d{10}$)/,'');
  const workPoints=new Map([['Wedding Video Editing',50],['Wedding Album Design',30],['Photo Frame Design',10],['Passport Photo',5],['Reel Video Editing',10],['Highlight Video Editing',10],['Photo Design',10]]);
  const tokenHash=v=>crypto.createHash('sha256').update(v).digest('hex');
  async function passwordHash(pass,salt){return (await scrypt(pass,salt,64)).toString('hex');}
  async function matches(pass,user){if(!user)return false;const actual=Buffer.from(await passwordHash(pass,user.salt),'hex'),expected=Buffer.from(user.passwordHash,'hex');return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);}
  function cookie(req,res,value,age){const secure=req.socket.encrypted||String(req.headers['x-forwarded-proto']).split(',')[0]==='https';res.setHeader('Set-Cookie','aditya_editor_session='+value+'; Path=/api/editor; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':''));}
  function sessionToken(req){return String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('aditya_editor_session='))?.split('=')[1]||'';}
  async function session(req){if(req.managerAccount)return req.managerAccount;const token=sessionToken(req);if(!token)fail('Please log in to your editor account.',401);const session=await get('sessions',tokenHash(token));if(!session||session.expires<Date.now())fail('Editor session expired. Please log in.',401);const user=await get('accounts',session.mobile);if(!user||user.version!==session.version)fail('Please log in again.',401);return user;}
  async function startSession(req,res,user){const old=sessionToken(req);if(old)await remove('sessions',tokenHash(old));const token=crypto.randomBytes(32).toString('hex');await put('sessions',tokenHash(token),{mobile:user.mobile,version:user.version,expires:Date.now()+30*86400000});cookie(req,res,token,30*86400);}
  const attempts=new Map();
  function limit(req){const key=req.socket.remoteAddress;const now=Date.now();let row=attempts.get(key);if(!row||row.until<now)row={n:0,until:now+600000};row.n++;attempts.set(key,row);if(attempts.size>5000)for(const [k,v]of attempts)if(v.until<now)attempts.delete(k);if(row.n>50)fail('Too many attempts. Try again in 10 minutes.',429);}
  function photo(value){if(!value)return '';if(typeof value!=='string'||value.length>2000000||!/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value))fail('Use a smaller JPG/PNG photo.');return value;}
  function requestIp(req){return String(req.headers['cf-connecting-ip']||req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim().replace(/^::ffff:/,'');}
  async function studioWifi(req){const saved=await get('settings','studioWifi');const allowed=saved?.ips||String(process.env.STUDIO_WIFI_IPS||'').split(',').map(x=>x.trim().replace(/^::ffff:/,'')).filter(Boolean);return allowed.length>0&&allowed.includes(requestIp(req));}
  function work(input,old,team){
    const title=text(input.title,300),start=text(input.start,40),due=text(input.due,40),state=text(input.state,30);
    if(!title||(start&&!Number.isFinite(Date.parse(start)))||(due&&!Number.isFinite(Date.parse(due)))||(start&&due&&Date.parse(start)>Date.parse(due))||!['Posted','Processing','Completed'].includes(state))fail('Check work title, dates and status.');
    const ids=Array.isArray(input.editorIds)?input.editorIds:[input.editorId].filter(Boolean);
    const selected=ids.map(id=>team.find(x=>(x.scope||'')===id)).filter(Boolean);
    if(state==='Completed'&&!selected.length)fail('Choose a registered editor.');
    const pc=['PC 1','PC 2'].includes(text(input.pc,10))?text(input.pc,10):'';
    return {id:old?.id||crypto.randomUUID(),rev:(old?.rev||0)+1,title,start,due,state,pc,kind:text(input.kind,100),client:text(input.client,200),notes:text(input.notes,10000),rawPath:text(input.rawPath,1000),editPath:text(input.editPath,1000),photo:photo(input.photo),editorIds:selected.map(x=>x.scope),editorNames:selected.map(x=>x.fullName),editorId:selected[0]?.scope||'',editor:selected[0]?.fullName||'',updatedAt:new Date().toISOString()};
  }
  return async(req,res)=>{
    const url=new URL(req.url,'http://localhost');const admin=url.pathname.startsWith('/admin/editor-accounts');if(!admin&&!url.pathname.startsWith('/api/editor/'))return false;
    const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
    try{
      if(admin){
        if(!isAdminAuthed(req)){send(401,{ok:false,message:'Please sign in to the admin dashboard.'});return true;}
        if(req.method==='GET'&&url.pathname==='/admin/editor-accounts'){
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(__dirname,'editor-admin.html')));return true;
        }
        if(url.pathname==='/admin/editor-accounts/studio-wifi'){
          if(!['GET','POST'].includes(req.method))fail('Method not allowed.',405);
          if(req.method==='POST'){
            if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
            if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
            const ip=requestIp(req);if(!require('node:net').isIP(ip))fail('Could not detect this network IP.');
            await serial(()=>put('settings','studioWifi',{ips:[ip],updatedAt:new Date().toISOString()}));
          }
          const saved=await get('settings','studioWifi');
          send(200,{ok:true,currentIp:requestIp(req),ips:saved?.ips||String(process.env.STUDIO_WIFI_IPS||'').split(',').map(x=>x.trim()).filter(Boolean)});return true;
        }
        if(req.method==='GET'&&url.pathname==='/admin/editor-accounts/data'){
          const result=await serial(async()=>{
            const rows=await list('accounts'),accounts=[],posts=[];
            for(const x of rows){
              const jobs=(await get('work',x.scope))?.items||[],presentDays=Array.isArray(x.presentDays)?x.presentDays:[],attendancePoints=x.attendancePoints,workPointsTotal=jobs.reduce((sum,j)=>sum+(j.state==='Completed'?(workPoints.get(j.kind)||0):0),0);
              accounts.push({scope:x.scope||'',mobile:x.mobile,fullName:x.fullName,address:x.address||'',village:x.village||'',skills:Array.isArray(x.skills)?x.skills:[],photo:x.photo||'',createdAt:x.createdAt,verified:x.verified===true,verifiedAt:x.verifiedAt||null,attendanceStart:x.attendanceStart||null,presentDays,absentDays:x.absentDays,attendanceEntries:x.attendanceEntries,deviceLinked:!!x.deviceId,registeredIp:x.registeredIp||'',lastLoginIp:x.lastLoginIp||'',lastLoginAt:x.lastLoginAt||null,attendancePoints,workPoints:workPointsTotal,points:attendancePoints+workPointsTotal});
              for(const job of jobs)posts.push({id:job.id,ownerScope:x.scope,ownerMobile:x.mobile,ownerName:x.fullName,title:job.title||'',client:job.client||'',kind:job.kind||'',state:job.state||'',editor:job.editor||'',editorId:job.editorId||'',start:job.start||'',due:job.due||'',notes:job.notes||'',rawPath:job.rawPath||'',editPath:job.editPath||'',photo:job.photo||'',rev:Number(job.rev)||1,updatedAt:job.updatedAt||''});
            }
            return {accounts,posts};
          });
          send(200,{ok:true,...result});return true;
        }
        if(req.method==='POST'&&url.pathname==='/admin/editor-accounts/profile-update'){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
          const body=await readBody(req,24000);
          await serial(async()=>{const phone=mobile(body.mobile),user=await get('accounts',phone);if(!user)fail('Editor account not found.',404);
            const fullName=text(body.fullName,100),village=text(body.village,100),address=text(body.address,500),skills=Array.isArray(body.skills)?body.skills.map(x=>text(x,100)).filter(Boolean).slice(0,20):[];
            if(!fullName||!village||!address||!skills.length)fail('Enter name, village, address and at least one skill.');
            await put('accounts',phone,{...user,fullName,village,address,skills});
          });send(200,{ok:true});return true;
        }
        if(req.method==='POST'&&url.pathname==='/admin/editor-accounts/verify'){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
          const body=await readBody(req,10000);
          await serial(async()=>{const phone=mobile(body.mobile),user=await get('accounts',phone);if(!user)fail('Editor account not found.',404);await put('accounts',phone,{...user,verified:true,verifiedAt:new Date().toISOString()});});
          send(200,{ok:true});return true;
        }
        if(req.method==='POST'&&url.pathname==='/admin/editor-accounts/reset-device'){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
          const body=await readBody(req,10000);
          await serial(async()=>{const phone=mobile(body.mobile),user=await get('accounts',phone);if(!user)fail('Editor account not found.',404);await put('accounts',phone,{...user,deviceId:'',lastLoginIp:'',lastLoginAt:null,version:(user.version||1)+1});});
          send(200,{ok:true});return true;
        }
        if(req.method==='POST'&&['/admin/editor-accounts/reject','/admin/editor-accounts/delete'].includes(url.pathname)){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          const body=await readBody(req,10000),phone=mobile(body.mobile);
          await serial(async()=>{const user=await get('accounts',phone);if(!user)fail('Editor account not found.',404);await remove('accounts',phone);await remove('work',user.scope);await remove('backups',user.scope);});
          send(200,{ok:true,action:url.pathname.endsWith('/reject')?'rejected':'deleted'});return true;
        }
        if(req.method==='POST'&&url.pathname==='/admin/editor-accounts/work-delete'){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
          const body=await readBody(req,10000),id=text(body.id,120);
          if(!id)fail('Work post id required.');
          await serial(async()=>{
            for(const account of await list('accounts')){
              const items=(await get('work',account.scope))?.items||[],index=items.findIndex(item=>item.id===id);
              if(index<0)continue;
              items.splice(index,1);await put('work',account.scope,{items});return;
            }
            fail('Work post not found.',404);
          });
          send(200,{ok:true,deleted:true});return true;
        }
        if(req.method==='POST'&&url.pathname==='/admin/editor-accounts/work-update'){
          if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
          if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
          const body=await readBody(req,20e6),id=text(body.id,120);
          if(!id)fail('Work post id required.');
          const updated=await serial(async()=>{
            const team=await list('accounts');
            for(const account of team){
              const record=await get('work',account.scope),items=record?.items||[],previous=items.find(item=>item.id===id);
              if(!previous)continue;
              // A post edit must not fail just because an unchanged legacy photo
              // is large or uses an older URL format. Validate only a newly
              // uploaded photo, then keep the stored photo as-is otherwise.
              const input={...previous,...body,id};
              delete input.photo;
              const item=work(input,previous,team);
              item.photo=Object.prototype.hasOwnProperty.call(body,'photo')&&body.photo?photo(body.photo):(previous.photo||'');
              items[items.indexOf(previous)]=item;await put('work',account.scope,{items});return item;
            }
            fail('Work post not found.',404);
          });
          send(200,{ok:true,item:updated});return true;
        }
        fail('Admin endpoint not found.',404);
      }
      if(req.method!=='GET'&&req.method!=='POST')fail('Method not allowed',405);
      if(req.method==='POST'){
        const origin=req.headers.origin;
        if(origin&&new URL(origin).host!==req.headers.host)fail('Request origin is not allowed.',403);
        if(!String(req.headers['content-type']).startsWith('application/json'))fail('JSON request required.',415);
      }
      const route=url.pathname.slice('/api/editor/'.length),body=req.method==='POST'?await readBody(req,20e6):{};
      const result=await serial(async()=>{
        if(['register','login'].includes(route)&&req.method==='POST'){
          limit(req);const phone=mobile(body.mobile),pass=String(body.password||'').trim();
          if(!/^[6-9]\d{9}$/.test(phone)||pass.length<8||pass.length>128)fail('Enter a valid mobile and password (8–128 characters).');
          const deviceId=text(body.deviceId,120);if(!deviceId)fail('This device could not be identified. Please refresh and try again.');
          let user=await get('accounts',phone);
          if(route==='register'){
            if(user)fail('This editor mobile is already registered. Please log in.',409);
            if((await list('accounts')).some(x=>x.deviceId===deviceId))fail('This device is already linked to another editor account.',409);
            const fullName=text(body.fullName,100),address=text(body.address,500),village=text(body.village,100),skills=Array.isArray(body.skills)?body.skills.map(x=>text(x,100)).filter(Boolean).slice(0,20):[];
            if(!fullName||!address||!village||!skills.length)fail('Name, village, address and skills are required.');
            const salt=crypto.randomBytes(16).toString('hex');user={mobile:phone,fullName,address,village,skills,photo:photo(body.photo),deviceId,registeredIp:requestIp(req),verified:false,scope:':'+crypto.randomUUID(),attendanceStart:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}),presentDays:[],salt,passwordHash:await passwordHash(pass,salt),version:1,createdAt:new Date().toISOString()};
            actor=fullName;await put('accounts',phone,user);return {ok:true,user:clean(user)};
          }
          if(user.verified!==true)fail('Your registration is waiting for Aditya Studio verification.',403);
          if(!await matches(pass,user))fail('Mobile number or password is incorrect.',401);
          if(user.deviceId&&user.deviceId!==deviceId)fail('This editor account is already linked to another device.',403);
          if((await list('accounts')).some(x=>x.mobile!==phone&&x.deviceId===deviceId))fail('This device is already linked to another editor account.',403);
          user={...user,deviceId:user.deviceId||deviceId,lastLoginIp:requestIp(req),lastLoginAt:new Date().toISOString()};
          await put('accounts',phone,user);
          await startSession(req,res,user);return {ok:true,user:clean(user)};
        }
        if(route==='logout'&&req.method==='POST'){const token=sessionToken(req);if(token)await remove('sessions',tokenHash(token));cookie(req,res,'',0);return {ok:true};}
        const user=await session(req);actor=user.fullName||'Editor';
        if(user.role==='manager'&&!['me','team','work','activity','admissions'].includes(route))fail('Use the Admin panel to manage editor accounts.',403);
        if(route==='activity'&&req.method==='GET'){const team=await list('accounts');const mine=url.searchParams.get('mine')==='1';const events=(await list('activity')).filter(e=>e.id&&e.at&&(!mine||e.pointChanges?.some(c=>c.scope===user.scope))).sort((a,b)=>b.at.localeCompare(a.at));return {ok:true,events:events.slice(0,200).map(event=>({...event,pointChanges:(event.pointChanges||[]).map(change=>({...change,name:team.find(member=>member.scope===change.scope)?.fullName||'Editor'}))}))};}
        if(route==='admissions'&&req.method==='GET'){
          const mongo=db();let rows;
          if(mongo)rows=await mongo.collection('pre_admissions').find({}).toArray();
          else{try{rows=Object.values(JSON.parse(fs.readFileSync(path.join(dataDir,'pre-admissions.json'),'utf8')))}catch(error){if(error.code==='ENOENT')rows=[];else throw error}}
          return {ok:true,applications:rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(({id,createdAt,status,details})=>({id,createdAt,status,details}))};
        }
        if(route==='me'&&req.method==='GET')return {ok:true,user:clean(user)};
        if(route==='team'&&req.method==='GET')return {ok:true,team:(await list('accounts')).map(({fullName,scope,presentDays,attendanceStart,photo,createdAt,attendancePoints,absentDays,attendanceEntries})=>({fullName,scope,presentDays,attendanceStart,attendancePoints,absentDays,attendanceEntries,photo:photo||'',createdAt:createdAt||''}))};
        if(route==='password'&&req.method==='POST'){
          const next=String(body.newPassword||'');if(next.length<8||next.length>128)fail('Use 8–128 characters.');if(!await matches(String(body.oldPassword||''),user))fail('wrong');if(next===body.oldPassword)fail('same');
          const salt=crypto.randomBytes(16).toString('hex');const updated={...user,salt,passwordHash:await passwordHash(next,salt),version:user.version+1};await put('accounts',user.mobile,updated);await startSession(req,res,updated);return {ok:true};
        }
        if(route==='skills'&&req.method==='POST'){
          const month=attendanceClock().day.slice(0,7);
          if(user.skillsUpdatedMonth===month)fail('Skills can be changed once per calendar month. Please try next month.',409);
          if(!Array.isArray(body.skills)||body.skills.length>20)fail('Choose between 1 and 20 skills.');
          const selected=[...new Set(body.skills.map(value=>text(value,100)).filter(Boolean))];
          if(!selected.length)fail('Choose at least one skill.');
          if(JSON.stringify([...selected].sort())===JSON.stringify([...(user.skills||[])].sort()))return {ok:true,user:clean(user)};
          const updated={...user,skills:selected,skillsUpdatedMonth:month,skillsUpdatedAt:new Date().toISOString()};
          await put('accounts',user.mobile,updated);return {ok:true,user:clean(updated)};
        }
        if(route==='profile-photo'&&req.method==='POST'){
          const updated={...user,photo:photo(body.photo)};
          await put('accounts',user.mobile,updated);
          return {ok:true,user:clean(updated)};
        }
        if(route==='work'&&req.method==='GET'){
          const scope=url.searchParams.get('scope')||user.scope;const jobs=(await get('work',scope))?.items||[];
          // Every verified editor can view the shared work board. Keep full job details
          // available so the same post renders for every logged-in editor.
          return {ok:true,items:jobs.map(item=>({...item,ownerScope:scope}))};
        }
        if(route==='work'&&req.method==='POST'){
          // Locate an existing post in its owner's scope before applying the
          // revision check. The permission check below keeps shared posts
          // visible while allowing changes only from the tagged editor.
          let targetScope=user.scope;
          if(user.role==='manager'&&!body.id){const owner=(await list('accounts')).find(x=>x.scope===body.editorId);if(!owner)fail('Select an editor for this new work.');targetScope=owner.scope;}
          let items=(await get('work',targetScope))?.items||[];
          let previous=body.id?items.find(x=>x.id===body.id):null;
          if(body.id&&!previous){
            for(const member of await list('accounts')){
              if(!member.scope||member.scope===targetScope)continue;
              const memberItems=(await get('work',member.scope))?.items||[];
              const match=memberItems.find(x=>x.id===body.id);
              if(match){targetScope=member.scope;items=memberItems;previous=match;break;}
            }
          }
          const taggedScopes=Array.isArray(previous?.editorIds)&&previous.editorIds.length?previous.editorIds:[previous?.editorId||targetScope];
          if(body.id&&user.role!=='manager'&&!taggedScopes.includes(user.scope))fail('Only an editor tagged on this work can change it.',403);
          if(body.id&&(!previous||previous.rev!==body.rev))fail('This work changed. Refresh and reopen it.',409);
          const item=work(body,previous,await list('accounts'));if(previous)items[items.indexOf(previous)]=item;else items.unshift(item);
          await put('work',targetScope,{items});return {ok:true,item};
        }
        if(route==='restore'&&req.method==='POST'){
          if(!Array.isArray(body.items)||body.items.length>2000)fail('Invalid backup.');const team=await list('accounts');
          const items=body.items.map(row=>work(row,null,team));const previous=(await get('work',user.scope))?.items||[];
          if(body.onlyIfEmpty&&previous.length)fail('Server work already exists; use Backup/Restore to merge deliberately.',409);
          await put('backups',user.scope,{items:previous,savedAt:new Date().toISOString()});await put('work',user.scope,{items});return {ok:true};
        }
        if(route==='attendance'){
          if(!await studioWifi(req))fail('Attendance is available only on the studio Wi-Fi.',403);
          const now=Date.now(),{day:today,hour}=attendanceClock(now);
          const days=Array.isArray(user.presentDays)?user.presentDays.slice():[];
          let updated={...user,...attendance(user,now)};
          if(req.method==='POST'&&!days.includes(today)){
            if(hour>=18){await put('accounts',user.mobile,updated);fail('Attendance closes at 6:00 PM IST. Today is marked absent (-15 points).');}
            const points=presentAward(await list('accounts'),now);
            days.push(today);
            updated={...updated,presentDays:days,attendanceEntries:{...updated.attendanceEntries,[today]:{status:'present',points,firstPresent:points===15,markedAt:new Date(now).toISOString()}}};
          }
          updated={...updated,...attendance(updated,now)};
          await put('accounts',user.mobile,updated);
          return {ok:true,present:days.includes(today),days,closed:hour>=18,...attendance(updated,now)};
        }
        fail('Editor endpoint not found.',404);
      });
      send(200,result);
    }catch(error){if(!error.status)console.error('[editor]',error.message);send(error.status||500,{ok:false,message:error.status?error.message:'Editor data could not be saved. Please retry; your form is unchanged.'});}
    return true;
  };
};
