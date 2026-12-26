const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const create=require('../editor-api.cjs');
for(const mode of ['file','mongo'])test('Admin lists and verifies the registration storage: '+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'editor-admin-')),records=new Map();
 const collections=new Map();const mongo={collection:name=>{if(!collections.has(name))collections.set(name,new Map());const records=collections.get(name);return {find:()=>({toArray:async()=>[...records.values()]}),findOne:async q=>records.get(q._id),replaceOne:async(q,v)=>records.set(q._id,v)}}};
 const api=create({dataDir:dir,getDb:()=>mode==='mongo'?mongo:null,mongoConfigured:()=>mode==='mongo',isAdminAuthed:req=>req.headers.admin==='yes',readBody:async req=>req.body});
 async function call(url,body,admin=true){let status,result;const req={url,method:body?'POST':'GET',body,headers:{host:'localhost','content-type':'application/json',admin:admin?'yes':''},socket:{remoteAddress:'127.0.0.1'}};const res={writeHead:s=>status=s,setHeader:()=>{},end:data=>result=JSON.parse(data)};await api(req,res);return {status,result}}
 try{const mobile='9876543210';assert.equal((await call('/api/editor/register',{mobile,password:'test-password',deviceId:'test',fullName:'Test Editor',village:'Studio town',address:'Test address',skills:['Editing']})).status,200);
 assert.equal((await call('/admin/editor-accounts/data',null,false)).status,401);
 const before=await call('/admin/editor-accounts/data');assert.equal(before.result.accounts.length,1);assert.equal(before.result.accounts[0].address,'Test address');assert.equal(before.result.accounts[0].verified,false);assert.equal(before.result.accounts[0].passwordHash,undefined);
 assert.equal((await call('/admin/editor-accounts/verify',{mobile},false)).status,401);
 assert.equal((await call('/admin/editor-accounts/verify',{mobile})).status,200);
 assert.equal((await call('/admin/editor-accounts/data')).result.accounts[0].verified,true);
 assert.equal((await call('/api/editor/login',{mobile,password:'test-password',deviceId:'test'})).status,200);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Disconnected configured database returns an error instead of an empty list',async()=>{const api=create({dataDir:'unused',getDb:()=>null,mongoConfigured:()=>true,isAdminAuthed:()=>true});let status,body;await api({url:'/admin/editor-accounts/data',method:'GET',headers:{},socket:{}},{writeHead:s=>status=s,end:s=>body=JSON.parse(s)});assert.equal(status,503);assert.equal(body.ok,false)});
test('Admin can update post details without re-uploading a legacy photo',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'editor-admin-work-'));
 const api=create({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,isAdminAuthed:()=>true,readBody:async req=>req.body});
 async function call(url,body){let status,result;const req={url,method:body?'POST':'GET',body,headers:{host:'localhost',...(body?{'content-type':'application/json'}:{})},socket:{remoteAddress:'127.0.0.1'}};const res={writeHead:s=>status=s,setHeader:()=>{},end:value=>result=JSON.parse(value)};await api(req,res);return {status,result}}
 try{
  const mobile='9876543210';
  assert.equal((await call('/api/editor/register',{mobile,password:'test-password',deviceId:'admin-work-device',fullName:'Test Editor',village:'Studio town',address:'Test address',skills:['Editing']})).status,200);
  assert.equal((await call('/admin/editor-accounts/verify',{mobile})).status,200);
  const account=JSON.parse(fs.readFileSync(path.join(dir,'editor-data.json'))).accounts[mobile];
  const data=JSON.parse(fs.readFileSync(path.join(dir,'editor-data.json')));data.work={[account.scope]:{items:[{id:'legacy-post',rev:1,title:'Old title',start:'2026-12-24T10:00',due:'2026-12-31T10:00',state:'Posted',kind:'Photo Design',client:'Old client',photo:'https://legacy.example/post.jpg'}]}};fs.writeFileSync(path.join(dir,'editor-data.json'),JSON.stringify(data));
  const updated=await call('/admin/editor-accounts/work-update',{id:'legacy-post',title:'New title',client:'New client',kind:'Photo Design',start:'2026-12-24T10:00',due:'2026-12-31T10:00',state:'Posted',editorId:''});
  assert.equal(updated.status,200);assert.equal(updated.result.item.title,'New title');assert.equal(updated.result.item.photo,'https://legacy.example/post.jpg');
  for(const [start,due] of [['',''],['2026-12-24T10:00',''],['','2026-12-31T10:00']]){const optional=await call('/admin/editor-accounts/work-update',{id:'legacy-post',title:'No deadline',start,due,state:'Posted',editorId:''});assert.equal(optional.status,200);assert.equal(optional.result.item.start,start);assert.equal(optional.result.item.due,due);}
  for(const [start,due] of [['invalid',''],['','invalid'],['2026-12-31T10:00','2026-12-24T10:00']])assert.equal((await call('/admin/editor-accounts/work-update',{id:'legacy-post',title:'Bad dates',start,due,state:'Posted',editorId:''})).status,400);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
