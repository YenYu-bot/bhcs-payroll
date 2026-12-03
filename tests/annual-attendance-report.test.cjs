const assert=require('node:assert/strict');
const {buildReport}=require('../payroll-reports/annual-attendance.js');
const row=(name,detail,ot,annualLeft)=>({confirmed:true,snapshot:{net:36000,payrollIdentity:{name},slipAttendance:detail,ot:ot==null?undefined:{hours:ot},annualLeft}});
const state={employees:[{id:'a',name:'現行姓名'},{id:'draft',name:'不應列入'}],months:{
 '2025-12':{a:row('去年',null,12,9)},
 '2026-01':{a:row('舊凍結名',null,5,7)},
 '2026-02':{a:row('合成同名',{
  late:[{date:'2026-02-02',late:11,early:2},
        {date:'2026-02-02',late:4,early:0,mark:'主管核定不扣薪'},
        {date:'2026-02-07',late:35,early:0,mark:'休息日加班出勤差額'},
        {date:'',m:6},{date:'2026-03-01',late:3,early:0}],
  leave:[{date:'2026-02-02',type:'sick',full:true,h:6.5,reason:'不得列入'},
         {date:'2026-02-02',type:'sick',full:true,h:6.5},
         {date:'2026-02-03',type:'sick',h:3.25},
         {date:'2026-02-04',type:'annual',h:49/60,source:'legacyLate'},
         {date:'2026-02-05',type:'annual',h:0.75,source:'legacyLatePending'},
         {date:'2026-02-07',type:'annual',h:2,source:'rest'},
         {date:'',type:'personal',h:1.5}]
 },2.5,-0.25),former:row('合成同名',{late:[],leave:[]},0,1)},
 '2026-03':{draft:{confirmed:false,snapshot:{net:50000}},a:{confirmed:false,snapshot:{net:100}}},
}};
const before=JSON.stringify(state);
const people=buildReport(state,'2026');
assert.deepEqual(people.map(x=>x.id),['a','former']);
assert.equal(people[0].name,'合成同名');
assert.deepEqual(people[0].months.map(m=>m.lateKnown),[false,true]);
assert.equal(people[0].total.late,18);
assert.equal(people[0].total.early,2);
assert.equal(people[0].total.lateDays,1);
assert.equal(people[0].total.earlyDays,1);
assert.equal(people[0].total.restLate,35);
assert.equal(people[0].total.unknown,6);
assert.equal(people[0].undated,true);
assert.equal(people[0].otMinutes,450);
assert.equal(people[0].balance,-0.25);
assert.equal(people[0].balanceMonth,'2026-02');
assert.deepEqual(people[0].leave.map(g=>[g.type,g.days,g.min,g.undated]),[['sick',1,195,false],['annual',0,49,false],['personal',0,90,true]]);
assert(people[0].months[1].dailyLeave.some(x=>x.source==='rest'));
assert(!JSON.stringify(people).includes('不得列入'));
assert.deepEqual(buildReport(state,'2099'),[]);
assert.equal(JSON.stringify(state),before);
console.log('PASS annual attendance: only frozen snapshots, same-name identities, departed staff, full and partial day, actual annual offset, missing legacy dates, immutable input');
