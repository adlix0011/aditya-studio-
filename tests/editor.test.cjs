const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),{once}=require('node:events');
test('Editor accounts and work persist independently across browsers and restart',{timeout:90000},async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'editor-server-test-'));
 const net=require('node:net'),listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));const origin='http://127.0.0.1:'+port;
 let child,browser;
 const customer='[{"mobile":"9876543210","fullName":"Customer fixture"}]';fs.writeFileSync(path.join(dir,'accounts.json'),customer);
 async function start(){child=spawn(process.execPath,['server.js'],{cwd:root,windowsHide:true,stdio:'ignore',env:{...process.env,PORT:String(port),DATA_DIR:dir,MONGODB_URI:'',ADMIN_PASSWORD:'isolated-editor-test',R2_BUCKET:'',R2_ACCESS_KEY_ID:'',R2_SECRET_ACCESS_KEY:'',FIREBASE_SERVICE_ACCOUNT_FILE:path.join(dir,'none.json')}});for(let n=0;n<100;n++){try{if((await fetch(origin+'/editor')).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('startup timeout');}
 async function stop(){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done;}}
 async function api(route,body,cookie){const res=await fetch(origin+'/api/editor/'+route,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};}
 try{
  await start();assert.equal((await api('me')).status,401);
  const profile={mobile:'9876543210',password:'editor-pass-123',deviceId:'test-device',fullName:'Test Editor',village:'Test village',address:'Test address',skills:['Photo Editing']};
  assert.equal((await api('register',profile)).status,200);assert.equal((await api('register',profile)).status,409);
  assert.equal(fs.readFileSync(path.join(dir,'accounts.json'),'utf8'),customer,'Customer registry must remain unchanged');
  assert.equal((await api('login',{mobile:profile.mobile,password:'incorrect',deviceId:profile.deviceId})).status,401);
  assert.equal((await api('login',{...profile,deviceId:'different-device'})).status,403);
  const login=await api('login',profile),cookie=login.cookie;assert.equal(login.status,200);assert.ok(cookie);assert.equal(login.body.user.passwordHash,undefined);
  const otherProfile={...profile,mobile:'9876543211',fullName:'Other Editor'};await api('register',otherProfile);const other=await api('login',otherProfile);
  const job={title:'Cross-PC work',kind:'Photo Editing',client:'Private client',notes:'Private note',state:'Posted',start:'2026-12-24T10:00',due:'2026-12-25T10:00',editorId:login.body.user.scope};
  assert.equal((await api('work',job,'aditya_session=customer-cookie')).status,401);
  const added=await api('work',job,cookie);assert.equal(added.status,200);assert.equal((await api('work',null,other.cookie)).body.items.length,0);
  const summaries=await api('work?scope='+encodeURIComponent(login.body.user.scope),null,other.cookie);assert.equal(summaries.body.items[0].notes,undefined);
  assert.equal((await api('work',{...added.body.item,rev:0},cookie)).status,409);
  assert.equal((await api('password',{oldPassword:'wrong',newPassword:'next-pass-123'},cookie)).status,400);
  const changed=await api('password',{oldPassword:profile.password,newPassword:'next-pass-123'},cookie);assert.equal(changed.status,200);assert.equal((await api('me',null,cookie)).status,401);
  await stop();await start();assert.equal((await api('me',null,changed.cookie)).status,200);assert.equal((await api('work',null,changed.cookie)).body.items[0].title,job.title);
  const second=await api('login',{mobile:profile.mobile,password:'next-pass-123'});assert.equal((await api('work',null,second.cookie)).body.items.length,1);
  assert.equal((await api('attendance',{},second.cookie)).status,503);
  assert.equal((await api('restore',{items:[job],onlyIfEmpty:true},second.cookie)).status,409);
  assert.equal((await api('restore',{items:[job],onlyIfEmpty:true},other.cookie)).status,200);
  const before=fs.readFileSync(path.join(dir,'editor-data.json'),'utf8');assert.ok(!before.includes('next-pass-123'));
  fs.renameSync(path.join(dir,'editor-data.json'),path.join(dir,'editor-data.backup'));fs.mkdirSync(path.join(dir,'editor-data.json'));
  assert.equal((await api('register',{...profile,mobile:'9876543212'})).status,500);
  fs.rmdirSync(path.join(dir,'editor-data.json'));fs.renameSync(path.join(dir,'editor-data.backup'),path.join(dir,'editor-data.json'));
  if(process.env.EDITOR_BROWSER==='1'){
   const {chromium}=require('playwright');browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
   const first=await browser.newContext(),page=await first.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/editor');await page.locator('#registerTab').click();const form=page.locator('#registerForm');
   for(const [key,value]of Object.entries({fullName:'Browser Editor',mobile:'9876543213',village:'Town',address:'Studio road',password:'browser-pass-123',repeat:'browser-pass-123'}))await form.locator('[name="'+key+'"]').fill(value);
   await form.locator('[name=skills]').first().check();await form.locator('button.primary').click();await page.locator('#loginForm').waitFor({state:'visible'});
   await page.locator('#loginForm [name=password]').fill('browser-pass-123');await page.locator('#loginForm button.primary').click();await page.locator('#entry').waitFor({state:'hidden'});
   await page.evaluate(async()=>{
    const open=name=>new Promise((resolve,reject)=>{const q=indexedDB.open(name,1);q.onupgradeneeded=()=>q.result.createObjectStore(name.startsWith('aditya-accounts')?'users':'records',name.startsWith('aditya-accounts')?{keyPath:'mobile'}:undefined);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
    const account=await open('aditya-accounts:/editor');await new Promise((resolve,reject)=>{const tx=account.transaction('users','readwrite');tx.objectStore('users').put({mobile:'9876543213',fullName:'Browser Editor',scope:''});tx.oncomplete=resolve;tx.onerror=reject});account.close();
    const jobs=await open('studio-jobs:/editor');await new Promise((resolve,reject)=>{const tx=jobs.transaction('records','readwrite');tx.objectStore('records').put([{title:'Imported old work',state:'Posted',kind:'Photo Editing',start:'2026-12-24T10:00',due:'2026-12-25T10:00',editorId:'first',editor:'Browser Editor'}],'work');tx.oncomplete=resolve;tx.onerror=reject});jobs.close();
   });
   page.once('dialog',d=>d.accept());await page.locator('#importLocalWork').click();await page.getByText('Imported old work',{exact:true}).waitFor();
   await page.locator('#add').click();const workForm=page.locator('dialog[aria-labelledby=dialogtitle]');await workForm.locator('[name=title]').fill('Saved from Chrome');await workForm.locator('[name=start]').fill('2026-12-24T10:00');await workForm.locator('[name=due]').fill('2026-12-25T10:00');await page.locator('#save').click();await workForm.waitFor({state:'hidden'});
   await page.reload();await page.locator('#entry').waitFor({state:'hidden'});await page.getByText('Saved from Chrome',{exact:true}).waitFor();
   const fresh=await browser.newContext(),page2=await fresh.newPage();await page2.goto(origin+'/editor');await page2.locator('#loginForm [name=mobile]').fill('9876543213');await page2.locator('#loginForm [name=password]').fill('browser-pass-123');await page2.locator('#loginForm button.primary').click();await page2.getByText('Saved from Chrome',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);await page2.locator('#profileButton').click();await page2.locator('#logout').click();await page2.locator('#entry').waitFor({state:'visible'});
  }
  await api('logout',{},second.cookie);assert.equal((await api('me',null,second.cookie)).status,401);
 }finally{if(browser)await browser.close();await stop();fs.rmSync(dir,{recursive:true,force:true});}
});
