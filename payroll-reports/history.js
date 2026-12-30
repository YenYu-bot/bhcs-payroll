/* Historical views use approved snapshots only. No recomputation or persistence. */
(function(root){
'use strict';
const monthKey=x=>typeof x==='string'&&/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(x);
const amount=x=>Number.isFinite(x)&&x>=0?x:null;
function people(state,ym){
  if(!monthKey(ym))return [];
  const names=new Map((state.employees||[]).map(e=>[e.id,e.name]));
  return Object.entries(state.months?.[ym]||{}).flatMap(([id,record])=>{
    const s=record?.snapshot;
    if(record?.confirmed!==true||!s||!['gross','totalDed','net'].every(k=>Number.isFinite(s[k])))return [];
    return [{id,name:String(s.payrollIdentity?.name||names.get(id)||'姓名未記錄'),record}];
  }).sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')||a.id.localeCompare(b.id));
}
function summary(months){
  if(!months.length)return null;
  const sum=k=>months.reduce((n,m)=>n+(m[k]??0),0);
  const missingPension=months.filter(m=>m.pension===null).map(m=>m.ym);
  const cost=sum('gross')+sum('pension');
  const premiums=months.reduce((n,m)=>n+(m.premium?.total??0),0);
  const costStatus=missingPension.length||months.some(m=>!m.premium)?'missing':months.some(m=>m.premium.kind==='estimate')?'estimate':'actual';
  return {gross:sum('gross'),ded:sum('ded'),net:sum('net'),pension:sum('pension'),knownCost:cost,
    premiums,combinedCost:cost+premiums,costStatus,missingPension};
}
function annual(state,year,archiveMonths=new Map()){
  const histories=new Map((state.employees||[]).map(e=>[e.id,e.insuranceGradeHistory]));
  const byId=new Map();
  for(const ym of [...new Set([...Object.keys(state.months||{}),...archiveMonths.keys()])].filter(ym=>monthKey(ym)&&ym.slice(0,4)===year).sort()){
    const local=people(state,ym),localIds=new Set(local.map(x=>x.id));
    const archived=(archiveMonths.get(ym)||[]).filter(x=>!localIds.has(x.id));
    for(const {id,name,record,values} of [...local,...archived]){
      const p=byId.get(id)||{id,name,months:[]};
      p.name=name;
      const stale=record&&root.BhcsInsuranceHistory?.estimateNeedsReview(record,histories.get(id),ym);
      p.months.push({ym,...(record?monthlyValues(record.snapshot,stale?null:record.employerPremium):values),...(stale?{premiumStale:true}:{}),source:record?'帳冊':'雲端封存'});
      byId.set(id,p);
    }
  }
  return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')||a.id.localeCompare(b.id)).map(p=>({...p,...summary(p.months)}));
}
// Roll up the same local-or-archive rows used by each employee's annual report.
function companyCost(state,year,report,onlyMonth='',expectedByMonth=new Map()){
  if(!/^\d{4}$/.test(year)||onlyMonth&&(!monthKey(onlyMonth)||onlyMonth.slice(0,4)!==year))return null;
  const matches=ym=>monthKey(ym)&&ym.slice(0,4)===year&&(!onlyMonth||ym===onlyMonth);
  const rows=report.flatMap(p=>p.months.filter(m=>matches(m.ym)).map(m=>({...m,id:p.id})));
  const included=new Set(rows.map(m=>JSON.stringify([m.ym,m.id])));
  const pending=new Map(),expected=new Map();
  const addPending=(ym,id)=>{
    if(included.has(JSON.stringify([ym,id])))return;
    if(!pending.has(ym))pending.set(ym,new Set());
    pending.get(ym).add(id);
  };
  for(const [ym,ids] of expectedByMonth){
    if(!matches(ym))continue;
    const roster=new Set(ids);
    expected.set(ym,roster);
    for(const id of roster)addPending(ym,id);
  }
  for(const [ym,month] of Object.entries(state.months||{})){
    if(!matches(ym))continue;
    for(const [id,r] of Object.entries(month||{})){
      if(r&&typeof r==='object')addPending(ym,id);
    }
  }
  const calc=(list,drafts)=>{
    const c=summary(list);
    const count=kind=>list.filter(m=>m.premium?.kind===kind).length;
    const premiumSum=kind=>list.reduce((sum,m)=>sum+(m.premium?.kind===kind?m.premium.total:0),0);
    return {count:list.length,people:new Set(list.map(m=>m.id)).size,drafts,
      gross:c?.gross??null,pension:c?.pension??null,pensionCount:list.filter(m=>m.pension!==null).length,
      cost:c?.combinedCost??null,status:!c?'empty':drafts||c.costStatus==='missing'?'missing':c.costStatus,
      actual:count('actual'),estimated:count('estimate'),missing:list.filter(m=>!m.premium).length,
      actualTotal:premiumSum('actual'),estimatedTotal:premiumSum('estimate')};
  };
  const months=[...new Set([...rows.map(m=>m.ym),...pending.keys(),...expected.keys()])].sort().reverse();
  // Count only the workbench roster in the coverage fraction. An imported archive
  // may contain another employee whose cost belongs to the total but not its denominator.
  const roster=(list,keys)=>{
    const known=keys.filter(ym=>expected.has(ym));
    const expectedCount=known.reduce((n,ym)=>n+expected.get(ym).size,0);
    const confirmedExpected=list.filter(m=>expected.get(m.ym)?.has(m.id)).length;
    const outsideRoster=list.filter(m=>expected.has(m.ym)&&!expected.get(m.ym).has(m.id)).length;
    const unknownRoster=list.filter(m=>!expected.has(m.ym)).length;
    return {rosterKnown:keys.length>0&&keys.length===known.length,rosterMonths:known.length,expectedCount,confirmedExpected,outsideRoster,unknownRoster};
  };
  const next=rows.filter(m=>m.source==='帳冊'&&m.premium?.kind!=='actual')
    .sort((a,b)=>Number(!!a.premium)-Number(!!b.premium)||b.ym.localeCompare(a.ym))[0];
  return {...calc(rows,[...pending.values()].reduce((a,ids)=>a+ids.size,0)),...roster(rows,months),
    months:months.map(ym=>{const list=rows.filter(m=>m.ym===ym);return {ym,...calc(list,pending.get(ym)?.size||0),...roster(list,[ym])};}),
    pendingMonth:months.find(ym=>expected.has(ym)&&[...expected.get(ym)].some(id=>!included.has(JSON.stringify([ym,id]))))||null,
    coverage:new Set(rows.map(m=>m.ym)).size,archive:rows.filter(m=>m.source==='雲端封存').length,
    next:next?{id:next.id,ym:next.ym}:null};
}
function monthlyValues(s,premium){
  const p=premium&&['actual','estimate'].includes(premium.kind)&&['labor','employment','accident','health'].every(k=>Number.isSafeInteger(premium[k])&&premium[k]>=0&&premium[k]<=99999999)
    ?{kind:premium.kind,...(monthKey(premium.basisFrom)?{from:premium.basisFrom}:{}),total:premium.labor+premium.employment+premium.accident+premium.health}:null;
  return {gross:s.gross,ded:s.totalDed,net:s.net,pension:amount(s.pensionEr),...(p?{premium:p}:{})};
}
function archivedSummary(archive){return archive.people.map(x=>({id:x.id,name:x.name||'姓名未記錄',values:monthlyValues(x.record.snapshot,x.record.employerPremiumReview?null:x.record.employerPremium)}));}
function withVerifiedInsurance(report,labor,health){
  if(!report||report.missingPension.length||[labor,health].some(x=>typeof x!=='string'||!/^\d+$/.test(x)||!Number.isSafeInteger(Number(x))))return null;
  const total=report.knownCost+Number(labor)+Number(health);
  return Number.isSafeInteger(total)?total:null;
}
const api={monthKey,people,annual,companyCost,archivedSummary,withVerifiedInsurance};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BhcsPayrollHistory=api;
})(globalThis);
