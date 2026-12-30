'use strict';
const awards={'Wedding Video Editing':50,'Wedding Album Design':30,'Album Design':30,'Photo Frame Design':10,'Photo Frame':10,'Passport Photo':5,'Reel Video Editing':10,'Highlight Video Editing':10,'Photo Design':10,'Photo Editing':10};
module.exports=function changes(kind,before,after,owner){
 const events=[];
 if(kind==='work'){
  const old=new Map((before?.items||[]).map(x=>[x.id,x])),next=new Map((after?.items||[]).map(x=>[x.id,x]));
  for(const id of new Set([...old.keys(),...next.keys()])){
   const a=old.get(id),b=next.get(id);if(JSON.stringify(a)===JSON.stringify(b))continue;
   const fields=['title','client','kind','state','editorId','start','due','notes','rawPath','editPath','photo'].filter(key=>a?.[key]!==b?.[key]);
   const delta={};for(const [item,sign] of [[a,-1],[b,1]])if(item?.state==='Completed'){const scopes=Array.isArray(item.editorIds)&&item.editorIds.length?item.editorIds:[item.editorId||owner];const award=awards[item.kind]||0;const base=Math.floor(award/scopes.length),extra=award%scopes.length;scopes.forEach((scope,i)=>{delta[scope]=(delta[scope]||0)+sign*(base+(i<extra?1:0))})}
   events.push({type:'work',message:(b?(a?'Updated: ':'Created: '):'Deleted: ')+(b||a).title,fields,pointChanges:Object.entries(delta).filter(([,v])=>v).map(([scope,delta])=>({scope,delta}))});
  }
 }
 if(kind==='accounts'){
  const scope=after?.scope||before?.scope,name=after?.fullName||before?.fullName||'Editor';
  if(!before||!after)events.push({type:'account',message:name+(after?' registered':' account removed'),scope,pointChanges:[]});
  else {
   for(const [field,label] of [['photo','Profile photo updated'],['verified','Verification changed'],['deviceId','Device link changed'],['passwordHash','Password changed'],['fullName','Name changed'],['address','Address changed'],['skills','Skills changed']])if(JSON.stringify(before[field])!==JSON.stringify(after[field]))events.push({type:'account',message:name+': '+label,scope,pointChanges:[]});
   for(const [date,entry] of Object.entries(after.attendanceEntries||{})){
    const previous=before.attendanceEntries?.[date];if(JSON.stringify(previous)===JSON.stringify(entry))continue;
    const old=previous?.points||((before.presentDays||[]).includes(date)?10:0),delta=entry.points-old;
    events.push({type:'attendance',message:name+': '+entry.status+' ('+date+')',scope,date,pointChanges:delta?[{scope,delta}]:[]});
   }
  }
 }
 return events;
};
