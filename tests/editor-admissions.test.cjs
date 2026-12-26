const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const create=require('../editor-api.cjs');
test('Verified editors can read complete admissions; visitors cannot',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'admissions-list-')),hash=crypto.createHash('sha256').update('session').digest('hex');
 fs.writeFileSync(path.join(dir,'editor-data.json'),JSON.stringify({accounts:{a:{mobile:'a',scope:':a',fullName:'Editor',verified:true,version:1}},sessions:{[hash]:{mobile:'a',version:1,expires:Date.now()+60000}}}));
 const api=create({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,readBody:async()=>({})});
 async function call(auth){let status,result;await api({url:'/api/editor/admissions',method:'GET',headers:{cookie:auth?'aditya_editor_session=session':''},socket:{}},{writeHead:s=>status=s,end:s=>result=JSON.parse(s)});return {status,result}}
 try{
  assert.equal((await call(false)).status,401);
  assert.deepEqual((await call(true)).result.applications,[]);
  const details={Mobile:'9876543210',Course:'Editing',Computer:'Yes'};
  fs.writeFileSync(path.join(dir,'pre-admissions.json'),JSON.stringify({one:{id:'one',createdAt:'2026-12-25',status:'pending',details,fingerprint:'private'},two:{id:'two',createdAt:'2026-12-26',status:'pending',details}}));
  const response=await call(true);assert.equal(response.status,200);assert.deepEqual(response.result.applications.map(x=>x.id),['two','one']);assert.deepEqual(response.result.applications[1].details,details);assert.equal('fingerprint' in response.result.applications[1],false);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
