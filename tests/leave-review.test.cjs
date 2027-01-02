'use strict';
// 手機待審假單頁：只列待審與待補證明、跨月份、不帶入考勤；沒有權限或讀取失敗時不顯示假單。全部合成資料，不連網路。
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {execFileSync}=require('node:child_process');
if(!vm.SourceTextModule){
 process.stdout.write(execFileSync(process.execPath,['--experimental-vm-modules',__filename],{encoding:'utf8',env:{...process.env,NODE_NO_WARNINGS:'1'}}));process.exit(0);
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
class El{
 constructor(tag){this.tag=tag;this.children=[];this.files=[];this.dataset={};this.listeners={};this.isConnected=true;this.classList={add(){}};}
 append(...x){this.children.push(...x);}
 insertBefore(x,t){this.children.splice(this.children.indexOf(t),0,x);}
 replaceChildren(...x){this.children=x;}
 setAttribute(){} removeAttribute(){} focus(){}
 addEventListener(n,f){this.listeners[n]=f;}
 querySelector(){return null;} querySelectorAll(){return [];}
}
const all=e=>[e,...(e.children||[]).flatMap(all)];
const text=e=>all(e).map(x=>typeof x==='string'?x:x.textContent).filter(Boolean).join('\n');
const find=(e,t)=>all(e).find(x=>x.textContent===t);
async function open(member,store){
 let observer,fail=false;const queries=[],writes=[],auth={currentUser:null},user={uid:'mgr'};
 const root=new El('section');
 const context=vm.createContext({document:{createElement:t=>new El(t)},location:{origin:'https://yenyu-bot.github.io'},setTimeout,clearTimeout,Date,Intl,URL,confirm:()=>true});
 const stash={
 './config.mjs':{staffOrigin:'https://bhcs-leave.web.app',managerOrigin:'https://yenyu-bot.github.io',config:{apiKey:'public-web-key',projectId:'bhcs-leave'}},
 './formal-submit.mjs?v=leave-notes-1':{submitFormalLeave(){throw Error('manager never files leave');}},
 './request-dates.mjs':{datesBetween(){},elapsedMinutes(){},occupiedMessage:''},
 'firebase-app.js':{getApps:()=>[],initializeApp:()=>({})},
 'firebase-auth.js':{getAuth:()=>auth,inMemoryPersistence:{},setPersistence:async()=>{},GoogleAuthProvider:class{},
  onAuthStateChanged(_a,cb){observer=cb;void cb(null);return ()=>{};},
  async signInWithPopup(a){a.currentUser=user;await observer(user);},async signOut(a){a.currentUser=null;await observer(null);}},
 'firebase-firestore.js':{getFirestore:()=>({}),collection:(_d,n)=>n,doc:(_a,id)=>id,serverTimestamp:()=>'now',startAfter(){},
  getDocFromServer:async()=>({exists:()=>!!member,data:()=>member}),
  where:(...x)=>x,orderBy:(...x)=>['orderBy',...x],limit:n=>['limit',n],query:(_r,...q)=>q,
  async getDocsFromServer(q){if(fail)throw Object.assign(Error('offline'),{code:'unavailable'});queries.push(q);
   const docs=Object.entries(store).filter(([,d])=>q.every(c=>c[1]!=='=='||d[c[0]]===c[2])).map(([id,d])=>({id,data:()=>d}));return {docs,empty:!docs.length,size:docs.length};},
  async updateDoc(id,patch){writes.push({id,...patch});Object.assign(store[id],patch);}}
 };
 const mod=name=>{const key=Object.keys(stash).find(k=>name.endsWith(k));assert.ok(key,name);const pairs=Object.entries(stash[key]);
  return new vm.SyntheticModule(pairs.map(([k])=>k),function(){for(const [k,v] of pairs)this.setExport(k,v);},{context});};
 const portal=new vm.SourceTextModule(fs.readFileSync(path.join(__dirname,'../leave-public/portal.mjs'),'utf8'),{context,importModuleDynamically:async n=>{const m=mod(n);await m.link(()=>{});await m.evaluate();return m;}});
 await portal.link(mod);await portal.evaluate();
 await portal.namespace.mountLeave(root,'manager',null,null,{pendingOnly:true});
 assert.doesNotMatch(text(root),/合成/,'nothing is listed before sign-in');assert.equal(queries.length,0);
 find(root,'使用主管 Google 帳號登入').listeners.click();await delay(30);
 return {root,queries,writes,press:async t=>{find(root,t).listeners.click();await delay(30);},breakNetwork:()=>{fail=true;}};
}
const leave=(date,status,more={})=>({scope:'production',owner:'leave_x',employeeLabel:'合成甲',date,type:'personal',minutes:0,start:'',end:'',status,proofRequired:false,proofOnline:false,...more});
(async()=>{
 const store={b:leave('2027-03-02','pending'),a:leave('2027-01-12','pending',{reason:'合成事由',deputy:'合成乙'}),c:leave('2027-02-01','needsProof'),
  done:leave('2027-01-05','approved',{employeeLabel:'合成已核准'}),trial:leave('2027-01-06','pending',{scope:undefined,employeeLabel:'合成試用'})};
 const page=await open({active:true,role:'manager'},store);
 const heads=()=>all(page.root).filter(x=>x.tag==='h4').map(x=>x.textContent);
 assert.deepEqual(heads(),['合成甲 ｜ 2027-01-12 ｜ 一般事假','合成甲 ｜ 2027-02-01 ｜ 一般事假','合成甲 ｜ 2027-03-02 ｜ 一般事假'],'every month, oldest first, only what waits for the manager');
 assert.match(text(page.root),/事由：合成事由/);assert.match(text(page.root),/代理人：合成乙/);
 assert.equal(find(page.root,'請假月份'),undefined);assert.equal(find(page.root,'逐筆帶入考勤'),undefined);assert.equal(find(page.root,'核對本月薪資'),undefined);
 for(const q of page.queries){assert.ok(!q.some(c=>c[0]==='orderBy'||c[0]==='date'),'no composite index needed');assert.ok(q.some(c=>c[0]==='limit'&&c[1]<=200),'within the rules limit');}
 await page.press('核准（不帶入考勤）');
 assert.deepEqual(page.writes.map(w=>[w.id,w.status,w.reviewBy]),[['a','approved','mgr']]);
 assert.equal(heads().length,2,'approved request leaves the list');assert.match(text(page.root),/假單已核准，尚未寫入考勤/);
 page.breakNetwork();await page.press('重新整理假單');assert.match(text(page.root),/暫時無法讀取假單/);assert.doesNotMatch(text(page.root),/合成甲/);
 const empty=await open({active:true,role:'manager'},{});assert.match(text(empty.root),/目前沒有等你處理的假單/);
 for(const member of [null,{active:false,role:'manager'},{active:true,role:'staff'}]){
  const denied=await open(member,store);assert.match(text(denied.root),/沒有此入口的權限/);assert.equal(denied.queries.length,0);assert.doesNotMatch(text(denied.root),/合成甲/);}
 const html=fs.readFileSync(path.join(__dirname,'../leave-review.html'),'utf8');
 assert.match(html,/noindex/);assert.match(html,/pendingOnly:true/);assert.doesNotMatch(html,/location\.(search|hash)/,'the address never decides anything');
 console.log('PASS leave review page: pending across months, approve without payroll, denied and offline states');
})().catch(e=>{console.error(e);process.exitCode=1;});
