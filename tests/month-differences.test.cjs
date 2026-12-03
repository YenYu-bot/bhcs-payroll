const assert=require('node:assert/strict'),{report,previousMonth}=require('../payroll-reports/month-differences.js');
assert.equal(previousMonth('2027-01'),'2026-12');
assert.equal(previousMonth('2027-10'),'2027-09');
assert.equal(previousMonth('2027-13'),'');
const row=(name,net,earnings,deducts=[],confirmed=true)=>({confirmed,snapshot:{net,payrollIdentity:{name},earnings,deducts}});
const a0=row('同名',34000,[['底薪',35000]],[['勞保',1000]]);
const a1=row('同名',34700,[['底薪',35000],['加班費',300],['加班費',600]],[['勞保',1000],['病假扣薪',200]]);
const state={employees:[{id:'a',name:'改名不覆蓋歷史'},{id:'b',name:'新進'},{id:'c',name:'同名'},{id:'d',name:'待審'},{id:'f',name:'資料不足'}],months:{
 '2026-12':{a:a0,c:row('同名',34000,[['底薪',35000]],[['勞保',1000]]),d:a0,f:a0,old:a0,g:row('舊資料',20000,undefined),h:row('有尾差',20,[['底薪',20]])},
 '2027-01':{a:a1,b:a1,d:row('待審',999999,[],[],false),f:{confirmed:true,snapshot:null},g:row('舊資料',21000,undefined),h:row('有尾差',29,[['底薪',30]])},
}};
const rows=[
 {id:'a',include:true,locked:true},{id:'b',include:true,locked:true},
 {id:'c',include:true,attendance:true,c:a0.snapshot,issues:[]},
 {id:'d',include:true,attendance:true,c:{net:999999},issues:[{key:'missing'}]},
 {id:'f',include:true,adjustments:true,c:{net:888888},issues:[]}
];
rows[2].c={...a0.snapshot,earnings:[['底薪',34500],['津貼',500]]};
const before=JSON.stringify({state,rows});
const r=report(state,'2027-01',rows);
const get=k=>r.rows.find(x=>x.id===k);
assert.equal(get('a').diff,700);
assert.deepEqual(get('a').items.map(x=>[x.label,x.diff]),[['加班費',900],['病假扣薪',-200]]);
assert.equal(get('a').residue,0);
assert.equal(get('c').diff,0);assert.equal(get('c').items.length,2);assert(get('c').isDraft);
for(const k of ['b','d','f','old'])assert.equal(get(k).diff,null);
assert.equal(get('g').items,null);assert.equal(get('h').residue,-1);
assert.equal(get('a').name,'同名');assert.equal(get('c').name,'同名');
assert.equal(JSON.stringify({state,rows}),before);
console.log('PASS month differences: roll over year, confirmed prior, guarded current estimate, identical net composition, deductions, missing values and immutable records');
