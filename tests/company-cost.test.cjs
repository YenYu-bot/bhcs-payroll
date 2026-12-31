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
// Scope is explicit monthly workbench roster; archived former employees outside the
// roster still contribute historic costs, never inflate the coverage denominator.
const coveredState={months:{'2026-11':{a:row(36000,2160,premium('actual',4574))}}};
const known=new Map([['2026-11',['a','b','b']]]);
const archC=H.archivedSummary({people:[{id:'c',name:'封存丙',record:row(10000,600,premium('actual',4000))}]});
const archB=H.archivedSummary({people:[{id:'b',name:'封存乙',record:row(34000,2040,premium('actual',2000))}]});
const selected=new Map([['2026-11',archC]]);
const immutable=JSON.stringify(coveredState);
const r=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',selected),'2026-11',known);
assert.deepEqual([r.cost,r.count,r.drafts,r.status,r.expectedCount,r.confirmedExpected,r.outsideRoster,r.pendingMonth,r.rosterKnown],
  [57334,2,1,'missing',2,1,1,'2026-11',true]);
selected.set('2026-11',[...archB,...archC]);
const both=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',selected),'2026-11',known);
assert.deepEqual([both.cost,both.count,both.drafts,both.status,both.expectedCount,both.confirmedExpected,both.outsideRoster,both.pendingMonth],
  [95374,3,0,'actual',2,2,1,null]);
// The report's denominator reflects the workbench roster, not mutable historical
// archive cost. Removing B from the current workbench roster preserves both archives.
const priorArchive=JSON.stringify([...selected]);
const departed=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',selected),'2026-11',new Map([['2026-11',['a']]]));
assert.deepEqual([departed.cost,departed.count,departed.drafts,departed.expectedCount,departed.confirmedExpected,departed.outsideRoster,departed.pendingMonth],
  [95374,3,0,1,1,2,null]);
assert.equal(JSON.stringify([...selected]),priorArchive);
assert.equal(JSON.stringify(coveredState),immutable);
const archiveOnly=H.companyCost({},'2026',H.annual({},'2026',selected),'2026-11');
assert.deepEqual([archiveOnly.rosterKnown,archiveOnly.expectedCount,archiveOnly.confirmedExpected,archiveOnly.outsideRoster,archiveOnly.unknownRoster],
  [false,0,0,0,2]);
selected.set('2026-10',archC);
const mixed=H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',selected),'',known);
assert.deepEqual([mixed.count,mixed.expectedCount,mixed.confirmedExpected,mixed.outsideRoster,mixed.unknownRoster,mixed.rosterKnown,mixed.rosterMonths],
  [4,2,2,1,1,false,1]);
const draftOnly={months:{'2027-01':{a:{confirmed:false}}}};
const noRows=H.companyCost(draftOnly,'2027',H.annual(draftOnly,'2027'),'2027-01',new Map([['2027-01',['a','b']]]));
assert.deepEqual([noRows.cost,noRows.expectedCount,noRows.confirmedExpected,noRows.drafts,noRows.pendingMonth,noRows.status],
  [null,2,0,2,'2027-01','empty']);
assert.equal(H.companyCost(coveredState,'2026',H.annual(coveredState,'2026',selected),'2026-11',known).outsideRoster,1);
console.log('PASS explicit roster denominator, uncreated payslip, extra archive cost, approved expected archive, archive-only/partial years, no duplicate or invented months, immutable state');
