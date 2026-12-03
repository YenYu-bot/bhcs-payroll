'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8'),src=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>nodes.get(id)??(nodes.set(id,{value:'',style:{},appendChild(){},classList:{add(){},remove(){}},addEventListener(){}}),nodes.get(id));
const c={document:{createElement:()=>({}),getElementById:get,addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,Intl,setTimeout,clearTimeout,setInterval,clearInterval,TextEncoder,TextDecoder};
vm.createContext(c);vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),c);
get('pYear').value='2026';get('pMonth').value='11';
const v=s=>vm.runInContext(s,c),j=s=>JSON.parse(v('JSON.stringify('+s+')'));
v(`
const ym='2026-11';
function teacher(shift){
 const sched=defaultSched();
 for(let i=1;i<=5;i++)sched['d'+i]={type:'work',start:'09:00',end:shift===6.5?'16:00':shift===7.5?'17:00':'17:30'};
 return {id:'syn',name:'測試老師',hire:'2025-01-01',payType:'monthly',base:35000,perfect:1000,voidPersonal:false,sickPolicy:'none',sched,brkMin:30,brkAfter:4};
}
const day=(date,status,hours,more={})=>({date,wk:wkOf(date),kind:'work',status,hours,...more});
function runExample(shift,days,att={},prior=null){
 const e=teacher(shift),r={...blankRec(),days};
 Object.assign(r.att,att);
 state.employees=[e];state.months={[ym]:{syn:r}};
 if(prior)Object.assign(state.months,prior);
 return compute(e,ym);
}
const amounts=c=>Object.fromEntries(c.deducts);
`);
for(const shift of [6.5,7.5,8]){
 const r=j(`runExample(${shift},[day('2026-11-02','personal',${shift}),day('2026-11-03','menstrual',${shift}),day('2026-11-27','sick',3.55)])`);
 const d=Object.fromEntries(r.deducts);
 assert.equal(d['事假扣薪'],1200);assert.equal(d['生理假扣薪'],600);
 assert.equal(d['病假扣薪'],Math.floor(1200*3.55/shift/2));
 assert.deepEqual([r.leave.personal,r.leave.personalHours,r.leave.men,r.leave.menHours],[1,shift,1,shift]);
 assert.match(j('attSum(compute(emp("syn"),ym)).personal'),/^1 天/);
 assert.match(j('attSum(compute(emp("syn"),ym)).sick'),/生理假 1 天/);
}
assert.equal(v(`amounts(runExample(6.5,[day('2026-11-02','personal',3)]))['事假扣薪']`),450);
assert.equal(v(`amounts(runExample(6.5,[],{personal:6.5}))['事假扣薪']`),975);
assert.equal(v(`amounts(runExample(6.5,[day('2026-11-02','personal',6.5,{punches:1,in:'09:00'})]))['事假扣薪']`),975);
assert.equal(v(`amounts(runExample(6.5,[day('2026-11-02','carePersonal',6.5)]))['事假扣薪']`),1200);
assert.equal(v(`amounts(runExample(6.5,[day('2026-11-02','menstrual',3)]))['生理假扣薪']`),225);
assert.equal(v(`runExample(6.5,[day('2026-11-02','menstrual',3)]).settlementBlocked`),true);
assert.equal(v(`amounts(runExample(6.5,[day('2026-11-02','menstrual',6.5)],{},{
  '2026-08':{syn:{...blankRec(),days:[day('2026-08-03','menstrual',6.5)]}},
  '2026-09':{syn:{...blankRec(),days:[day('2026-09-01','menstrual',6.5)]}},
  '2026-10':{syn:{...blankRec(),days:[day('2026-10-01','menstrual',6.5)]}}
}))['生理假扣薪']`),600);
assert.equal(v(`compute(emp('syn'),ym).leave.sickYear`),1);
for(const shift of [6.5,7.5,8]){
  const result=j(`runExample(${shift},[day('2026-11-02','annual',null),day('2026-11-03','family',${shift}),day('2026-11-04','protectedSick',${shift}),day('2026-11-05','paidLeave',${shift})])`);
  assert.deepEqual([result.leave.annualDayUnits,result.leave.family,result.leave.protectedSick,result.leave.paid],[1,1,1,1]);
  assert.deepEqual(result.annualWholeDates,['2026-11-02']);
  assert.match(v("slipAttendanceTables(compute(emp('syn'),ym))"),/<td>2026-11-02<\/td><td>特休<\/td><td>1 天/);
}
const partialAnnual=j("runExample(6.5,[day('2026-11-02','annual',3)])");
assert.equal(partialAnnual.leave.annualDayUnits,3/8);
assert.deepEqual(partialAnnual.annualWholeDates,[]);
v(`runExample(6.5,[day('2026-11-02','annual',6.5)]);const aFrozen=mrec('syn',ym);aFrozen.snapshot=compute(emp('syn'),ym);aFrozen.confirmed=true;emp('syn').sched.d1.end='17:30'`);
assert.equal(v(`usageItems(emp('syn'),refXFor(emp('syn'),ym)).find(x=>x.kind==='annual').days`),1,'later schedule edits cannot change frozen day accounting');
v(`delete aFrozen.snapshot.annualWholeDates`);
assert.equal(v(`usageItems(emp('syn'),refXFor(emp('syn'),ym)).find(x=>x.kind==='annual').days`),6.5/8,'legacy snapshots not rewritten');

v(`mrec('syn',ym).confirmed=true;mrec('syn',ym).snapshot={net:36435,leave:{personal:0.81,men:0.81},deducts:[['事假扣薪',975],['生理假扣薪',488]]}`);
assert.deepEqual(j(`[compute(emp('syn'),ym).net,amounts(compute(emp('syn'),ym))]`),[36435,{'事假扣薪':975,'生理假扣薪':488}]);
console.log('PASS full verified 6.5 / 7.5 / 8 hour shifts, ordinary sick unchanged, exact source hours, partial/undated/protected cases, fourth menstrual day and confirmed snapshot unchanged');
