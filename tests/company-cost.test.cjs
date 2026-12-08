const assert=require('node:assert/strict');
const H=require('../payroll-reports/history.js');
global.BhcsInsuranceHistory=require('../payroll-reports/insurance-history.js');
const premium=(kind,labor)=>({kind,labor,employment:0,accident:0,health:0,basis:{labor:36000}});
const row=(gross,pensionEr,employerPremium)=>({confirmed:true,snapshot:{gross,totalDed:1200,net:gross-1200,pensionEr},employerPremium});
const state={employees:[{id:'a',name:'甲'},{id:'b',name:'乙'},{id:'c',name:'丙'}],months:{
  '2026-10':{a:row(35000,2100,premium('actual',2000)),b:{confirmed:false,snapshot:{gross:999999}}},
  '2026-11':{a:row(36000,2160,premium('estimate',2100)),b:row(10000,undefined,null),c:{confirmed:false}},
  '2026-12':{a:{confirmed:false}},
  '2025-01':{a:row(99000,1,null)}
}};
const archive=new Map([['2026-10',H.archivedSummary({people:[
  {id:'a',name:'舊甲',record:row(99999,999,premium('actual',1000))},
  {id:'b',name:'乙',record:row(5000,300,null)}
]})]]);
const before=JSON.stringify(state);
const annual=H.annual(state,'2026',archive);
const company=H.companyCost(state,'2026',annual);
assert.equal(company.cost,94660);
assert.deepEqual([company.gross,company.pension,company.actualTotal,company.estimatedTotal],[86000,4560,2000,2100]);
assert.deepEqual([company.people,company.count,company.drafts,company.coverage,company.archive,company.missing,company.pensionCount,company.status],[2,4,2,2,1,2,3,'missing']);
assert.deepEqual(company.next,{id:'b',ym:'2026-11'});
assert.deepEqual(company.months.map(m=>[m.ym,m.cost,m.status]),[['2026-12',null,'empty'],['2026-11',50260,'missing'],['2026-10',44400,'missing']]);
assert.equal(H.companyCost(state,'2026',annual,'2025-01'),null);
assert.equal(H.companyCost(state,'2026',annual,'2026-11').cost,50260);
assert.equal(JSON.stringify(state),before);
const noGap={months:{'2026-10':{a:row(20000,1200,premium('actual',1000))},'2026-11':{a:row(20000,1200,premium('estimate',1100))}}};
const report=H.annual(noGap,'2026');
assert.equal(H.companyCost(noGap,'2026',report).status,'estimate');
assert.equal(H.companyCost(noGap,'2026',report,'2026-10').status,'actual');
const stale={months:{'2026-11':{a:{...row(20000,1200,premium('estimate',1100)),employerEnrollment:{labor:45000}}}}};
assert.equal(H.companyCost(stale,'2026',H.annual(stale,'2026')).cost,21200);
assert.equal(H.companyCost(stale,'2026',H.annual(stale,'2026')).missing,1);
console.log('PASS company cost: gross, archive deduplication, month filter, drafts, missing and stale premiums');
const coveredState={months:{'2026-11':{a:row(36000,2160,premium('actual',4574))}}};
const expected=new Map([['2026-11',['a','b']]]);
const missing=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026'),'2026-11',expected);
assert.deepEqual([missing.cost,missing.count,missing.drafts,missing.status,missing.pendingMonth,missing.rosterKnown],[42734,1,1,'missing','2026-11',true]);
const withOld=new Map([['2026-11',H.archivedSummary({people:[{id:'b',record:row(34000,2040,premium('actual',4000))}]})]]);
const both=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',withOld),'2026-11',expected);
assert.deepEqual([both.count,both.drafts,both.status,both.pendingMonth],[2,0,'actual',null]);
const archiveOnly=H.companyCost({},'2026',H.annual({},'2026',withOld),'2026-11');
assert.equal(archiveOnly.rosterKnown,false);
console.log('PASS uncreated payroll, approved archive coverage, and archive-only scope');
