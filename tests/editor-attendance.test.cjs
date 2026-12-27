const test=require('node:test'),assert=require('node:assert/strict');
const {clock,attendance}=require('../editor-attendance.cjs');
const {presentAward}=require('../editor-attendance.cjs');
test('Only first daily attendance earns 15, others earn 10 or 6 before closing',()=>{
 const now=time=>Date.parse('2026-12-26T'+time+'+05:30');
 const accounts=[{presentDays:['2026-12-25']}];
 assert.equal(presentAward(accounts,now('09:00:00')),15);
 accounts[0].presentDays.push('2026-12-26');
 assert.equal(presentAward(accounts,now('11:59:59')),10);
 assert.equal(presentAward(accounts,now('12:00:00')),6);
 assert.equal(presentAward(accounts,now('17:59:59')),6);
 assert.equal(presentAward(accounts,now('18:00:00')),0);
 assert.equal(presentAward([],now('12:30:00')),15);
});
const at=time=>Date.parse('2026-12-25T'+time+'+05:30');
const user={verified:true,createdAt:'2026-12-24T04:00:00Z',attendanceStart:'2026-12-24',presentDays:[]};
test('IST noon and closing boundaries',()=>{
 assert.equal(clock(at('11:59:59')).hour,11);
 assert.equal(clock(at('12:00:00')).hour,12);
 assert.equal(clock(at('17:59:59')).hour,17);
 assert.equal(clock(at('18:00:00')).hour,18);
});
test('Yesterday backfill and 6 PM absence are applied once',()=>{
 const before=attendance(user,at('17:59:59'));
 assert.deepEqual(before.absentDays,['2026-12-24']);assert.equal(before.attendancePoints,-15);
 const after=attendance({...user,...before},at('18:00:00'));
 assert.deepEqual(after.absentDays,['2026-12-24','2026-12-25']);assert.equal(after.attendancePoints,-30);
 assert.deepEqual(attendance({...user,...after},at('19:00:00')),after);
});
test('Late present gets 6, legacy present keeps 10, no pre-registration penalty',()=>{
 const out=attendance({...user,presentDays:['2026-12-24','2026-12-25'],attendanceEntries:{'2026-12-25':{status:'present',points:6}}},at('19:00:00'));
 assert.equal(out.attendancePoints,16);assert.deepEqual(out.absentDays,[]);
 assert.deepEqual(attendance({...user,createdAt:'2026-12-25T04:00:00Z'},at('10:00:00')).absentDays,[]);
 assert.deepEqual(attendance({...user,verified:false},at('19:00:00')).absentDays,[]);
});

 test('Every weekday including Sunday accepts attendance and applies absence at 6 PM',()=>{
  for(let offset=0;offset<7;offset++){
   const morning=Date.parse('2026-12-27T09:00:00+05:30')+offset*86400000;
   const {day}=clock(morning),member={verified:true,attendanceStart:day,presentDays:[]};
   assert.equal(presentAward([],morning),15);
   assert.equal(presentAward([{presentDays:[day]}],morning),10);
   assert.equal(presentAward([{presentDays:[day]}],morning+4*3600000),6);
   assert.deepEqual(attendance(member,morning).absentDays,[]);
   assert.deepEqual(attendance(member,morning+9*3600000).absentDays,[day]);
   assert.deepEqual(attendance({...member,presentDays:[day]},morning+9*3600000).absentDays,[]);
  }
 });
