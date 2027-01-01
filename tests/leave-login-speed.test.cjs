'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
if(!vm.SourceTextModule){
 const text=execFileSync(process.execPath,['--experimental-vm-modules',__filename],{encoding:'utf8',env:{...process.env,NODE_NO_WARNINGS:'1'}});
 process.stdout.write(text);process.exit(0);
}
const source=process.env.LEAVE_TEST_PORTAL||require('node:path').join(__dirname,'../leave-public/portal.mjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class El {
 constructor(){this.children=[];this.files=[];this.listeners={};this.isConnected=true;}
 append(...items){this.children.push(...items);}
 insertBefore(item,target){this.children.splice(this.children.indexOf(target),0,item);}
 replaceChildren(...items){this.children=items;}
 setAttribute(){}
 addEventListener(name,listener){this.listeners[name]=listener;}
 removeAttribute(){}
 reset(){}
 querySelector(){return null;}
 querySelectorAll(){return [];}
}
async function main(){
 let timer,authObserver,remoteDenied=false,memberTimeout,holdMember=false;
 const memberReads=[];
 const exchanges=[],refreshes=[],queries=[],waiting=[],writes=[];
 const old=!!process.env.LEAVE_TEST_PORTAL;
 const all=(e)=>[e,...e.children.flatMap(all)];
 const readable=()=>all(root).map(e=>e.textContent).filter(Boolean);
 const next=()=>waiting.shift();
 const until=async pred=>{for(let i=0;!pred()&&i<100;i++)await delay(10);assert.ok(pred());};
 const root=new El(), app={name:'leave'}, journal={name:'journal'};
 const leaveAuth={currentUser:null}, journalAuth={currentUser:null};
 const person={active:true,role:'staff',employeeId:'QA-01',label:'合成員工',formalPayroll:true};
 const authUser={uid:'fake-user'};
 const context=vm.createContext({
   document:{createElement:()=>new El()},location:{origin:'https://bhcs-leave.web.app'},AbortSignal,
   setTimeout:(callback,ms)=>{if(ms===8000){memberTimeout=callback;return 2;}timer=callback;return 1;},clearTimeout:()=>{},Date, Intl,
   fetch:async(url,{headers})=>{exchanges.push(headers.Authorization);return remoteDenied?{ok:false,status:401}:{ok:true,json:async()=>({until:Date.now()+600000,token:'fresh-leave-token'})};}
 });
 const stash={
 './config.mjs':{staffOrigin:'https://bhcs-leave.web.app',managerOrigin:'https://yenyu-bot.github.io',config:{apiKey:'public-web-key',projectId:'bhcs-leave'},journalConfig:{projectId:'bhcs-system'},journalExchangeUrl:'https://asia-east1-bhcs-leave.cloudfunctions.net/exchangeJournalLogin'},
 './formal-submit.mjs?v=leave-notes-1':{async submitFormalLeave(request){writes.push(request);}}, './request-dates.mjs':{datesBetween(start){return start?[start]:[];},elapsedMinutes(){},occupiedMessage(){}},
 'firebase-app.js':{getApps:()=>[],initializeApp:c=>c.projectId==='bhcs-leave'?app:journal},
 'firebase-auth.js':{
  getAuth:a=>a===app?leaveAuth:journalAuth,
  inMemoryPersistence:{},setPersistence:async()=>{},
  onAuthStateChanged(_a,cb){authObserver=cb;void cb(null);return ()=>{};},
  async signInWithEmailAndPassword(a,email,pw){
   assert.equal(email,'synthetic@bhcs.local');assert.equal(pw,'synthetic-test');
   a.currentUser={getIdToken:async(force)=>{refreshes.push(force);if(force)await delay(80);return force?'refreshed-source-token':'fresh-source-token';}};
  },
  async signInWithCustomToken(a,token){assert.equal(token,'fresh-leave-token');a.currentUser=authUser;await authObserver(authUser);},
  async signOut(a){a.currentUser=null;if(a===leaveAuth)await authObserver(null);}
 },
 'firebase-firestore.js':{
  getFirestore:a=>a,collection:(_a,route)=>route,doc:(_a,route)=>route,serverTimestamp(){},
  async getDocFromServer(path){if(path==='leaveMembers'&&holdMember)return new Promise((resolve,reject)=>memberReads.push({resolve,reject}));return {exists:()=>true,data:()=>path==='logins'?{authEmail:'synthetic@bhcs.local'}:person};},
  query(_requests,...query){return query;},where(...parts){return parts;},orderBy(){},limit(){},async getDocsFromServer(query){queries.push(query);return old?{docs:[],empty:true,size:0}:new Promise((resolve,reject)=>waiting.push({resolve,reject}));}
 }
 };
 const mod=name=>{
  const key=Object.keys(stash).find(k=>name.endsWith(k));assert.ok(key,name);
  const pairs=Object.entries(stash[key]);
  return new vm.SyntheticModule(pairs.map(([k])=>k),function(){for(const [k,v] of pairs)this.setExport(k,v);},{context});
 };
 const portal=new vm.SourceTextModule(fs.readFileSync(source,'utf8'),{context,importModuleDynamically:async name=>{const m=mod(name);await m.link(()=>{});await m.evaluate();return m;}});
 await portal.link(mod);await portal.evaluate();
 await portal.namespace.mountLeave(root,'staff');
 const login=root.children[1];
 login.children[0].children[0].value='staff-test';
 login.children[1].children[0].value='synthetic-test';
 login.listeners.submit({preventDefault(){}});
 for(let i=0;!timer&&i<100;i++)await delay(10);
 assert.ok(timer,'session established');
 assert.ok(root.children.some(el=>el.id==='leave-apply'), 'authenticated staff sees the leave form');
 assert.deepEqual(refreshes,[old],old?'baseline makes one extra forced refresh':'fresh initial login does not force refresh');
 assert.equal(exchanges[0],old?'Bearer refreshed-source-token':'Bearer fresh-source-token');
 if(!old){
  const findMonth=e=>e.type==='month'?e:e.children.map(findMonth).find(Boolean);
  const month=findMonth(root),taipei=portal.namespace.leaveTaipeiMonth();
  assert.equal(portal.namespace.leaveTaipeiMonth(new Date('2026-12-31T15:59:59Z')),'2026-12');
  assert.equal(portal.namespace.leaveTaipeiMonth(new Date('2026-12-31T16:00:00Z')),'2027-01');
  assert.equal(month.value,taipei);
  assert.deepEqual(queries[0].slice(0,4),[['owner','==','fake-user'],['scope','==','production'],['date','>=',taipei+'-01'],['date','<=',taipei+'-31']]);
  const initial=next();
  assert.ok(readable().includes('登入成功，可以填寫假單。'));
  assert.ok(readable().includes('正在讀取 '+taipei+' 的假單…'));
  assert.ok(!readable().includes('核對帳號權限…'));
  const form=all(root).find(el=>el.listeners.submit);
  const submit=all(form).find(el=>el.textContent==='送出假單');
  assert.notEqual(submit.disabled,true,'initial history must not disable the form');
  const from=all(form).find(el=>el.type==='date');
  from.value=taipei+'-15';
  form.listeners.submit({preventDefault(){}});
  await until(()=>waiting.length===1&&readable().some(s=>s.startsWith('已送出 1 天')));
  assert.equal(writes.length,1,'saving is possible while initial history still hangs');
  const postSubmit=next();
  month.value='2026-11';month.onchange();
  await until(()=>waiting.length===1);
  assert.deepEqual(queries[2].slice(2,4),[['date','>=','2026-11-01'],['date','<=','2026-11-31']]);
  const november=next();
  initial.reject(Error('Out-of-order history failure'));
  postSubmit.resolve({docs:[],empty:true,size:0});
  await delay(10);
  assert.ok(readable().includes('正在讀取 2026-11 的假單…'),'old requests cannot replace the current month status');
  assert.ok(!readable().some(s=>s.includes('暫時無法讀取')));
  november.reject(Error('History unavailable'));
  await until(()=>readable().some(s=>s.startsWith('暫時無法讀取 2026-11')));
  assert.ok(readable().some(s=>s.startsWith('已送出 1 天')),'history errors must not erase confirmed submission');
  assert.notEqual(submit.disabled,true);
  month.value='';month.onchange();assert.equal(month.value,'2026-11');assert.equal(queries.length,3);
 }
 remoteDenied=true;
 await timer();
 assert.deepEqual(refreshes,[old,true],'session extension still forces refresh');
 assert.equal(exchanges[1],'Bearer refreshed-source-token','renewal passes refreshed identity to server');
 assert.equal(leaveAuth.currentUser,null,'denied renewal closes the leave session');
 assert.equal(journalAuth.currentUser,null,'denied renewal closes the source session');
 if(!old){
  const newLogin=root.children[1];
  newLogin.children[0].children[0].value='staff-test';
  newLogin.children[1].children[0].value='synthetic-test';
  await newLogin.listeners.submit({preventDefault(){}});
  assert.ok(readable().some(s=>s.includes('帳號未開通請假')),'401 hint survives clearing the partial login');
  remoteDenied=false;holdMember=true;
  const loginAgain=root.children[1];
  loginAgain.children[0].children[0].value='staff-test';
  loginAgain.children[1].children[0].value='synthetic-test';
  void loginAgain.listeners.submit({preventDefault(){}});
  await until(()=>memberReads.length===1);
  memberTimeout();
  await until(()=>readable().includes('重試權限查核'));
  assert.ok(!all(root).some(el=>el.id==='leave-apply'));
  const exchangeCount=exchanges.length;
  const retry=all(root).find(el=>el.textContent==='重試權限查核');
  retry.listeners.click();
  await until(()=>memberReads.length===2);
  memberReads[0].resolve({exists:()=>true,data:()=>person});
  await delay(15);
  assert.ok(!all(root).some(el=>el.id==='leave-apply'),'timed-out permission result cannot open the form');
  memberReads[1].resolve({exists:()=>true,data:()=>person});
  await until(()=>all(root).some(el=>el.id==='leave-apply'));
  assert.equal(exchanges.length,exchangeCount,'retry does not repeat password sign-in or token exchange');
  holdMember=true;
  void authObserver(authUser);
  await until(()=>memberReads.length===3);
  memberTimeout();
  await until(()=>readable().includes('重試權限查核'));
  all(root).find(el=>el.textContent==='重試權限查核').listeners.click();
  await until(()=>memberReads.length===4);
  memberReads[3].resolve({exists:()=>true,data:()=>({...person,active:false})});
  await until(()=>readable().includes('這個帳號沒有此入口的權限。'));
  memberReads[2].resolve({exists:()=>true,data:()=>person});
  await delay(15);
  assert.ok(!all(root).some(el=>el.id==='leave-apply'),'disabled employee and late success remain blocked');

 }

 console.log('PASS '+(old?'baseline: one forced refresh on first login':'candidate: no extra forced refresh on first login')+'; renewal still forces refresh and signs out when denied. Candidate also covers pending/failed history, nonblocking submit and out-of-order reads.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
