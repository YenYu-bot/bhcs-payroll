/* 年度總表：把畫面上已有的年度薪資、公司成本與出缺勤整理成三張工作表。
   只讀已確認的薪資快照；不重新計算、不寫入帳冊。數字來源與「人事成本」「年度出缺勤統計」相同。 */
(function(root){
'use strict';
const LEAVE={sick:'病假',protectedSick:'受保護病假',menstrual:'生理假',personal:'事假',family:'家庭照顧假',carePersonal:'照顧家人事假',paidLeave:'照給請假',annual:'特休',typhoon:'天災停班'};
const premiumLabel=p=>!p?'未記錄':p.kind==='actual'?'帳單核對':'試算';
const statusLabel={actual:'已核對',estimate:'含保費試算',missing:'資料未齊'};
const blank=x=>x==null?'':x;
function build(year,costReport,attendanceReport,leaveSummary,made){
  if(!/^[1-9][0-9]{3}$/.test(String(year))||!Array.isArray(costReport)||!costReport.length)return null;
  const months=[...new Set(costReport.flatMap(p=>p.months.map(m=>m.ym)))].sort();
  const head=[
    ['百宏文教機構 '+year+' 年度總表'],
    ['只計入已確認的薪資月份：'+months.map(m=>Number(m.slice(5))+' 月').join('、')+'。未確認的月份、草稿不在內。'],
    ['製表時間：'+made+'（台灣時間）'],
    []
  ];
  // 1. 年度彙總：每人一列
  const sum=(list,key)=>list.reduce((n,x)=>n+(x[key]??0),0);
  const summary=[...head,['員工','計入月數','應發合計','應扣合計','實發合計','雇主勞退','雇主保費','公司成本合計','成本資料狀態','備註']];
  for(const p of costReport){
    summary.push([p.name,p.months.length,p.gross,p.ded,p.net,p.pension,p.premiums,p.combinedCost,statusLabel[p.costStatus]||'資料未齊',
      [p.missingPension.length?'缺雇主勞退：'+p.missingPension.join('、'):'',p.months.some(m=>!m.premium)?'缺雇主保費：'+p.months.filter(m=>!m.premium).map(m=>m.ym).join('、'):''].filter(Boolean).join('；')]);
  }
  summary.push(['合計',costReport.reduce((n,p)=>n+p.months.length,0),sum(costReport,'gross'),sum(costReport,'ded'),sum(costReport,'net'),sum(costReport,'pension'),sum(costReport,'premiums'),sum(costReport,'combinedCost'),
    costReport.every(p=>p.costStatus==='actual')?'已核對':costReport.some(p=>p.costStatus==='missing')?'資料未齊':'含保費試算','公司成本＝應發＋雇主勞退＋雇主保費；缺資料的項目以 0 計入合計']);
  // 2. 每月明細：每人每月一列
  const monthly=[...head,['月份','員工','應發','應扣','實發','雇主勞退','雇主保費','保費來源','公司成本','資料來源']];
  const rows=costReport.flatMap(p=>p.months.map(m=>({p,m}))).sort((a,b)=>a.m.ym.localeCompare(b.m.ym)||a.p.name.localeCompare(b.p.name,'zh-TW')||a.p.id.localeCompare(b.p.id));
  for(const {p,m} of rows)monthly.push([m.ym,p.name,m.gross,m.ded,m.net,blank(m.pension),m.premium?m.premium.total:'',premiumLabel(m.premium),m.gross+(m.pension??0)+(m.premium?.total??0),m.source]);
  // 3. 出缺勤：每人一列，假別只列有人請過的
  const types=leaveSummary?.types||[];
  const attendance=[...head,['員工','計入月數',...types.flatMap(t=>[LEAVE[t]+'（天）',LEAVE[t]+'（分鐘）']),'平日遲到（分鐘）','平日早退（分鐘）','加班（分鐘）','最近確認特休餘額（天）','備註']];
  const overtime=new Map((attendanceReport||[]).map(p=>[p.id,p]));
  for(const r of leaveSummary?.rows||[]){
    const full=overtime.get(r.id);
    attendance.push([r.name,r.months,...types.flatMap(t=>[r.cells[t]?.days??0,r.cells[t]?Number(r.cells[t].min.toFixed(2)):0]),blank(r.late),blank(r.early),
      full?.otMonths?Number(full.otMinutes.toFixed(2)):'',blank(r.balance),
      [r.leaveMonths<r.months?(r.months-r.leaveMonths)+' 個月無請假逐日明細':'',full&&full.lateMonths<r.months?(r.months-full.lateMonths)+' 個月無遲到早退明細':''].filter(Boolean).join('；')]);
  }
  if(!(leaveSummary?.rows||[]).length)attendance.push(['本年度已確認月份沒有出缺勤明細。']);
  attendance.push([],['整天假以天計，其餘以實際分鐘計；分鐘為已存考勤，不等於扣薪分鐘。休息日另核與待核定的項目不計入。']);
  return {months,sheets:[{name:'年度彙總',rows:summary},{name:'每月明細',rows:monthly},{name:'出缺勤',rows:attendance}]};
}
const api={build};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BhcsAnnualWorkbook=api;
})(typeof window==='undefined'?globalThis:window);
