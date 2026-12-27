const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const create=require('../editor-api.cjs');
test('Only admin can replace studio network and saved network persists',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-wifi-'));
 const options={dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,isAdminAuthed:r=>r.headers.admin==='yes'};
 let api=create(options);
 async function call(method,ip,admin=true,origin='http://localhost'){let status,data;await api({url:'/admin/editor-accounts/studio-wifi',method,headers:{admin:admin?'yes':'',origin,host:'localhost','content-type':'application/json'},socket:{remoteAddress:ip}},{writeHead:s=>status=s,end:s=>data=JSON.parse(s)});return {status,data}}
 try{
 assert.equal((await call('POST','203.0.113.1',false)).status,401);
 assert.equal((await call('POST','203.0.113.1',true,'http://other.example')).status,403);
 assert.equal((await call('POST','::ffff:203.0.113.1')).status,200);
 api=create(options);assert.deepEqual((await call('GET','203.0.113.1')).data.ips,['203.0.113.1']);
 assert.deepEqual((await call('POST','203.0.113.2')).data.ips,['203.0.113.2']);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
