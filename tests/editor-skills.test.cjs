const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const create=require('../editor-api.cjs');
test('Skills update is authenticated and restricted to one save per IST month',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skills-')),file=path.join(dir,'editor-data.json'),hash=crypto.createHash('sha256').update('session').digest('hex');
 fs.writeFileSync(file,JSON.stringify({accounts:{a:{mobile:'a',scope:':a',fullName:'Editor',verified:true,version:1,skills:['Editing']}},sessions:{[hash]:{mobile:'a',version:1,expires:Date.now()+60000}}}));
 const api=create({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,readBody:async r=>r.body});
 async function call(skills,auth=true){let status,result;await api({url:'/api/editor/skills',method:'POST',headers:{'content-type':'application/json',cookie:auth?'aditya_editor_session=session':''},socket:{},body:{skills}},{writeHead:s=>status=s,end:s=>result=JSON.parse(s)});return {status,result}}
 try{
  assert.equal((await call(['Photo'],false)).status,401);
  assert.equal((await call([])).status,400);
  assert.equal((await call(['Photo','Video'])).status,200);
  assert.equal((await call(['Other'])).status,409);
  const saved=JSON.parse(fs.readFileSync(file));saved.accounts.a.skillsUpdatedMonth='2000-01';fs.writeFileSync(file,JSON.stringify(saved));
  assert.equal((await call(['Other'])).status,200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).accounts.a.skills,['Other']);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
