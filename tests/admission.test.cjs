const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const create=require('../admission-api.cjs');
for(const mode of ['file','mongo'])test('Admission saves, retries safely and keeps records admin-only: '+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'admissions-')),records=new Map();
 const db={collection:()=>({findOne:async q=>records.get(q._id),insertOne:async value=>records.set(value._id,value),find:()=>({toArray:async()=>[...records.values()]})})};
 const options={dataDir:dir,getDb:()=>mode==='mongo'?db:null,mongoConfigured:()=>mode==='mongo',readBody:async r=>r.body,isAdminAuthed:r=>r.headers.admin==='yes'};
 let api=create(options);async function call(url,body,admin=false){let status,data;await api({url,method:body?'POST':'GET',body,headers:{host:'localhost','content-type':'application/json',admin:admin?'yes':''}},{writeHead:s=>status=s,end:s=>data=JSON.parse(s)});return {status,data}}
 const body={requestId:'01234567-1234-1234-1234-012345678901',consent:true,details:{'पूरा नाम':'Student','पिता/अभिभावक':'Parent',Mobile:'+91 9876543210','जन्म तारीख':'2000-01-01','पढ़ाई':'12वीं','पता':'Town',Course:'Video Editing',Batch:'सुबह'}};
 try{
 assert.equal((await call('/api/pre-admission',{...body,consent:false})).status,400);
 assert.equal((await call('/api/pre-admission',body)).status,200);
 assert.equal((await call('/api/pre-admission',body)).status,200);
 assert.equal((await call('/admin/pre-admissions/data')).status,401);
 api=create(options);const out=await call('/admin/pre-admissions/data',null,true);assert.equal(out.data.applications.length,1);assert.equal(out.data.applications[0].details.Course,'Video Editing');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
