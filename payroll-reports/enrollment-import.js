/* Month-specific enrollment evidence; not an actual bill or the current employee profile. */
(function(root){
'use strict';
const validMonth=x=>typeof x==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(x);
const safeTier=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999;
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,want)=>plain(x)&&Object.keys(x).length===want.length&&want.every(k=>Object.hasOwn(x,k));
const normalize=s=>s.normalize('NFKC').replace(/\s+/g,'');
const cols=['sourceMonth','month','labor','employment','accident','healthCandidate'];
function isEvidence(e){
  return keys(e,cols)&&validMonth(e.month)&&validMonth(e.sourceMonth)&&e.sourceMonth<=e.month&&
    ['labor','employment','accident'].every(k=>safeTier(e[k]))&&(e.healthCandidate===null||(safeTier(e.healthCandidate)&&e.healthCandidate>0));
}
function parse(raw,month){
  let d;
  try{d=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{throw Error('請選擇系統整理的投保名冊 JSON，不是薪資備份或原始 Excel。');}
  if(!keys(d,['kind','sourceMonth','month','rows'])||d.kind!=='bhcs-enrollment-v1'||!Array.isArray(d.rows)||!d.rows.length||d.rows.length>300)throw Error('投保名冊格式不符。');
  if(d.month!==month)throw Error('名冊的帶入月份與目前選擇的月份不符，未讀入任何紀錄。');
  const seen=new Set();
  return d.rows.map(row=>{
    if(!keys(row,['name','labor','employment','accident','healthCandidate'])||typeof row.name!=='string'||row.name.length>60||
       !normalize(row.name)||/[\x00-\x1f]/.test(row.name))throw Error('名冊欄位或姓名格式不符。');
    const {name,...x}=row;
    const identifier=normalize(name);
    if(seen.has(identifier))throw Error('名冊內有同名或重複列，請先核對。');
    seen.add(identifier);
    const evidence={sourceMonth:d.sourceMonth,month:d.month,...x};
    if(!isEvidence(evidence))throw Error('投保級距或月份不符。健保未知請留空（null），不是 0。');
    return {name,identifier,evidence};
  });
}
function plan(state,month,rows){
  const byName=new Map();
  for(const e of state.employees||[]){
    if(typeof e.name!=='string')continue;
    const n=normalize(e.name);
    if(!byName.has(n))byName.set(n,[]);
    byName.get(n).push(e);
  }
  return rows.map(({name,identifier,evidence})=>{
    const candidates=byName.get(identifier)||[];
    if(candidates.length!==1)return {name,result:candidates.length?'同名，請人工核對':'帳冊查無此人',evidence};
    const id=candidates[0].id,r=state.months[month]?.[id];
    if(!r?.confirmed||!r.snapshot)return {name,id,result:'該月沒有已確認薪資',evidence};
    const old=r.employerEnrollment;
    if(old&&JSON.stringify(cols.map(k=>old[k]))!==JSON.stringify(cols.map(k=>evidence[k])))return {name,id,result:'已有不同的名冊紀錄，未覆蓋',evidence};
    return {name,id,result:old?'已登記，不重複寫入':'可寫入',evidence,previous:JSON.stringify([r.confirmedAt,old??null,r.employerPremium??null])};
  });
}
const api={parse,plan,isEvidence};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BhcsEnrollmentImport=api;
})(globalThis);
