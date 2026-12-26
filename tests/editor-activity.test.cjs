const test=require('node:test'),assert=require('node:assert/strict');
const changes=require('../editor-activity.cjs');
test('Completion, reversal and reassignment record points for the correct editors',()=>{
 const item={id:'1',title:'Album',kind:'Wedding Album Design',editorId:':a',state:'Posted'};
 const done={...item,state:'Completed'};
 assert.deepEqual(changes('work',{items:[item]},{items:[done]},':owner')[0].pointChanges,[{scope:':a',delta:30}]);
 assert.deepEqual(changes('work',{items:[done]},{items:[]},':owner')[0].pointChanges,[{scope:':a',delta:-30}]);
 assert.deepEqual(changes('work',{items:[done]},{items:[{...done,editorId:':b'}]},':owner')[0].pointChanges,[{scope:':a',delta:-30},{scope:':b',delta:30}]);
 assert.equal(changes('work',{items:[done]},{items:[done]},':owner').length,0);
});
test('Absence recorded once and sensitive account values never enter activity',()=>{
 const before={scope:':a',fullName:'Editor',passwordHash:'secret-before',attendanceEntries:{}};
 const after={...before,passwordHash:'secret-after',attendanceEntries:{'2026-12-25':{status:'absent',points:-15}}};
 const events=changes('accounts',before,after,'phone');
 assert.equal(events.at(-1).pointChanges[0].delta,-15);
 assert.equal(JSON.stringify(events).includes('secret'),false);
 assert.equal(changes('accounts',after,after,'phone').length,0);
});
