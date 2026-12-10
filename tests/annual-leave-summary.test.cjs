const assert=require('node:assert/strict');
const {buildReport,leaveSummary,leaveSummaryCsv}=require('../payroll-reports/annual-attendance.js');
const row=(name,leave,late=[])=>({confirmed:true,snapshot:{net:30000,payrollIdentity:{name},slipAttendance:{late,leave},annualLeft:5}});
const state={employees:[{id:'a',name:'合成甲'},{id:'b',name:'合成乙'},{id:'c',name:'=合成丙'}],months:{
 '2026-01':{a:row('合成甲',[{date:'2026-01-05',type:'sick',full:true,h:8},{date:'2026-01-06',type:'personal',h:2}],[{date:'2026-01-07',late:10,early:5}]),
            b:row('合成乙',[{date:'2026-01-08',type:'sick',h:1.5}])},
 '2026-02':{a:row('合成甲',[{date:'2026-02-03',type:'sick',full:true,h:8},{date:'2026-02-07',type:'annual',h:2,source:'rest'}]),
            c:row('=合成丙',[])},
 '2026-03':{a:{confirmed:false,snapshot:{net:1,slipAttendance:{late:[],leave:[{date:'2026-03-02',type:'menstrual',full:true,h:8}]}}}},
}};
const before=JSON.stringify(state);
const people=buildReport(state,'2026'),s=leaveSummary(people);
assert.equal(JSON.stringify(state),before,'唯讀');
assert.deepEqual(s.months,['2026-01','2026-02'],'未確認月份不計入');
assert.deepEqual(s.types,['sick','personal'],'只列有人請過的假別；休息日另核與未確認的生理假不列');
const a=s.rows.find(r=>r.id==='a'),b=s.rows.find(r=>r.id==='b'),c=s.rows.find(r=>r.id==='c');
assert.deepEqual([a.cells.sick.days,a.cells.sick.min,a.cells.personal.min],[2,0,120]);
assert.deepEqual([b.cells.sick.days,b.cells.sick.min],[0,90]);
assert.deepEqual(c.cells,{});
assert.deepEqual([a.late,a.early,a.months],[10,5,2]);
// 總表與個人統計是同一份數字
for(const p of people)for(const g of p.leave)assert.equal(s.rows.find(r=>r.id===p.id).cells[g.type],g);
const csv=leaveSummaryCsv(s,'2026');
assert.ok(csv.startsWith('﻿年度,員工,已確認月數,病假（天）,病假（分鐘）,事假（天）,事假（分鐘）'));
assert.ok(csv.includes('2026,合成甲,2,2,0,0,120,10,5,5'));
assert.ok(csv.includes("2026,'=合成丙,1,0,0,0,0,"),'公式開頭的姓名須加前綴，避免試算表執行');
assert.ok(!/reason|原因/.test(csv));
console.log('annual leave summary ok');
