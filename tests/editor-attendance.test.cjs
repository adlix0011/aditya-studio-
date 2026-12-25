const test=require('node:test'),assert=require('node:assert/strict');
const {clock,attendance}=require('../editor-attendance.cjs');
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
