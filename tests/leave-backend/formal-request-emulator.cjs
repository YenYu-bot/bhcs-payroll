'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const baseline=process.argv.includes('--baseline');
const projectId='demo-bhcs-leave';
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST??''))throw Error('Use only a loopback Firestore Emulator for demo-bhcs-leave.');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const f=require('firebase/firestore');
const admin=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {makeFormalRequestHandler}=require('../../leave-functions/formal-request.cjs');
const baseCommit='b0625eb523ae8f24d95299784aad8da36f651c59';
const read=path=>baseline?execFileSync('git',['show',baseCommit+':'+path],{encoding:'utf8'}):fs.readFileSync(path,'utf8');
const owner='synthetic-staff-b',other='synthetic-other-b',trial='synthetic-trial-b',manager='synthetic-manager-b',empNo='WORK-SYNTH-B',label='合成跨月';
const dates=['2026-11-30','2026-12-01'];
const origin='https://staff.demo.invalid';
const photo=Uint8Array.from([255,216,255,224,0,2,255,217]);
const claims={journalBinding:1,journalUntil:Date.now()+600000,firebase:{sign_in_provider:'custom',identities:{}}};
const membership=(employeeId,employeeLabel,formalPayroll=true)=>({active:true,role:'staff',employeeId,label:employeeLabel,formalPayroll,payrollMatch:'empNo',formalProofOnline:true,journalBindingVersion:1});

function payrollHarness(){
 const source=read('index.html').split('<script>')[1].split('</script>')[0];
 const els=new Map(),node=()=>({value:'',options:[],appendChild(x){this.options.push(x);},addEventListener(){},style:{}});
 const get=id=>els.get(id)??(els.set(id,node()),els.get(id));
 const ctx=vm.createContext({document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll:()=>[]},window:{addEventListener(){}},Intl,console,setTimeout,clearTimeout});
 const r=s=>vm.runInContext(s,ctx);r(source.slice(0,source.indexOf('function bootUI()')));
 get('pYear').value=2026;
 r(`
  const e={id:'w',name:'合成跨月',empNo:'WORK-SYNTH-B',payType:'monthly',base:36000,brkMin:30,brkAfter:4,hire:'2024-01-01',sched:defaultSched()};
  for(let i=1;i<6;i++)e.sched['d'+i]={type:'work',start:'13:30',end:'22:00',breakM:30};
  state.employees=[e];localDB.ready=true;sec.key={};sec.locked=false;
  dataOp=fn=>Promise.resolve().then(()=>fn(dataEpoch));let writes=0;
  replaceLocalState=async next=>{validateState(next);state=JSON.parse(JSON.stringify(next));writes++;};
  savedOK=schedulePush=renderActive=()=>{};
 `);
 return {
  async apply(row,id){get('pMonth').value=+row.date.slice(5,7);return r('leavePortalApply('+JSON.stringify(row)+','+JSON.stringify(id)+')');},
  count:()=>r('writes')
 };
}

async function listener(handler){
 const server=http.createServer(async(req,res)=>{
  let input='';
  for await(const chunk of req)input+=chunk;
  req.get=name=>req.headers[name];
  req.body=input?JSON.parse(input):{};
  res.set=(name,value)=>{res.setHeader(name,value);return res;};
  res.status=code=>{res.statusCode=code;return res;};
  res.json=body=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));};
  try{await handler(req,res);}catch(err){console.error(err);res.status(500).end();}
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return {server,url:'http://127.0.0.1:'+server.address().port+'/submitFormalLeave'};
}

async function main(){
 const env=await initializeTestEnvironment({projectId,firestore:{rules:read('leave-backend/firestore.rules')}});
 const app=admin.initializeApp({projectId},'formal-request-emulator');
 const db=getFirestore(app),m=env.authenticatedContext(manager).firestore();
 const staff=uid=>env.authenticatedContext(uid,claims).firestore();
 const req=(client,id)=>f.doc(client,'leaveRequests',id);
 const rows=()=>f.getDocs(f.query(f.collection(m,'leaveRequests'),f.limit(200))).then(x=>x.docs);
 const payload=(date,o=owner,e=empNo,l=label,formal=true)=>({
  owner:o,employeeId:e,employeeLabel:l,date,type:'annual',minutes:0,start:'',end:'',status:'pending',createdAt:f.serverTimestamp(),proofRequired:false,
  ...(formal?{scope:'production',payrollMatch:'empNo',proofOnline:true}:{})
 });
 let server;
 const clearAndSeed=async()=>{
  await env.clearFirestore();
  await db.collection('leaveMembers').doc(owner).set(membership(empNo,label));
  await db.collection('leaveMembers').doc(other).set(membership('WORK-SYNTH-X','合成他人'));
  await db.collection('leaveMembers').doc(trial).set(membership('TRIAL-ONLY-B','合成試用',false));
  await db.collection('leaveMembers').doc(manager).set({active:true,role:'manager'});
 };
 async function verifyImports(expectedDocs){
  const docs=await rows(),payroll=payrollHarness(); assert.equal(docs.length,expectedDocs);
  for(const d of docs){
   const row=d.data();
   await f.updateDoc(req(m,d.id),{status:'approved',reviewBy:manager,reviewAt:f.serverTimestamp()});
   const result=await payroll.apply({...row,status:'approved'},d.id);
   if(!result.ok)assert.match(result.error,/同日/);
  }
  assert.equal(payroll.count(),2);
  console.log((baseline?'BASELINE':'CANDIDATE')+' Firestore Emulator: '+docs.length+' request documents; actual payroll import: '+payroll.count()+' entries (one per day).');
 }
 try{
  await clearAndSeed();
  if(baseline){
   for(let attempt=0;attempt<2;attempt++){
    // The old staff portal generates fresh document references after a reload.
    const client=staff(owner),batch=f.writeBatch(client);
    for(const date of dates)batch.set(f.doc(f.collection(client,'leaveRequests')),payload(date));
    await batch.commit();
   }
   await verifyImports(4);
   return;
  }
  const decoded=(uid,extra)=>({uid,...claims,...extra});
  const testTokens=new Map([
   ['synthetic.staff.token',decoded(owner)],['synthetic.other.token',decoded(other)],['synthetic.trial.token',decoded(trial)],
   ['synthetic.old.token',decoded(owner,{journalUntil:Date.now()-500})]
  ]);
  const local=await listener(makeFormalRequestHandler({
   db,allowedOrigin:origin,enabled:()=>true,serverTimestamp:()=>FieldValue.serverTimestamp(),verifyToken:async token=>{
    if(!testTokens.has(token))throw Error('Synthetic authentication rejected');
    return testTokens.get(token);
   }
  }));
  server=local.server;
  const {submitFormalLeave}=await import('../../leave-public/formal-submit.mjs');
  const submit=(days=dates,{token='synthetic.staff.token',bytes,httpOverride}={})=>submitFormalLeave({
   endpoint:local.url,user:{getIdToken:async()=>token},dates:days,type:'annual',start:'',end:'',bytes,
   http:(url,opts)=>(httpOverride||fetch)(url,{...opts,headers:{...opts.headers,Origin:origin}})
  });
  const dup=/這一天已有申請，請查看進度/;
  await assert.rejects(submit(dates,{httpOverride:async()=>{throw Error('Synthetic offline');}}),/未能確認/);
  assert.equal((await rows()).length,0);
  await submit();
  assert.equal((await rows()).length,2);
  console.log('PASS missing first write: retry successfully creates only two cross-month requests.');

  await clearAndSeed();
  // Commit on the emulator but intentionally lose the response, then use the client helper with a fresh user object.
  await assert.rejects(submit(dates,{httpOverride:async(url,options)=>{
   const result=await fetch(url,options);assert.equal(result.status,201);throw Error('Synthetic lost response');
  }}),/未能確認/);
  await assert.rejects(submit(),dup);
  await verifyImports(2);
  await assert.rejects(submit(),dup);
  console.log('PASS committed first write: refreshed retry refuses duplicates before and after approval.');

  await clearAndSeed();
  await submit(dates.slice(0,1));
  await assert.rejects(submit(dates,{bytes:photo}),dup);
  assert.equal((await rows()).length,1);
  assert.equal((await db.collection('leaveProof').get()).size,0);
  await submit(dates.slice(1),{bytes:photo});
  assert.equal((await rows()).length,2);
  assert.equal((await db.collection('leaveProof').get()).size,1);
  console.log('PASS mixed-date conflict: no extra request or orphan attachment; the non-conflicting date can be filed alone.');

  await clearAndSeed();
  await submit();
  const old=Object.fromEntries((await rows()).map(x=>[x.data().date,x.id]));
  const reviewer=status=>({status,reviewBy:manager,reviewAt:f.serverTimestamp(),proofRequired:true});
  await f.updateDoc(req(m,old[dates[0]]),reviewer('needsProof'));
  await assert.rejects(submit(dates.slice(0,1)),dup);
  await f.updateDoc(req(m,old[dates[0]]),reviewer('rejected'));
  await f.updateDoc(req(staff(owner),old[dates[1]]),{status:'withdrawn',withdrawnAt:f.serverTimestamp()});
  await submit();
  assert.equal((await rows()).length,4);
  console.log('PASS pending / needsProof / approved block; rejected and withdrawn allow new submissions.');

  await clearAndSeed();
  // Legacy records exist without guards; no historical write, migration or attendance import is needed to detect them.
  const legacy=db.collection('leaveRequests').doc('L'.repeat(20));
  await legacy.set({...payload(dates[0]),createdAt:FieldValue.serverTimestamp()});
  const before=(await legacy.get()).data().createdAt.toMillis();
  await assert.rejects(submit(dates.slice(0,1)),dup);
  assert.equal((await legacy.get()).data().createdAt.toMillis(),before);
  assert.equal((await db.collection('leaveFormalGuards').doc(owner).collection('dates').get()).size,0);
  assert.equal((await rows()).length,1);
  await submit(dates.slice(0,1),{token:'synthetic.other.token'});
  await assertFails(f.getDoc(req(staff(other),legacy.id)));
  const trialDb=staff(trial);
  for(let i=0;i<2;i++)await f.addDoc(f.collection(trialDb,'leaveRequests'),payload(dates[0],trial,'TRIAL-ONLY-B','合成試用',false));
  await assert.rejects(submit(dates,{token:'synthetic.trial.token'}),/權限/);
  await assert.rejects(submit(dates,{token:'synthetic.old.token'}),/權限/);
  await assertFails(f.addDoc(f.collection(staff(owner),'leaveRequests'),payload(dates[1])));
  await assertFails(f.getDoc(f.doc(staff(owner),'leaveFormalGuards',owner,'dates',dates[0])));
  console.log('PASS legacy reads, independent employee, trial path, expired lease, and production-submit-only rules.');

  await clearAndSeed();
  const concurrent=await Promise.allSettled([submit(dates),submit(dates)]);
  assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
  assert.match(concurrent.find(x=>x.status==='rejected').reason.message,dup);
  assert.equal((await rows()).length,2);
  console.log('PASS overlapping concurrent requests create only one pair.');
 }finally{
  if(server)await new Promise(done=>server.close(done));
  await env.cleanup();
  await db.terminate();
  await admin.deleteApp(app);
 }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
