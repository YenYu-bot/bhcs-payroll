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
 querySelector(){return null;}
 querySelectorAll(){return [];}
}
async function main(){
 let timer,authObserver,remoteDenied=false;
 const exchanges=[],refreshes=[],queries=[];
 const root=new El(), app={name:'leave'}, journal={name:'journal'};
 const leaveAuth={currentUser:null}, journalAuth={currentUser:null};
 const person={active:true,role:'staff',employeeId:'QA-01',label:'合成員工',formalPayroll:true};
 const authUser={uid:'fake-user'};
 const context=vm.createContext({
   document:{createElement:()=>new El()},location:{origin:'https://bhcs-leave.web.app'},AbortSignal,
   setTimeout:callback=>{timer=callback;return 1;},clearTimeout:()=>{},Date, Intl,
   fetch:async(url,{headers})=>{exchanges.push(headers.Authorization);return remoteDenied?{ok:false,status:401}:{ok:true,json:async()=>({until:Date.now()+600000,token:'fresh-leave-token'})};}
 });
 const stash={
 './config.mjs':{staffOrigin:'https://bhcs-leave.web.app',managerOrigin:'https://yenyu-bot.github.io',config:{apiKey:'public-web-key',projectId:'bhcs-leave'},journalConfig:{projectId:'bhcs-system'},journalExchangeUrl:'https://asia-east1-bhcs-leave.cloudfunctions.net/exchangeJournalLogin'},
 './formal-submit.mjs':{submitFormalLeave(){}}, './request-dates.mjs':{datesBetween(){},elapsedMinutes(){},occupiedMessage(){}},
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
  async getDocFromServer(path){return {exists:()=>true,data:()=>path==='logins'?{authEmail:'synthetic@bhcs.local'}:person};},
  query(_requests,...query){return query;},where(...parts){return parts;},orderBy(){},limit(){},async getDocsFromServer(query){queries.push(query);return {docs:[],empty:true,size:0};}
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
 const old=!!process.env.LEAVE_TEST_PORTAL;
 assert.deepEqual(refreshes,[old],old?'baseline makes one extra forced refresh':'fresh initial login does not force refresh');
 assert.equal(exchanges[0],old?'Bearer refreshed-source-token':'Bearer fresh-source-token');
 if(!old){
  const findMonth=e=>e.type==='month'?e:e.children.map(findMonth).find(Boolean);
  const month=findMonth(root),taipei=portal.namespace.leaveTaipeiMonth();
  assert.equal(portal.namespace.leaveTaipeiMonth(new Date('2026-12-31T15:59:59Z')),'2026-12');
  assert.equal(portal.namespace.leaveTaipeiMonth(new Date('2026-12-31T16:00:00Z')),'2027-01');
  assert.equal(month.value,taipei);
  assert.deepEqual(queries[0].slice(0,4),[['owner','==','fake-user'],['scope','==','production'],['date','>=',taipei+'-01'],['date','<=',taipei+'-31']]);
  month.value='2026-11';month.onchange();
  for(let i=0;queries.length<2&&i<100;i++)await delay(10);
  assert.deepEqual(queries[1].slice(2,4),[['date','>=','2026-11-01'],['date','<=','2026-11-31']]);
  assert.equal(month.value,'2026-11');
  month.value='';month.onchange();assert.equal(month.value,'2026-11');assert.equal(queries.length,2);
 }
 remoteDenied=true;
 await timer();
 assert.deepEqual(refreshes,[old,true],'session extension still forces refresh');
 assert.equal(exchanges[1],'Bearer refreshed-source-token','renewal passes refreshed identity to server');
 assert.equal(leaveAuth.currentUser,null,'denied renewal closes the leave session');
 assert.equal(journalAuth.currentUser,null,'denied renewal closes the source session');
 console.log('PASS '+(old?'baseline: one forced refresh on first login':'candidate: no extra forced refresh on first login')+'; renewal still forces refresh and signs out when denied.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
