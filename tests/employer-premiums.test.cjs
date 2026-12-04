const assert = require('node:assert/strict');
const P = require('../payroll-reports/employer-premiums.js');

const b = {labor:29500,employment:29500,accident:29500,days:30,rate:0.21,health:29500};
assert.deepEqual(P.estimate('2026-12',b),{labor:2375,employment:207,accident:62,health:1428,total:4072});
assert.deepEqual(P.estimate('2026-02',{...b,days:7,rate:'0.21'}),{labor:554,employment:48,accident:14,health:1428,total:2044});
assert.deepEqual(P.estimate('2026-01',{labor:0,employment:0,accident:0,days:0,rate:'',health:0}),{labor:0,employment:0,accident:0,health:0,total:0});
// NHI values cross-checked against the official 115 table, including high tiers.
for (const [health,amount] of [[30300,1466],[33300,1611],[36300,1757],[45800,2216],[76500,3702],[313000,15146]]) {
  assert.equal(P.estimate('2026-02',{...b,health}).health,amount);
}
for (const ym of ['2025-01','2027-01','2026-1','2026-13',null]) assert.equal(P.estimate(ym,b),null);
for (const bad of [
  {days:31},{days:0},{days:'30'},{days:1.5},{rate:''},{rate:'0'},{rate:true},{rate:'0.210005'},
  {labor:30000},{labor:48200},{employment:29501},{employment:undefined},{accident:12540},
  {health:undefined},{health:11100},{health:'29500'},{multiplePeriods:true}
]) assert.equal(P.estimate('2026-12',{...b,...bad}),null,JSON.stringify(bad));

const csv = '\uFEFF'+P.columns.join(',')+'\r\n';
const people = [{id:'test-a',name:'合成甲'},{id:'test-b',name:'合成乙,一'},{id:'test-c',name:'合成丙"二'}];
const good = csv+'2026-11,合成甲,"2,375",207,62,1428\r\n2026-11,"合成乙,一",0,0,62,0\r\n2026-11,"合成丙""二",1,2,3,4\r\n';
assert.deepEqual(P.parseCSV(good,'2026-11',people),[
  {id:'test-a',labor:2375,employment:207,accident:62,health:1428},
  {id:'test-b',labor:0,employment:0,accident:62,health:0},
  {id:'test-c',labor:1,employment:2,accident:3,health:4}
]);
assert.deepEqual(P.parseCSV(csv+'2027-01,合成甲,0,0,0,0','2027-01',people),[{id:'test-a',labor:0,employment:0,accident:0,health:0}]);
assert.throws(()=>P.parseCSV(good,'2026-12',people),/月份/);
assert.throws(()=>P.parseCSV(good,'2026-11',people.concat({id:'other',name:'合成甲'})),/同名/);
assert.throws(()=>P.parseCSV(good,'2026-11',people.concat({id:'test-b',name:'其他'})),/重複/);
assert.throws(()=>P.parseCSV(good+'2026-11,合成甲,1,2,3,4','2026-11',people),/重複/);
for (const suffix of [
  '2026-11,其他,1,2,3,4','2026-11,合成甲,,2,3,4','2026-11,合成甲,-1,2,3,4','2026-11,合成甲,1.2,2,3,4',
  '2026-11,合成甲,=3+4,2,3,4','2026-11,合成甲,1,2,3,4,5','2026-11,"合成甲"abc,1,2,3,4',
  '2026-11,"合成甲,1,2,3,4','2026-11,合成甲,9007199254740991,2,3,4','2026-11,合成甲,3,2,3\u0000,4'
]) assert.throws(()=>P.parseCSV(csv+suffix,'2026-11',people),undefined,suffix);
assert.throws(()=>P.parseCSV('月份,姓名,員工負擔\n2026-11,合成甲,1','2026-11',people),/欄位/);
assert.throws(()=>P.parseCSV(csv,'2026-11',people),/沒有可匯入/);
assert.equal(P.total({labor:0,employment:0,accident:0,health:0}),0);
assert.equal(P.total({labor:0,employment:0,accident:0}),null);
console.log('PASS employer premiums: 2026 official rates, premium days, missing/unsupported inputs, BOM/quotes, duplicate/invalid imports');
