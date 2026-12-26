'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=({dataDir,getDb,mongoConfigured,readBody,isAdminAuthed})=>{
 let queue=Promise.resolve();
 const fields=['पूरा नाम','पिता/अभिभावक','Mobile','WhatsApp','जन्म तारीख','Gender','Email','पढ़ाई','पता','Course','Batch','अनुभव','Experience','Computer','संदेश'];
 return async(req,res)=>{
  const route=(req.url||'').split('?')[0];
  if(!['/pre-admission','/api/pre-admission','/admin/pre-admissions','/admin/pre-admissions/data'].includes(route))return false;
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  try{
   if(route.startsWith('/admin/')&&!isAdminAuthed(req)){json(401,{message:'Please sign in to the admin dashboard first.'});return true;}
   if(req.method==='GET'&&['/pre-admission','/admin/pre-admissions'].includes(route)){
    const file=route==='/pre-admission'?'pre-admission.html':'pre-admission-admin.html';res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(fs.readFileSync(path.join(__dirname,file)));return true;
   }
   const db=getDb();if(mongoConfigured()&&!db){json(503,{message:'Storage is connecting. Please retry; your form has not been submitted.'});return true;}
   const file=path.join(dataDir,'pre-admissions.json');
   const load=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return {};throw e}};
   if(req.method==='GET'&&route==='/admin/pre-admissions/data'){
    const rows=db?await db.collection('pre_admissions').find({}).toArray():Object.values(load());json(200,{applications:rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});return true;
   }
   if(req.method!=='POST'||route!=='/api/pre-admission'){json(405,{message:'Method not allowed'});return true;}
   if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host){json(403,{message:'Invalid request origin'});return true;}
   if(!String(req.headers['content-type']).startsWith('application/json')){json(415,{message:'JSON required'});return true;}
   const body=await readBody(req,24000),details={};
   for(const key of fields){const value=body.details?.[key];if(value!==undefined){if(typeof value!=='string'||value.length>2000){json(400,{message:'Please shorten the form fields.'});return true;}details[key]=value.trim();}}
   if(body.consent!==true||['पूरा नाम','पिता/अभिभावक','Mobile','जन्म तारीख','पढ़ाई','पता','Course','Batch'].some(k=>!details[k])||! /^(?:\+91\s*)?[6-9]\d{9}$/.test(details.Mobile)){json(400,{message:'Please complete the required fields and enter a valid mobile number.'});return true;}
   const dob=Date.parse(details['जन्म तारीख']);if(!Number.isFinite(dob)||dob>Date.now()){json(400,{message:'Please enter a valid birth date.'});return true;}
   if(details.WhatsApp&&!/^(?:\+91\s*)?[6-9]\d{9}$/.test(details.WhatsApp)){json(400,{message:'Please enter a valid WhatsApp number.'});return true;}
   const id=String(body.requestId||'');if(!/^[a-f0-9-]{36}$/i.test(id)){json(400,{message:'Please refresh and try again.'});return true;}
   const fingerprint=crypto.createHash('sha256').update(JSON.stringify(details)).digest('hex');
   const save=async()=>{
    const records=db?null:load(),existing=db?await db.collection('pre_admissions').findOne({_id:id}):records[id];
    if(existing){if(existing.fingerprint!==fingerprint)throw Error('Duplicate request');return existing;}
    const entry={id,details,consent:true,status:'pending',createdAt:new Date().toISOString(),fingerprint};
    if(db)await db.collection('pre_admissions').insertOne({_id:id,...entry});else{records[id]=entry;fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(records));fs.renameSync(file+'.tmp',file);}
    return entry;
   };
   const pending=queue.then(save,save);queue=pending.catch(()=>{});const entry=await pending;json(200,{ok:true,id:entry.id});
  }catch(error){console.error('[admission]',error.message);json(500,{message:'Could not save. Please retry; your form is unchanged.'})}
  return true;
 };
};
