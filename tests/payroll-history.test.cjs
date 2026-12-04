const assert=require('node:assert/strict');
const H=require('../payroll-reports/history.js');
const slip=(gross,totalDed,net,pensionEr,name)=>({confirmed:true,snapshot:{gross,totalDed,net,pensionEr,payrollIdentity:{name}}});
const a=slip(36000,4000,32000,2160,'同名'),b=slip(10000,50,9950,0,'同名');
const state={employees:[],months:{
 '2026-01':{oldA:a,oldB:b},
 '2026-02':{oldA:{confirmed:false,snapshot:a},oldB:slip(20000,0,20000,undefined,'同名')},
 '2027-01':{oldA:a}
}};
const before=JSON.stringify(state);
assert.equal(H.people(state,'2026-01').length,2);
assert.equal(H.people(state,'2026-02').length,1);
assert.equal(H.people(state,'2026-13').length,0);
const archived=new Map([['2026-01',H.archivedSummary({people:[{id:'oldA',record:slip(999,0,999,0)}]})],['2026-03',H.archivedSummary({people:[{id:'oldA',name:'同名',record:a}]})]]);
const [ra,rb]=H.annual(state,'2026',archived);
assert.equal(ra.gross,72000);assert.equal(ra.net,64000);assert.equal(ra.knownCost,76320);
assert.deepEqual(ra.months.map(x=>x.source),['帳冊','雲端封存']);
assert.equal(H.withVerifiedInsurance(ra,'1000','250'),77570);
assert.equal(H.withVerifiedInsurance(ra,'0','0'),76320);
for(const v of ['','invalid','-1','1.5','9007199254740992'])assert.equal(H.withVerifiedInsurance(ra,v,'0'),null);
assert.equal(H.withVerifiedInsurance(rb,'0','0'),null);
assert.deepEqual(rb.missingPension,['2026-02']);
assert.equal(H.annual(state,'2027',archived)[0].gross,36000);
assert.equal(JSON.stringify(state),before);
console.log('PASS history: approved-only, year and identity isolation, archive dedup, payroll cost and unknown inputs');
