'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const src=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>nodes.get(id)||nodes.set(id,{value:'',style:{},innerHTML:'',classList:{add(){},remove(){}},addEventListener(){},appendChild(){},querySelector(){return null;}}).get(id);
let approve=true,dialog='';
const c=vm.createContext({prompt:()=>'合成測試更正',confirm:message=>{dialog=message;return approve;},document:{getElementById:get,createElement:()=>get('created'),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(){}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,Intl,location:{origin:'http://127.0.0.1'}});
vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),c);
const run=s=>vm.runInContext(s,c),json=s=>JSON.parse(run('JSON.stringify('+s+')'));
get('pYear').value='2026';get('pMonth').value='11';
run(`
localDB.ready=true;let writes=0;
save=()=>writes++;addLog=toast=()=>{};
const e={id:'synthetic',name:'合成測試',payType:'monthly',base:36000,perfect:0,hire:'2024-01-01',sched:defaultSched(),leaveSystem:'anniv'};
state.employees=[e];state.settings.absUnit=30;
e.sched.d3={type:'work',start:'09:00',end:'17:00'};
const date='2026-11-04',r=mrec(e.id);
r.lateEvents=[{date,late:10,early:81}];
openAbs(false,'annual');
`);
assert.match(get('absBody').innerHTML,/若請假計 91 分鐘/);
run("setAbs(e.id,'part',date,-1,'personal',180)"); // Never trust a caller-supplied minute count.
assert.deepEqual(json('[r.absChoice[date],Math.round(dayAgg(e,r).leaveH.personal*60),lateRaw(e,r).totalMin,writes]'),[{type:'personal',hours:91/60,min:91},91,0,1]);
assert.match(get('absBody').innerHTML,/>91 分鐘</);
assert.equal(run("computeLive(e,'2026-11',r).deducts.find(row=>row[0]==='事假扣薪')?.[1]"),227);
run("r.absChoice[date]={type:'annual',hours:2,min:91};openAbs(false,'annual')");
assert.match(get('absBody').innerHTML,/>91 分鐘</);
assert.deepEqual(json("[(dayAgg(e,r).annualItems[0].hours*60),leaveDeskEntries(e.id)[0].hours*60,writes]"),[91,91,1]);
run("r.absChoice[date]={type:'sick',hours:2,min:91}");
assert.equal(run('monthLeave(e,r).sick*60'),91);
run("r.absChoice[date]={type:'menstrual',hours:2,min:91}");
assert.equal(run("menstrualAllocation(e,'2026-11',r).dates[0].hours*60"),91);
run("r.confirmed=true;r.snapshot={net:12345};openAbs(false,'annual');setAbs(e.id,'part',date,-1,'personal')");
assert.equal(run('dayAgg(e,r).leaveH.menstrual*60'),120);
assert.equal(run("compute(e,'2026-11').net"),12345);
assert.equal(run('writes'),1);
run("r.confirmed=false;delete r.absChoice[date];r.lateEvents=[{date,late:0,early:88}];setAbs(e.id,'part',date,-1,'annual')");
assert.equal(run('r.absChoice[date].hours*60'),88);
run("r.lateEvents=[{date,late:0,early:112}];setAbs(e.id,'part',date,-1,'annual')");
assert.equal(run('r.absChoice[date].hours*60'),112);
const before=run('writes');run("r.lateEvents=[];setAbs(e.id,'part',date,-1,'personal')");assert.equal(run('writes'),before);
assert.doesNotMatch(html,/id="absUnit"/);
console.log('PASS actual absence minutes: 88/91/112, legacy drafts, pay and balances, no duplicate lateness, frozen snapshots.');

run("r.absChoice={};r.lateEvents=[{date,late:0,early:0}];openAbs(false,'annual')");
assert.equal(run("absenceItems(e,r).length"),0);
for(const minutes of [1,15,59,60,61]){
  run(`r.absChoice={};r.lateEvents=[{date,late:${minutes},early:0}];openAbs(false,'annual')`);
  assert.equal(run("absenceItems(e,r)[0].needsManual"),false);
  assert.match(get('absBody').innerHTML,/>核定特休</);
  run("setAbs(e.id,'part',date,-1,'annual')");
  assert.equal(run("r.absChoice[date].min"),minutes);
  assert.equal(run("lateRaw(e,r).totalMin"),0);
}
run("r.absChoice={}");
run("r.lateEvents=[{date,late:59,early:61}];openAbs(false,'annual')");
assert.match(get('absBody').innerHTML,/>核定特休</);
approve=false;
run("setAbs(e.id,'part',date,-1,'annual')");
assert.match(dialog,/120 分鐘.*本人已同意.*不需另送假單/);
assert.equal(run("r.absChoice[date]"),undefined);
approve=true;
run("setAbs(e.id,'part',date,-1,'annual')");
assert.equal(run("dayAgg(e,r).leaveH.annual*60"),120);
assert.equal(run("absencePendingManual(e,r).length"),0);
run("r.lateEvents=[{date,late:0,early:121}];openAbs()");
assert.match(get('absBody').innerHTML,/待人工審批/);
assert.equal(run("dayAgg(e,r).leaveH.annual*60"),0); // Old quick approval cannot consume leave.
assert.equal(run("lateRaw(e,r).totalMin"),0); // No fallback to late deductions while pending.
assert.match(run("payrollBlockReason(computeLive(e,'2026-11',r))"),/121 分鐘.*尚未完成逐日人工審批/);
assert.equal(run("setConfirm(e.id,true)"),false);
run("setAbs(e.id,'part',date,-1,'personal')");
assert.equal(run("r.absChoice[date].type"),'annual');
approve=false;
run("reviewAbs(e.id,'part',date,-1,'personal')");
assert.equal(run("absencePendingManual(e,r).length"),1);
approve=true;
run("reviewAbs(e.id,'part',date,-1,'personal')");
assert.equal(run("Math.round(dayAgg(e,r).leaveH.personal*60)"),121);
assert.equal(run("absencePendingManual(e,r).length"),0);
run("r.lateEvents=[{date,late:1,early:120}]"); // Same total, different punches require reapproval.
assert.equal(run("absencePendingManual(e,r).length"),1);
run("r.absChoice={};r.lateEvents=[{date,late:0,early:120}];e.priorUsed=10;e.priorAsOf='2026-10-01'");
run("setAbs(e.id,'part',date,-1,'annual')");
assert.equal(run("r.absChoice[date]"),undefined);
assert.equal(run("dayAgg(e,r).leaveH.personal"),0);
console.log('PASS approval routing: 1/60/120/121 boundaries, affirmative consent, available leave, confirmed payroll gate, evidence changes.');

run("r.lateEvents=[{date:'2026-11-04',late:91,early:0},{date:'2026-11-05',late:121,early:0}];openAbs()");
assert.match(get('absBody').innerHTML,/共 121 分/);
assert.doesNotMatch(get('absBody').innerHTML,/共 91 分/);
run("openAbs(false,'annual');absBtnText()");
assert.match(get('absBody').innerHTML,/>核定特休</);
assert.doesNotMatch(get('absBody').innerHTML,/<select|共 121 分/);
assert.match(get('absAnnualBtn').textContent,/1 筆待處理/);
assert.match(get('absBtn').textContent,/1 筆待處理/);
run(`
r.absChoice={};e.priorUsed=0;
e.sched.d4={type:'work',start:'09:00',end:'17:00'};
e.sched.d5={type:'work',start:'09:00',end:'17:00'};
r.lateEvents=[{date,late:5,early:0},{date:'2026-11-05',late:120},{date:'2026-11-06',early:121}];
const ex={...e,id:'excluded'},locked={...e,id:'locked'},short={...e,id:'short',priorUsed:10,priorAsOf:'2026-10-01'};
state.employees.push(ex,locked,short);
mrec(ex.id).lateEvents=[{date,late:30}];mrec(ex.id).quickAnnualExcluded=true;
mrec(locked.id).lateEvents=[{date,late:30}];mrec(locked.id).confirmed=true;mrec(locked.id).snapshot={net:12345};
mrec(short.id).lateEvents=[{date,late:30}];
`);
approve=false;run("quickAnnualBatch()");assert.equal(run("Object.keys(r.absChoice).length"),0);
approve=true;run("quickAnnualBatch();quickAnnualBatch()");
assert.deepEqual(json("Object.values(r.absChoice).map(x=>x.min)"),[5,120]);
assert.equal(run("Object.keys(mrec(ex.id).absChoice).length+Object.keys(mrec(locked.id).absChoice).length+Object.keys(mrec(short.id).absChoice).length"),0);
assert.equal(run("compute(locked,'2026-11').net"),12345);
run("r.lateEvents[0].late=6");
assert.equal(run("staleBatchAnnualDates(e,r,'2026-11')[0]"),'2026-11-04');
assert.equal(run("dayAgg(e,r).leaveH.annual*60"),120);
assert.match(run("payrollBlockReason(compute(e,'2026-11'))"),/批次抵充已失效/);
run("clearStaleBatchAnnual(e.id,date);quickAnnualBatch()");
assert.equal(run("r.absChoice[date].min"),6);
run("quickAnnualExcluded(e.id,true);quickAnnualBatch()");
assert.equal(run("Object.keys(r.absChoice).length"),0);
console.log('PASS batch: draft-only, no rounding, idempotent, insufficient balance and opt-out skip; stale data blocks and can be reversed.');
// Cross-month reserve: recorded leave takes priority over an earlier new batch.
run(`
state.employees=[e];e.priorUsed=10-60/(60*HPD);e.lateePolicy='deduct';
r.quickAnnualExcluded=false;r.absChoice={};
r.lateEvents=[{date,late:45}];
const dec=mrec(e.id,'2026-12');dec.annualEvents=[{date:'2026-12-20',hours:0.5}];
quickAnnualBatch();
`);
assert.equal(run("Object.keys(r.absChoice).length"),0);
assert.equal(run("Math.round(leaveStatus(e,refXFor(e,'2026-12')).periods.at(-1).remaining*HPD*60)"),30);
assert.equal(run("leaveStatus(e,refXFor(e,'2026-12')).partialShort['2026-12']"),undefined);
run("r.lateEvents=[{date,late:30}];quickAnnualBatch()");
assert.equal(run("r.absChoice[date].min"),30);
assert.equal(run("Math.round(leaveStatus(e,refXFor(e,'2026-12')).periods.at(-1).remaining*HPD*60)"),0);
// December earns a new independent grant, so November need not reserve it.
run("r.absChoice={};e.hire='2024-12-01';e.priorUsed=7-60/(60*HPD);r.lateEvents=[{date,late:45}];dec.confirmed=true;dec.snapshot={net:12345};quickAnnualBatch()");
assert.equal(run("r.absChoice[date].min"),45);
assert.equal(run("leaveStatus(e,refXFor(e,'2026-12')).partialShort['2026-12']"),undefined);
assert.equal(run("compute(e,'2026-12').net"),12345);
console.log('PASS batch: booked leave retained across months, exact fit allowed, and anniversary/new grants and confirmed snapshots preserved.');

run(`
const pt={id:'synthetic-hourly',name:'合成計時',rate:200,payType:'hourly',hire:'2024-01-01',sched:defaultSched(),leaveSystem:'anniv',hourBasis:'sched',lateePolicy:'annualOffset',lateFallback:'deduct'};
state.employees=[pt];const prc=mrec(pt.id),dts=[3,4,7,10,11,14,21,24,25].map(n=>'2026-11-'+String(n).padStart(2,'0'));
prc.days=dts.map((date,i)=>({date,wk:wkOf(date),kind:'work',status:'work',wh:[202,209,187,206,206,188,196,204,206][i],punches:2}));
prc.lateEvents=[10,8,0,8,7,0,0,9,7].map((early,i)=>({date:dts[i],early})).filter(x=>x.early);
const ptResult=()=>{const q=computeLive(pt,curYM(),prc);return [val(q.earnings,'工時工資'),val(q.earnings,'假日/特休照給'),q.late.totalMin,q.late.deduct,q.leave.annualH,q.annualLeft];};
const baselinePt=ptResult();
quickAnnualBatch();setAbs(pt.id,'part',dts[0],-1,'annual');
`);
assert.deepEqual(json('Object.keys(prc.absChoice)'),[]);
assert.deepEqual(json('baselinePt.slice(0,5)'),[6013,0,49,0,0]);
run("for(const x of prc.lateEvents)prc.absChoice[x.date]={type:'annual',hours:x.early/60,min:x.early,batchAnnual:curYM()};const legacyPts=JSON.stringify(prc.absChoice)");
assert.deepEqual(json('ptResult()'),json('baselinePt'),'already entered draft batch no longer adds 163 or uses annual leave');
assert.equal(run("JSON.stringify(prc.absChoice)"),run('legacyPts'),'historical draft evidence remains stored');
run("prc.annualEvents=[{date:'2026-11-26',hours:.5}]");
assert.deepEqual(json('ptResult().slice(0,5)'),[6013,100,49,0,.5],'separately recorded paid annual leave is retained');
run("prc.lateEvents.push({date:'2026-11-27',late:121});reviewAbs(pt.id,'part','2026-11-27',-1,'annual')");
assert.equal(run("absencePendingManual(pt,prc).length"),1);
run("reviewAbs(pt.id,'part','2026-11-27',-1,'late')");
assert.equal(run("absencePendingManual(pt,prc).length"),0);
run("prc.confirmed=true;prc.snapshot={gross:6176,net:5899}");
assert.equal(run("compute(pt).net"),5899);
console.log('PASS hourly works from punch minutes, with no absence-to-annual offset or double wage deduction; approved leave and locked slip retained.');
run(`
const checkPunchPreset=(basis,minutes)=>{
  pt.hourBasis=basis;
  const fresh=blankRec(),date='2026-11-03';
  pt.sched.d2={type:'work',start:'09:00',end:'16:00'};
  fresh.days=[{date,wk:wkOf(date),kind:'work',status:'work',in:'09:00',out:'15:11',wh:minutes,punches:2}];
  fresh.lateEvents=[{date,early:49}];
  state.months[curYM()][pt.id]=fresh;
  const p=computeLive(pt,curYM(),fresh);
  return [val(p.earnings,'工時工資'),p.late.deduct,p.leavePayrollBlocks.some(x=>x.includes('計時出勤'))];
};
`);
for(const preset of ['punch','sched']){
  assert.deepEqual(json(`checkPunchPreset('${preset}',371)`),[1237,0,false]);
  assert.deepEqual(json(`checkPunchPreset('${preset}',0)`),[0,0,true]);
}
console.log('PASS both saved hourly presets use verified work minutes and block unverified hours.');

run(`
pt.hourBasis='punch';det={id:pt.id,kind:'day'};renderDet=()=>{};
const splitDate='2026-11-03',splitRec=blankRec();
state.months[curYM()][pt.id]=splitRec;
const splitDay={date:splitDate,wk:wkOf(splitDate),kind:'work',status:'work',in:'09:00',out:'17:00',wh:360,punches:4,hours:null};
splitRec.days=[splitDay];
const splitCompute=()=>computeLive(pt,curYM(),splitRec);
`);
assert.equal(run("val(splitCompute().earnings,'工時工資')"),1200);
run("editDet(0,'out','16:55')");
assert.equal(run("splitDay.wh"),360,'do not replace imported minutes with the outer punch span');
assert.match(run("payrollBlockReason(splitCompute())"),/多段打卡已修改.*淨「計入時數」/);
assert.equal(run('setConfirm(pt.id,true)'),false);
run("editDet(0,'hours',355/60)");
assert.equal(run("val(splitCompute().earnings,'工時工資')"),1183);
assert.doesNotMatch(run("payrollBlockReason(splitCompute())"),/多段打卡已修改/);
run("editDet(0,'out','16:50')");
assert.equal(run('splitDay.hours'),null,'new punch edit invalidates previous net-hour confirmation');
assert.equal(run('setConfirm(pt.id,true)'),false);
run("splitDay.wh=475;splitDay.out='16:55'");
assert.equal(run("val(splitCompute().earnings,'工時工資')"),0,'legacy edited split with no verified net cannot count the gap');
run("splitRec.confirmed=true;splitRec.snapshot={net:1583};editDet(0,'hours',355/60)");
assert.equal(run("compute(pt).net"),1583);
assert.equal(run('splitDay.hours'),null,'locked time evidence remains unchanged');
console.log('PASS split-shift punch edits need verified net work minutes; 360/355-minute wages and locked history preserved.');
