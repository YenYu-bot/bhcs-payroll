const assert=require('node:assert/strict');
const carry=require('../payroll-reports/premium-carry.js');
const I=require('../payroll-reports/insurance-history.js');
const basis={labor:29500,employment:29500,accident:29500,health:29500,days:30,rate:0.21};
const rec={confirmed:true,confirmedAt:'2026-06-30T00:00:00Z',snapshot:{gross:35000}};
const fixture=()=>({employees:[{id:'a',hire:'2025-12-01',laborGrade:'29500',healthGrade:'29500'}],months:{
  '2026-06':{a:{...structuredClone(rec),employerPremium:{basis,basisChecked:true,kind:'estimate',at:'2026-07-01T00:00:00Z'}}},
  '2026-07':{a:structuredClone(rec)},
},settings:{employerAccidentRates:{'2026':0.21}}});
let f=fixture();
const before=JSON.stringify(f);
const good=carry.inspect(f,'a','2026-07');
assert.equal(good.prev,'2026-06');assert.equal(good.estimate.total,4072);
assert.equal(JSON.stringify(f),before);
assert.equal(carry.priorMonth('2027-01'),'2026-12');
assert.match(carry.inspect(f,'a','2026-06').reason,/已存試算/);
for(const change of [
  s=>s.months['2026-06'].a.employerPremium.basisChecked=false,
  s=>s.months['2026-06'].a.employerPremium.basis={...basis,days:28},
  s=>s.months['2026-07'].a.employerPremium={kind:'actual'},
  s=>s.employees[0].hire='2026-06-02',
  s=>s.employees[0].leave='2026-07-31',
  s=>s.employees[0].laborGrade='33300',
  s=>s.settings.employerAccidentRates['2026']=0.25,
  s=>s.employees[0].insuranceGradeHistory=I.update(null,{labor:{from:'2026-07-12',grade:'29500'}},'2026-07-15T00:00:00Z').history,
]){
  f=fixture();change(f);assert.equal(carry.inspect(f,'a','2026-07').signature,undefined);
}
assert.equal(carry.inspect(fixture(),'different-id','2026-07').signature,undefined);
console.log('PASS premium carry: prior verified basis, full month, rate and identity guards, no mutation');
