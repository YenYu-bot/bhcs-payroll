'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const src=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>nodes.get(id)||nodes.set(id,{value:'',style:{},innerHTML:'',classList:{add(){},remove(){}},addEventListener(){},appendChild(){},querySelector(){return null;}}).get(id);
let approve=true,dialog='';
const c=vm.createContext({confirm:message=>{dialog=message;return approve;},document:{getElementById:get,createElement:()=>get('created'),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(){}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,Intl,location:{origin:'http://127.0.0.1'}});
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
assert.equal(run("computeLive(e,'2026-11',r).deducts.find(row=>row[0]==='事假扣薪')?.[1]"),228);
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
assert.match(dialog,/120 分鐘.*本人已申請/);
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
