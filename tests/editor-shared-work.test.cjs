const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const create=require('../editor-api.cjs');
const html=fs.readFileSync(path.join(__dirname,'../editor.html'),'utf8');
const refreshSource=html.slice(html.indexOf('async function refresh(){'),html.indexOf('async function save(data,modal)'));
for(const mode of ['file','mongo'])test('Actual board refresh shows both editors posts for either session: '+mode,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'shared-work-'));
 const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
 const data={accounts:{a:{mobile:'a',scope:':a',version:1,verified:true},b:{mobile:'b',scope:':b',version:1,verified:true}},sessions:{},work:{':a':{items:[{id:'one',title:'First editor work',photo:'photo-a',state:'Posted'}]},':b':{items:[{id:'two',title:'Second editor work',photo:'photo-b',state:'Processing'}]}}};
 for(const key of ['a','b'])data.sessions[hash(key)]={mobile:key,version:1,expires:Date.now()+60000};
 fs.writeFileSync(path.join(dir,'editor-data.json'),JSON.stringify(data));
 const mongo={collection:name=>{const rows=data[name.replace('editor_','')]||{};return {findOne:async q=>rows[q._id],find:()=>({toArray:async()=>Object.values(rows)})}}};
 const api=create({dataDir:dir,getDb:()=>mode==='mongo'?mongo:null,mongoConfigured:()=>mode==='mongo'});
 async function request(route,token){let status,body;await api({url:'/api/editor/'+route,method:'GET',headers:{cookie:token?'aditya_editor_session='+token:''},socket:{}},{writeHead:s=>status=s,end:s=>body=JSON.parse(s)});if(status!==200)throw Error(body.message);return body;}
 try{
  await assert.rejects(request('work?scope=%3Aa'),/log in/);
  for(const token of ['a','b']){
   const context=vm.createContext({listEditors:async()=>(await request('team',token)).team,allJobs:async scope=>(await request('work?scope='+encodeURIComponent(scope),token)).items,console,render:()=>{}});
   vm.runInContext('let busy=false,epoch=0,rows=[],failed=false,loading=true,loadError="";'+refreshSource,context);
   await vm.runInContext('refresh()',context);
   assert.equal(vm.runInContext('failed',context),false);
   assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(rows.map(r=>r.title))',context)),['First editor work','Second editor work']);
   assert.equal(vm.runInContext('rows[1].photo',context),'photo-b');
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Refresh displays server errors and Retry recovers',async()=>{
 let fail=true;
 const context=vm.createContext({listEditors:async()=>{if(fail)throw Error('Editor session expired. Please log in.');return [{scope:':a'}]},allJobs:async()=>[{id:'one'}],console:{error(){}},render(){}});
 vm.runInContext('let busy=false,epoch=0,rows=[],failed=false,loading=true,loadError="";'+refreshSource,context);
 await vm.runInContext('refresh()',context);
 assert.equal(vm.runInContext('loadError',context),'Editor session expired. Please log in.');
 fail=false;await vm.runInContext('refresh()',context);
 assert.equal(vm.runInContext('failed',context),false);assert.equal(vm.runInContext('loadError',context),'');
});

test('An editor cannot update another editor\'s shared work item',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'shared-work-update-'));
 const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
 const data={accounts:{a:{mobile:'a',scope:':a',version:1,verified:true},b:{mobile:'b',scope:':b',version:1,verified:true}},sessions:{},work:{':a':{items:[]},':b':{items:[{id:'two',rev:1,title:'Second editor work',start:'2026-12-24T10:00',due:'2026-12-31T10:00',state:'Posted',kind:'Photo Design',client:'Client',notes:'',rawPath:'',editPath:'',photo:'',editorId:':b',editor:'B'}]}}};
 data.sessions[hash('a')]={mobile:'a',version:1,expires:Date.now()+60000};
 fs.writeFileSync(path.join(dir,'editor-data.json'),JSON.stringify(data));
 const api=create({dataDir:dir,getDb:()=>null,mongoConfigured:()=>false,readBody:async req=>req.body});
 try{
  let status,payload;
  await api({url:'/api/editor/work',method:'POST',headers:{cookie:'aditya_editor_session=a','content-type':'application/json'},socket:{},body:{id:'two',rev:1,title:'Updated by A',start:'2026-12-24T10:00',due:'2026-12-31T10:00',state:'Posted',kind:'Photo Design',client:'Client',notes:'',rawPath:'',editPath:'',photo:'',editorId:':b'}},{writeHead:s=>status=s,end:s=>payload=JSON.parse(s)});
  assert.equal(status,403);
  assert.match(payload.message,/Only the editor tagged on this work/);
  const saved=JSON.parse(fs.readFileSync(path.join(dir,'editor-data.json')));
  assert.equal(saved.work[':b'].items[0].title,'Second editor work');
  assert.equal(saved.work[':a'].items.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});


test('Real ranking and work refresh render together without auth closure variables',async()=>{
 const nodes=new Map();
 function node(){return {children:[],classList:{add(){}},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}}}
 for(const id of ['#rankPodium','#rankRest','#rankLive'])nodes.set(id,node());
 const team=[{scope:':b',fullName:'Earlier editor',createdAt:'2026-01-01',presentDays:[]},{scope:':a',fullName:'Current editor',createdAt:'2026-02-01',presentDays:[]},{scope:':c',fullName:'Third editor',createdAt:'2026-03-01',presentDays:[]},{scope:':d',fullName:'Fourth editor',createdAt:'2026-04-01',presentDays:[]}];
 const context=vm.createContext({document:{createElement:node,querySelector:id=>nodes.get(id)},scope:':a',photoOK:()=>false,editorId:u=>u.scope,listEditors:async()=>team,allJobs:async scope=>scope===':a'?[{id:'one',state:'Posted'}]:[],render(){},console,Map,Date});
 const ranking=html.slice(html.indexOf('let rankPoints='),html.indexOf('const driveUI='));
 const scoring=html.slice(html.indexOf('function totals('),html.indexOf('function enablePointNotifications'));
 vm.runInContext('let busy=false,epoch=0,rows=[],failed=false,loading=true,loadError="";'+scoring+ranking+refreshSource,context);
 await vm.runInContext('refresh()',context);
 assert.equal(vm.runInContext('failed',context),false);
 assert.equal(vm.runInContext('rows.length',context),1);
 assert.equal(nodes.get('#rankPodium').children.length,1);
 assert.equal(nodes.get('#rankRest').children.length,3);
 const first=nodes.get('#rankPodium').children[0];
 assert.equal(first.children[2].children[0].textContent,'Earlier editor');
 assert.match(nodes.get('#rankRest').children[0].children[2].children[1].textContent,/You/);
});

test('Post timer ignores ranking cards and stale post elements',()=>{
 const timer={},post={dataset:{id:'one'},className:'c0',querySelector:()=>timer};
 const ranking={dataset:{},className:'rankCard'};
 const context=vm.createContext({$:()=>({}),fmt:()=>'',rows:[{id:'one'}],level:r=>{assert.ok(r);return 0},countdown:()=>'1 day left',render(){},document:{querySelectorAll:selector=>selector==='#list article[data-id]'?[post,{dataset:{id:'removed'}}]:[post,ranking]}});
 vm.runInContext(html.slice(html.indexOf('function tick(){'),html.indexOf('setupExtras();render();refresh();tick();')),context);
 vm.runInContext('tick()',context);
 assert.equal(timer.textContent,'1 day left');
});
