'use strict';
const POLICY_START='2026-12-24';
function clock(now=Date.now()){
 const stamp=new Date(Number(now)+19800000).toISOString();
 return {day:stamp.slice(0,10),hour:Number(stamp.slice(11,13))};
}
function attendance(user,now=Date.now()){
 const {day,hour}=clock(now),present=new Set(user.presentDays||[]),entries={...(user.attendanceEntries||{})};
 const start=[POLICY_START,user.attendanceStart||day,user.createdAt?clock(Date.parse(user.createdAt)).day:POLICY_START,user.verifiedAt?clock(Date.parse(user.verifiedAt)).day:POLICY_START].sort().at(-1);
 if(user.verified===true){
  for(let date=start;date<=day;date=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10)){
   if(present.has(date)||date===day&&hour<18)continue;
   entries[date]={status:'absent',points:-15};
  }
 }
 const absentDays=Object.keys(entries).filter(date=>entries[date].status==='absent'&&!present.has(date)).sort();
 const attendancePoints=[...present].reduce((sum,date)=>sum+(entries[date]?.status==='present'?entries[date].points:10),0)-15*absentDays.length;
 return {attendanceEntries:entries,absentDays,attendancePoints};
}
function presentAward(accounts,now=Date.now()){
 const {day,hour}=clock(now);
 if(hour>=18)return 0;
 return accounts.some(user=>(user.presentDays||[]).includes(day))?(hour>=12?6:10):15;
}
module.exports={clock,attendance,presentAward};
