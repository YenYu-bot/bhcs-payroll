// Run with Playwright installed: node tests/leave-submit-feedback.browser.cjs
const path=require('node:path');
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),origin='https://bhcs-leave.web.app';
const app=`const apps=[];export const getApps=()=>apps;export const initializeApp=(cfg,name)=>{const a={cfg,name};apps.push(a);return a};`;
const auth=`export const inMemoryPersistence={};export const setPersistence=async()=>{};
export const getAuth=app=>({app,currentUser:null});export const onAuthStateChanged=(a,cb)=>{a.cb=cb;queueMicrotask(()=>cb(null));return ()=>{}};
export async function signInWithEmailAndPassword(a,email,pw){if(!email.startsWith('mock@')||pw!=='not-real')throw Error('wrong fixture');a.currentUser={getIdToken:async()=> 'fake'};}
export async function signInWithCustomToken(a,token){if(token!=='fake')throw Error('wrong fixture');a.currentUser={uid:'fake',getIdToken:async()=> 'fake'};void a.cb(a.currentUser);}
export async function signOut(a){a.currentUser=null;void a.cb?.(null);}`;
const store=`export const getFirestore=a=>a;export const collection=(db,name)=>({db,name});export const doc=(a,path,id)=>({path,id});
export const query=(obj,...parts)=>parts;export const where=(...x)=>x;export const orderBy=(...x)=>x;export const limit=(...x)=>x;
export const getDocFromServer=async d=>({exists:()=>true,data:()=>d.path==='logins'?{authEmail:'mock@bhcs.local'}:{active:true,role:'staff',employeeId:'mock',label:'合成老師',formalPayroll:true,formalProofOnline:true}});
export const getDocsFromServer=async q=>{await fetch('/audit-history?month='+q.find(x=>x[0]==='date')[2]);throw Object.assign(Error('simulated failing history'),{code:'unavailable'});};
export const serverTimestamp=()=>({mock:true});`;
(async()=>{
const b=await chromium.launch({executablePath:process.env.LEAVE_CHROMIUM});
try{
 for(const width of [390,1280]){
 const ctx=await b.newContext({viewport:{width,height:844}}),p=await ctx.newPage();
 let queued=[],submits=0,escaped=[],outcomes=[],payloads=[];
 const month=width===390?'2026-12':'2027-01';

 await ctx.route('**/*',async r=>{
  const url=new URL(r.request().url());
  if(url.origin===origin){
   if(url.pathname==='/audit-history')return new Promise(resolve=>queued.push(()=>r.fulfill({status:503,body:''}).then(resolve,resolve)));
   const f=url.pathname.slice(1)||'index.html';if(!/^[\w.-]+$/.test(f))return r.abort();
   return r.fulfill({contentType:f.endsWith('html')?'text/html':f.endsWith('css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(__dirname,'../leave-public',f))});
  }
  const sdk={'firebase-app.js':app,'firebase-auth.js':auth,'firebase-firestore.js':store}[url.pathname.split('/').at(-1)];
  if(url.hostname==='www.gstatic.com'&&sdk)return r.fulfill({contentType:'text/javascript',body:sdk});
  if(url.hostname==='asia-east1-bhcs-leave.cloudfunctions.net'){
   let status=200,result;
   if(url.pathname.endsWith('/exchangeJournalLogin'))result={token:'fake',until:Date.now()+600000};
   if(url.pathname.endsWith('/checkLeaveDates'))result={dates:[]};
   if(url.pathname.endsWith('/submitFormalLeave')){
    submits++;payloads.push(JSON.parse(r.request().postData()));
    status=outcomes.shift();
    if(status===0)return r.abort('failed');
    result=status===201?{count:payloads.at(-1).dates.length}:{};
   }
   if(result)return r.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
  }
  escaped.push(url.hostname);return r.abort();
 });
 await p.goto(origin);
 await p.getByLabel('教室日誌帳號').fill('audit-mock');await p.getByLabel('教室日誌密碼').fill('not-real');
 await p.getByRole('button',{name:'使用教室日誌帳號登入'}).click();
 await p.getByText('登入成功，可以填寫假單。').waitFor();
 await p.getByText(/正在讀取 .* 的假單/).waitFor();
 assert.equal(await p.getByRole('button',{name:'送出假單'}).isEnabled(),true);
 const send=p.getByRole('button',{name:'送出假單'}),card=p.locator('.lv-submit-feedback');
 const start=p.getByLabel('開始日期');
 const check=async(state,title)=>{
  await card.locator('strong',{hasText:title}).waitFor();
  assert.equal(await card.getAttribute('data-state'),state);
  assert.equal(await card.locator('[role=status]').count(),1);
 };
 await send.click();
 await check('error','假單尚未送出');
 assert.match(await card.innerText(),/開始日期/);
 assert.equal(submits,0);
 await start.fill(month+'-07');
 await p.getByLabel('請假時段').selectOption('part');
 await send.click();
 await check('error','假單尚未送出');
 assert.match(await card.innerText(),/開始時間/);
 assert.equal(submits,0);
 await p.getByLabel('請假時段').selectOption('full');
 for(const [code,state,title] of [
  [400,'error','假單尚未送出'],[403,'error','假單尚未送出'],
  [409,'duplicate','已有同日假單'],[503,'uncertain','尚未確認是否送出'],[0,'uncertain','尚未確認是否送出']
 ]){
  outcomes.push(code);
  await send.click();
  await check(state,title);
  assert.equal(await start.inputValue(),month+'-07','preserve the draft when no receipt is confirmed');
 }
 await card.getByRole('link',{name:'查看我的申請進度'}).click();
 assert.equal(await p.getByLabel('請假月份').inputValue(),month);
 await p.getByLabel('請假月份').fill('2026-11');
 let finish;
 outcomes.push(201);
 await ctx.route('**/submitFormalLeave',r=>new Promise(resolve=>{finish=()=>r.fallback().then(resolve,resolve);}));
 await send.click();
 await check('pending','正在送出假單');
 assert.equal(await p.getByRole('button',{name:'送出中…'}).isDisabled(),true);
 await p.locator('form').evaluate(f=>f.dispatchEvent(new Event('submit',{cancelable:true})));
 for(let i=0;i<30&&!finish;i++)await new Promise(r=>setTimeout(r,30));
 assert.ok(finish);
 await finish();
 await check('success','假單已送出，等待主管核對');
 assert.match(await card.innerText(),new RegExp(month+'-07'));
 assert.equal(await start.inputValue(),'');
 assert.equal(submits,6);
 assert.ok(payloads.every(x=>x.dates[0]===month+'-07'));
 assert.ok(await card.evaluate(el=>{
  const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;
 }));
 for(const fail of queued)await fail();
 await p.getByText(/暫時無法讀取/).waitFor();
 await check('success','假單已送出，等待主管核對');
 await card.getByRole('link',{name:'查看我的申請進度'}).click();
 assert.equal(await p.getByLabel('請假月份').inputValue(),month);
 assert.deepEqual(escaped,[]);
 await ctx.close();
 console.log('PASS Chromium '+width+'px: scoped status, validation, draft retention, pending double-submit guard, explicit outcomes, history independence and month link (all network simulated).');
 }
}finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1)});
