'use strict';
// A staff phone whose clock is slow or fast must still log in; the server enforces the real expiry.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
if(!vm.SourceTextModule){
 const text=execFileSync(process.execPath,['--experimental-vm-modules',__filename],{encoding:'utf8',env:{...process.env,NODE_NO_WARNINGS:'1'}});
 process.stdout.write(text);process.exit(0);
}
const source=path.join(__dirname,'../leave-public/portal.mjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class El {
 constructor(){this.children=[];this.files=[];this.listeners={};this.isConnected=true;}
 append(...items){this.children.push(...items);}
 insertBefore(item,target){this.children.splice(this.children.indexOf(target),0,item);}
 replaceChildren(...items){this.children=items;}
 setAttribute(){} addEventListener(name,listener){this.listeners[name]=listener;} removeAttribute(){} reset(){}
 querySelector(){return null;} querySelectorAll(){return [];}
}
async function login(serverSkewMs){
 let refreshDelay=null,authObserver;
 const root=new El(),app={name:'leave'},journal={name:'journal'};
 const leaveAuth={currentUser:null},journalAuth={currentUser:null};
 const person={active:true,role:'staff',employeeId:'QA-01',label:'合成員工',formalPayroll:true};
 const authUser={uid:'fake-user'};
 const context=vm.createContext({
  document:{createElement:()=>new El()},location:{origin:'https://bhcs-leave.web.app'},AbortSignal,
  setTimeout:(callback,ms)=>{if(ms!==8000)refreshDelay=ms;return 1;},clearTimeout:()=>{},Date,Intl,
  // The server's clock differs from the phone's by serverSkewMs.
  fetch:async()=>({ok:true,json:async()=>({until:Date.now()+serverSkewMs+600000,token:'fresh-leave-token'})})
 });
 const stash={
  './config.mjs':{staffOrigin:'https://bhcs-leave.web.app',managerOrigin:'https://yenyu-bot.github.io',config:{apiKey:'public-web-key',projectId:'bhcs-leave'},journalConfig:{projectId:'bhcs-system'},journalExchangeUrl:'https://asia-east1-bhcs-leave.cloudfunctions.net/exchangeJournalLogin'},
  './formal-submit.mjs?v=leave-notes-1':{async submitFormalLeave(){}},'./request-dates.mjs':{datesBetween(start){return start?[start]:[];},elapsedMinutes(){},occupiedMessage(){}},
  'firebase-app.js':{getApps:()=>[],initializeApp:c=>c.projectId==='bhcs-leave'?app:journal},
  'firebase-auth.js':{
   getAuth:a=>a===app?leaveAuth:journalAuth,inMemoryPersistence:{},setPersistence:async()=>{},
   onAuthStateChanged(_a,cb){authObserver=cb;void cb(null);return ()=>{};},
   async signInWithEmailAndPassword(a){a.currentUser={getIdToken:async()=>'fresh-source-token'};},
   async signInWithCustomToken(a){a.currentUser=authUser;await authObserver(authUser);},
   async signOut(a){a.currentUser=null;if(a===leaveAuth)await authObserver(null);}
  },
  'firebase-firestore.js':{
   getFirestore:a=>a,collection:(_a,route)=>route,doc:(_a,route)=>route,serverTimestamp(){},
   async getDocFromServer(p){return {exists:()=>true,data:()=>p==='logins'?{authEmail:'synthetic@bhcs.local'}:person};},
   query(_r,...q){return q;},where(...parts){return parts;},orderBy(){},limit(){},async getDocsFromServer(){return {docs:[],empty:true,size:0};}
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
 const form=root.children[1];
 form.children[0].children[0].value='staff-test';
 form.children[1].children[0].value='synthetic-test';
 form.listeners.submit({preventDefault(){}});
 for(let i=0;refreshDelay===null&&i<100;i++)await delay(10);
 const all=e=>[e,...e.children.flatMap(all)];
 return {refreshDelay,texts:all(root).map(e=>e.textContent).filter(Boolean),hasForm:root.children.some(el=>el.id==='leave-apply')};
}
(async()=>{
 for(const [label,skew] of [['phone clock correct',0],['phone 5 minutes slow',5*60000],['phone 15 minutes fast',-15*60000]]){
  const r=await login(skew);
  assert.ok(r.hasForm,label+': staff sees the leave form');
  assert.ok(!r.texts.includes('請重新登入。'),label+': no re-login message');
  // Renewal is timed from the phone's own clock: 10 minutes minus the 90-second margin.
  assert.ok(r.refreshDelay>500000&&r.refreshDelay<=510000,label+': renewal before the server lease ends ('+r.refreshDelay+')');
 }
 console.log('leave login phone clock: ok');
})().catch(e=>{console.error(e);process.exit(1);});
