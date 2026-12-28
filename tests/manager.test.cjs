const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const createManager=require('../manager-auth.cjs'),createEditor=require('../editor-api.cjs');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
for(const mode of ['file','mongo'])test('Manager approval, PC binding, lockout, replacement and logout: '+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manager-')),collections=new Map();
 const db={collection:name=>{if(!collections.has(name))collections.set(name,new Map());const rows=collections.get(name);return {findOne:async q=>rows.get(q._id),replaceOne:async(q,value)=>rows.set(q._id,value)}}};
 const options={dataDir:dir,getDb:()=>mode==='mongo'?db:null,mongoConfigured:()=>mode==='mongo',readBody:async r=>r.body,isOwnerAuthed:r=>r.headers.owner==='yes',requireAdminAuth:(req,res)=>{res.writeHead(401);res.end('{}')}};
 let auth=createManager(options);
 async function call(route,body={},cookies={},extra={}){let status,data,headers={};const req={url:route,method:'POST',body,headers:{host:'localhost',origin:'http://localhost','content-type':'application/json','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',cookie:Object.entries(cookies).map(([k,v])=>k+'='+v).join('; '),...extra},socket:{remoteAddress:'203.0.113.20'}};const res={setHeader:(k,v)=>headers[k]=v,getHeader:k=>headers[k],writeHead:s=>status=s,end:s=>data=JSON.parse(s)};await auth.authorize(req);await auth.handle(req,res);const next={...cookies};for(const c of headers['Set-Cookie']||[]){const [key,value]=c.split(';')[0].split('=');next[key]=value}return {status,data,cookies:next,req}}
 const credentials={mobile:'7024230041',password:'0042',reset:true};
 try{
 assert.equal((await call('/api/manager/setup',credentials)).status,401);
 assert.equal((await call('/api/manager/setup',credentials,{}, {owner:'yes',origin:'http://evil.example'})).status,403);
 assert.equal((await call('/api/manager/setup',credentials,{}, {owner:'yes','user-agent':'Android Mobile'})).status,403);
 let approved=await call('/api/manager/setup',credentials,{}, {owner:'yes'});assert.equal(approved.status,200);
 assert.equal((await call('/api/manager/login',credentials)).status,403);
 for(let i=0;i<5;i++)assert.equal((await call('/api/manager/login',{...credentials,password:'bad'},approved.cookies)).status,401);
 assert.equal((await call('/api/manager/login',credentials,approved.cookies)).status,429);
 approved=await call('/api/manager/setup',credentials,{}, {owner:'yes'});
 const login=await call('/api/manager/login',credentials,approved.cookies);assert.equal(login.status,200);
 auth=createManager(options);const req={headers:login.req.headers};req.headers={...req.headers,cookie:Object.entries(login.cookies).map(([k,v])=>k+'='+v).join('; ')};await auth.authorize(req);assert.equal(req.managerAccount.role,'manager');
 const mobile={headers:{...req.headers,'user-agent':'Android Mobile'}};await auth.authorize(mobile);assert.equal(mobile.managerAccount,null);
 const stolenSession={headers:{...req.headers,cookie:'as_manager_session='+login.cookies.as_manager_session}};await auth.authorize(stolenSession);assert.equal(stolenSession.managerAccount,null);
 await call('/api/manager/logout',{},login.cookies);await auth.authorize(req);assert.equal(req.managerAccount,null);
 const login2=await call('/api/manager/login',credentials,approved.cookies);assert.equal(login2.status,200);
 await call('/api/manager/setup',credentials,{}, {owner:'yes'});assert.equal((await call('/api/manager/login',credentials,approved.cookies)).status,403);
 assert.equal((await call('/api/manager/disable',{},login2.cookies)).status,401);
 await call('/api/manager/disable',{}, {},{owner:'yes'});
 if(mode==='file')assert.equal(fs.readFileSync(path.join(dir,'manager-private.json'),'utf8').includes('0042'),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Manager can edit other editors work, profiles and Studio IP; normal editors cannot',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manager-permissions-'));
 fs.writeFileSync(path.join(dir,'editor-data.json'),JSON.stringify({accounts:{a:{mobile:'a',fullName:'A',scope:':a',version:1,verified:true},b:{mobile:'b',fullName:'B',scope:':b',version:1,verified:true}},sessions:{[digest('editor-token')]:{mobile:'a',version:1,expires:Date.now()+60000}},work:{':b':{items:[{id:'work',rev:1,title:'Old',editorId:':b',state:'Posted',start:'',due:''}]}}}));
 const api=createEditor({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,readBody:async r=>r.body,isAdminAuthed:r=>!!r.managerAccount});
 async function call(url,body,manager=true){let status,data;await api({url,method:body?'POST':'GET',body,headers:{'content-type':'application/json',cookie:'aditya_editor_session=editor-token'},socket:{remoteAddress:'203.0.113.20'},managerAccount:manager?{role:'manager',scope:':studio-manager',fullName:'Studio Manager'}:null},{writeHead:s=>status=s,end:s=>data=JSON.parse(s)});return {status,data}}
 try{
 const work={id:'work',rev:1,title:'Changed',editorId:':b',state:'Posted',start:'',due:''};
 assert.equal((await call('/api/editor/work',work,false)).status,403);
 assert.equal((await call('/api/editor/work',work)).status,200);
 assert.equal((await call('/api/editor/attendance',{})).status,403);
 assert.equal((await call('/admin/editor-accounts/studio-wifi',{},false)).status,401);
 assert.equal((await call('/admin/editor-accounts/studio-wifi',{})).status,200);
 const profile={mobile:'b',fullName:'Updated B',village:'Town',address:'Studio',skills:['Editing'],role:'manager'};
 assert.equal((await call('/admin/editor-accounts/profile-update',profile,false)).status,401);
 assert.equal((await call('/admin/editor-accounts/profile-update',profile)).status,200);
 const data=JSON.parse(fs.readFileSync(path.join(dir,'editor-data.json')));assert.equal(data.accounts.b.fullName,'Updated B');assert.equal(data.accounts.b.role,undefined);
 assert.equal((await call('/api/editor/work',{title:'New',editorId:':b',state:'Posted',start:'',due:''})).status,200);
 assert.equal((await call('/api/editor/team')).data.team.some(x=>x.scope===':studio-manager'),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Manager setup redirects through owner verification and persists owner session',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manager-setup-auth-'));let established=0;
 const auth=createManager({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,readBody:async r=>r.body,isOwnerAuthed:r=>r.headers.authorization==='owner',requireAdminAuth:()=>{throw Error('Must not challenge setup API')},establishAdminSession:(req,res)=>{established++;res.setHeader('Set-Cookie',['owner-session=valid; Path=/; HttpOnly'])}});
 async function call(method,authorized=false){let status,headers={},body;await auth.handle({url:method==='GET'?'/admin/manager-setup':'/api/manager/setup',method,headers:{authorization:authorized?'owner':'','user-agent':'Windows NT 10.0','content-type':'application/json'},socket:{},body:{mobile:'7024230041',password:'0042'}},{setHeader:(k,v)=>headers[k]=v,getHeader:k=>headers[k],writeHead:(s,h)=>{status=s;Object.assign(headers,h)},end:v=>body=v});return {status,headers,body}}
 try{
 const anonymous=await call('GET');assert.equal(anonymous.status,302);assert.equal(anonymous.headers.Location,'/admin/two-factor?next=%2Fadmin%2Fmanager-setup');assert.equal(anonymous.headers['WWW-Authenticate'],undefined);
 const api=await call('POST');assert.equal(api.status,401);assert.equal(JSON.parse(api.body).ok,false);assert.equal(api.headers['WWW-Authenticate'],undefined);
 assert.equal((await call('GET',true)).status,200);assert.equal(established,1);
 const saved=await call('POST',true);assert.equal(saved.status,200);assert.equal(established,2);assert.ok(saved.headers['Set-Cookie'].some(x=>x.startsWith('owner-session=')));assert.ok(saved.headers['Set-Cookie'].some(x=>x.startsWith('as_manager_pc=')));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Admin login page, automatic dashboard and renewable remembered PC session',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manager-remember-')),file=path.join(dir,'manager-private.json');
 const record={mobile:'7024230041',enabled:true,pcHash:digest('pc-secret'),sessionHash:digest('session-secret'),expires:Date.now()+3600000};
 fs.writeFileSync(file,JSON.stringify(record));
 const auth=createManager({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,isOwnerAuthed:r=>r.headers.owner==='yes'});
 const request=(url,cookie='')=>({url,method:'GET',socket:{},headers:{'user-agent':'Windows NT 10.0',cookie}});
 const response=()=>{const output={headers:{}};output.res={getHeader:k=>output.headers[k],setHeader:(k,v)=>output.headers[k]=v,writeHead:(s,h)=>{output.status=s;Object.assign(output.headers,h)},end:s=>output.body=s};return output};
 try{
 let out=response();assert.equal(await auth.handle(request('/admin'),out.res),true);assert.equal(out.status,200);assert.match(String(out.body),/Admin login/);assert.equal(out.headers['WWW-Authenticate'],undefined);
 const req=request('/admin','as_manager_pc=pc-secret; as_manager_session=session-secret');out=response();await auth.authorize(req,out.res);assert.equal(req.managerAccount.role,'manager');assert.equal(await auth.handle(req,out.res),false);
 assert.ok(JSON.parse(fs.readFileSync(file)).devices[0].expires>Date.now()+29*86400000);assert.ok(out.headers['Set-Cookie'].some(x=>x.includes('Max-Age=2592000')));
 out=response();req.url='/manager';assert.equal(await auth.handle(req,out.res),true);assert.equal(out.headers.Location,'/admin');
 fs.writeFileSync(file,JSON.stringify({...record,expires:Date.now()-1000}));out=response();await auth.authorize(req,out.res);assert.equal(req.managerAccount,null);assert.equal(out.headers['Set-Cookie'],undefined);
 fs.writeFileSync(file,JSON.stringify({...record,enabled:false}));await auth.authorize(req,out.res);assert.equal(req.managerAccount,null);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});


for(const mode of ['file','mongo'])test('Two PCs retain independent sessions and legacy PC survives migration: '+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manager-two-')),salt='test-salt';
 let record={mobile:'7024230041',salt,passwordHash:crypto.scryptSync('0042',salt,64).toString('hex'),enabled:true,pcHash:digest('old-pc'),sessionHash:digest('old-session'),expires:Date.now()+86400000};
 const file=path.join(dir,'manager-private.json');fs.writeFileSync(file,JSON.stringify(record));
 const db={collection:()=>({findOne:async()=>record,replaceOne:async(q,v)=>{record=v}})};
 const options={dataDir:dir,getDb:()=>mode==='mongo'?db:null,mongoConfigured:()=>mode==='mongo',readBody:async r=>r.body,isOwnerAuthed:r=>r.headers.owner==='yes'};let auth=createManager(options);
 const make=(cookie='')=>({headers:{host:'localhost','content-type':'application/json','user-agent':'Windows NT 10.0',cookie},socket:{}});
 async function call(route,body,cookie='',owner=false){let status,data,headers={};const req={...make(cookie),url:route,method:'POST',body};if(owner)req.headers.owner='yes';await auth.authorize(req);await auth.handle(req,{getHeader:k=>headers[k],setHeader:(k,v)=>headers[k]=v,writeHead:s=>status=s,end:s=>data=JSON.parse(s)});const values=Object.fromEntries(cookie.split('; ').filter(Boolean).map(v=>v.split('=')));for(const c of headers['Set-Cookie']||[]){const [key,value]=c.split(';')[0].split('=');values[key]=value}return {status,data,cookie:Object.entries(values).map(([k,v])=>k+'='+v).join('; ')}}
 const creds={mobile:'7024230041',password:'0042'},first='as_manager_pc=old-pc; as_manager_session=old-session';
 try{
 const second=await call('/api/manager/setup',creds,'',true);assert.equal(second.status,200);assert.equal(second.data.approvedPCs,2);
 const secondLogin=await call('/api/manager/login',creds,second.cookie);assert.equal(secondLogin.status,200);
 auth=createManager(options);
 for(const cookie of [first,secondLogin.cookie]){const req=make(cookie);await auth.authorize(req);assert.equal(req.managerAccount.role,'manager')}
 assert.equal((await call('/api/manager/setup',creds,'',true)).status,409);
 assert.equal((await call('/api/manager/setup',creds,first,true)).status,200);
 await call('/api/manager/logout',{},secondLogin.cookie);const req=make(first);await auth.authorize(req);assert.equal(req.managerAccount.role,'manager');
 const secondReq=make(secondLogin.cookie);await auth.authorize(secondReq);assert.equal(secondReq.managerAccount,null);
 await call('/api/manager/setup',{...creds,reset:true},'',true);await auth.authorize(req);assert.equal(req.managerAccount,null);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
