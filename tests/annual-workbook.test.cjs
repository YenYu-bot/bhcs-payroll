const assert=require('node:assert/strict');
const H=require('../payroll-reports/history.js');
const A=require('../payroll-reports/annual-attendance.js');
const W=require('../payroll-reports/annual-workbook.js');
const snap=(name,gross,ded,pensionEr,leave=[],late=[])=>({gross,totalDed:ded,net:gross-ded,pensionEr,payrollIdentity:{name},slipAttendance:{leave,late},ot:{hours:1.5},annualLeft:6});
const state={employees:[{id:'a',name:'合成甲'},{id:'b',name:'合成乙'}],months:{
 '2026-11':{
   a:{confirmed:true,snapshot:snap('合成甲',40000,2000,2400,[{date:'2026-11-03',type:'sick',full:true,h:8}],[{date:'2026-11-04',late:12,early:0}]),
      employerPremium:{kind:'actual',labor:3000,employment:300,accident:50,health:1800}},
   b:{confirmed:true,snapshot:snap('合成乙',30000,1000,undefined,[{date:'2026-11-05',type:'personal',h:2}])}},
 '2026-12':{
   a:{confirmed:true,snapshot:snap('合成甲',41000,2100,2460),employerPremium:{kind:'estimate',labor:3000,employment:300,accident:50,health:1800}},
   b:{confirmed:false,snapshot:snap('合成乙',99999,1,1)}},
 '2025-12':{a:{confirmed:true,snapshot:snap('合成甲',1,0,0)}},
}};
const before=JSON.stringify(state);
const attendance=A.buildReport(state,'2026');
const book=W.build('2026',H.annual(state,'2026'),attendance,A.leaveSummary(attendance),'2026-12-31 18:00');
assert.equal(JSON.stringify(state),before,'唯讀');
assert.deepEqual(book.months,['2026-11','2026-12']);
assert.deepEqual(book.sheets.map(s=>s.name),['年度彙總','每月明細','出缺勤']);
const [summary,monthly,att]=book.sheets.map(s=>s.rows);
assert.match(summary[1][0],/11 月、12 月/);
const row=(rows,name)=>rows.find(r=>r[0]===name);
// 合成甲：兩個月，保費一實一估
assert.deepEqual(row(summary,'合成甲').slice(0,9),['合成甲',2,81000,4100,76900,4860,10300,96160,'含保費試算']);
// 合成乙：未確認的 12 月不計入；缺雇主勞退與保費要標示，不可當成 0 而不說
const b=row(summary,'合成乙');
assert.deepEqual(b.slice(0,9),['合成乙',1,30000,1000,29000,0,0,30000,'資料未齊']);
assert.match(b[9],/缺雇主勞退：2026-11/);assert.match(b[9],/缺雇主保費：2026-11/);
assert.deepEqual(row(summary,'合計').slice(1,8),[3,111000,5100,105900,4860,10300,126160]);
// 每月明細：三列資料，依月份、姓名排序；缺的金額留空白而不是 0
const data=monthly.slice(5);
assert.deepEqual(data.map(r=>[r[0],r[1]]),[['2026-11','合成乙'],['2026-11','合成甲'],['2026-12','合成甲']].sort((x,y)=>x[0].localeCompare(y[0])||x[1].localeCompare(y[1],'zh-TW')));
const b11=data.find(r=>r[0]==='2026-11'&&r[1]==='合成乙');
assert.deepEqual(b11.slice(2),[30000,1000,29000,'','','未記錄',30000,'帳冊']);
assert.deepEqual(data.find(r=>r[0]==='2026-12').slice(5,9),[2460,5150,'試算',48610]);
// 每月明細加總必須等於年度彙總
for(const [col,key] of [[2,2],[3,3],[4,4],[8,7]])assert.equal(data.reduce((n,r)=>n+r[col],0),row(summary,'合計')[key]);
// 出缺勤：與假別總表一致
assert.deepEqual(att[4],['員工','計入月數','病假（天）','病假（分鐘）','事假（天）','事假（分鐘）','平日遲到（分鐘）','平日早退（分鐘）','加班（分鐘）','最近確認特休餘額（天）','備註']);
assert.deepEqual(row(att,'合成甲').slice(0,10),['合成甲',2,1,0,0,0,12,0,180,6]);
assert.deepEqual(row(att,'合成乙').slice(0,10),['合成乙',1,0,0,0,120,0,0,90,6]);
// 所有金額欄都是數字或空白，不能是字串數字
for(const r of data)for(const i of [2,3,4,5,6,8])assert.ok(typeof r[i]==='number'||r[i]==='',JSON.stringify(r));
assert.equal(W.build('2027',H.annual(state,'2027'),[],A.leaveSummary([]),'x'),null);
console.log('annual workbook ok');
