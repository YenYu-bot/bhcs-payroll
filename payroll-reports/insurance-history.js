/* Effective-dated insurance evidence. Never derive a historical tier from a current deduction. */
(function(root){
'use strict';
const categories=['labor','health'];
const month=ym=>typeof ym==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(ym);
function validDate(d){
  if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
  const dt=new Date(d+'T00:00:00Z');
  return Number.isFinite(+dt)&&dt.toISOString().slice(0,10)===d;
}
const grade=x=>x==='none'||x==='custom'||(typeof x==='string'&&/^[1-9]\d{3,5}$/.test(x));
const validEntry=x=>x&&validDate(x.from)&&grade(x.grade)&&Number.isFinite(Date.parse(x.at));
function validHistory(h){
  return h&&typeof h==='object'&&!Array.isArray(h)&&categories.every(k=>Array.isArray(h[k])&&
    h[k].length<=600&&h[k].every((x,i,a)=>validEntry(x)&&(!i||a[i-1].from<x.from)));
}
function update(original,changes,at){
  const h={labor:[...(original?.labor||[])],health:[...(original?.health||[])]};
  if(!validHistory(h))throw Error('原投保級距紀錄不完整，未儲存。');
  const edits=[];
  for(const k of categories){
    const x=changes[k];if(!x)continue;
    const entry={from:x.from,grade:x.grade,at};
    if(!validEntry(entry))throw Error('請填有效的投保級距及生效日。');
    const old=h[k].find(r=>r.from===entry.from);
    if(old?.grade===entry.grade)continue;
    if(old&&!x.replace)throw Error('該生效日已有紀錄，請先確認更正。');
    h[k]=[...h[k].filter(r=>r.from!==entry.from),entry].sort((a,b)=>a.from.localeCompare(b.from));
    edits.push({k,old:old?.grade,entry});
  }
  if(!validHistory(h))throw Error('投保級距紀錄超過上限。');
  return {history:h,edits};
}
function categoryAt(history,ym,k){
  const lines=(history?.[k]||[]).filter((x,i,a)=>!i||a[i-1].grade!==x.grade),first=ym+'-01';
  const before=lines.filter(x=>x.from<=first).at(-1);
  const later=lines.filter(x=>x.from.startsWith(ym+'-')&&x.from>first);
  if(later.length)return {state:'split',dates:later.map(x=>x.from)};
  if(!before)return {state:'missing'};
  if(before.grade==='custom')return {state:'custom',from:before.from};
  return {state:'known',value:before.grade==='none'?0:Number(before.grade),from:before.from};
}
function capture(history,ym){
  if(!month(ym)||!validHistory(history))return null;
  const r=Object.fromEntries(categories.map(k=>[k,categoryAt(history,ym,k)]));
  return categories.every(k=>r[k].state==='missing')?null:r;
}
function pick(row,history,ym){
  const snap=row?.snapshot?.employerInsuranceTiers;
  const found=capture(history,ym);
  if(!snap)return found?{source:'生效日紀錄',tiers:found}:null;
  const tiers={};
  for(const k of categories){
    const a=snap[k],b=found?.[k];
    if(!a||a.state==='missing'){tiers[k]=b?{...b,source:'生效日紀錄'}:{state:'missing'};continue;}
    if(a.state==='known'&&b&&b.state!=='missing'&&(b.state!=='known'||a.value!==b.value)){
      tiers[k]={state:'conflict',dates:b.dates||[b.from].filter(Boolean)};
    }else tiers[k]={...a,source:'確認快照'};
  }
  return {source:'確認快照',tiers};
}
// Suggestions populate an unsaved estimate only, never the effective-dated history.
function healthSuggestion(row,employee,ym,selected,allowed){
  if(!month(ym)||!Array.isArray(allowed)||(selected&&selected.state!=='missing'))return null;
  const saved=row?.employerPremium?.basis?.health;
  if(Number.isSafeInteger(saved))return null;
  const timeline=employee?.insuranceGradeHistory?.health;
  const current=employee?.healthGrade;
  const profile=(!timeline||Array.isArray(timeline)&&timeline.length===0)&&grade(current)&&allowed.includes(Number(current))?Number(current):null;
  const roster=row?.employerEnrollment;
  const candidate=roster?.month===ym&&allowed.includes(roster.healthCandidate)?roster.healthCandidate:null;
  if(profile!=null&&candidate!=null&&profile!==candidate)return {conflict:true};
  if(profile!=null)return {value:profile,source:'員工設定'};
  if(candidate!=null)return {value:candidate,source:'當月匯入名冊'};
  return null;
}
function estimateNeedsReview(row,history,ym){
  const premium=row?.employerPremium;
  if(premium?.kind!=='estimate')return false;
  const roster=row.employerEnrollment;
  if(roster&&['labor','employment','accident'].some(k=>premium.basis?.[k]!==roster[k]))return true;
  const selected=pick(row,history,ym);
  return categories.some(k=>{
    const v=selected?.tiers?.[k];
    return v?.state==='conflict'||v?.state==='split'||(v?.state==='known'&&premium.basis?.[k]!==v.value);
  });
}
const api={categories,validDate,validHistory,update,capture,pick,healthSuggestion,estimateNeedsReview};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BhcsInsuranceHistory=api;
})(globalThis);
