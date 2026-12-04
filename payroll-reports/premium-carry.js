/* Reuse only the same person's immediately preceding checked full-month inputs. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const E=node?require('./employer-premiums.js'):root.BhcsEmployerPremiums;
const I=node?require('./insurance-history.js'):root.BhcsInsuranceHistory;
function priorMonth(ym){
  if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(ym||''))return '';
  const [y,m]=ym.split('-').map(Number);
  return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');
}
function inspect(state,id,ym){
  const prev=priorMonth(ym);
  if(!prev||!id)return {reason:'先選月份和員工。'};
  const nextDay=ym+'-31',current=state.months?.[ym]?.[id],previous=state.months?.[prev]?.[id];
  if(!current?.confirmed||!current.snapshot)return {reason:'先確認本月薪資。'};
  if(current.employerPremium?.kind==='actual')return {reason:'本月已有帳單金額，不用再試算。'};
  if(current.employerPremium?.kind==='estimate')return {reason:'本月已存試算；若有異動，請到下方更正或匯入帳單。'};
  const p=previous?.employerPremium,b=p?.basis;
  if(!previous?.confirmed||!previous.snapshot||p?.basisChecked!==true||!b)return {reason:'上月沒有核對過的投保資料，請先核對本月缺少的欄位。'};
  const e=state.employees?.find(x=>x.id===id);
  if(!e||!I.validDate(e.hire)||e.hire>prev+'-01'||(e.leave&&e.leave<=nextDay)||e.insAuto===false||b.days!==30)
    return {reason:'本月或上月不是可直接沿用的整月投保情況，請依本月資料核對。'};
  const prior=I.pick(previous,e.insuranceGradeHistory,prev)?.tiers;
  const tiers=I.pick(current,e.insuranceGradeHistory,ym)?.tiers;
  for(const k of ['labor','health']){
    const value=tiers?.[k],old=prior?.[k];
    if(['split','conflict','custom'].includes(value?.state)||['split','conflict','custom'].includes(old?.state)||
       (value?.state==='known'&&value.value!==b[k])||(old?.state==='known'&&old.value!==b[k])){
      return {reason:'勞保或健保級距有異動，請核對本月資料，不沿用上月。'};
    }
    // With no month-specific evidence, a conflicting master value is a warning, not a historical source.
    if(value?.state!=='known'){
      const v=e[k+'Grade'];
      if(v==='custom'||(v==='none'&&b[k]!==0)||(/^\d+$/.test(String(v))&&Number(v)!==b[k]))
        return {reason:'員工資料與上月級距不同，請先核對本月。'};
    }
  }
  const roster=current.employerEnrollment;
  if(roster&&['labor','employment','accident'].some(k=>roster[k]!==b[k]))return {reason:'本月名冊與上月投保資料不同，請核對本月。'};
  const rate=state.settings?.employerAccidentRates?.[ym.slice(0,4)];
  if(b.accident&&Number.isFinite(rate)&&rate!==b.rate)return {reason:'公司職災費率與上月不同，請先核對本月。'};
  const estimate=E.estimate(ym,b);
  if(!estimate)return {reason:'這個月份無法套用已核對的費率表，請用本月帳單。'};
  const basis=Object.fromEntries(['labor','health','employment','accident','days','rate'].map(k=>[k,b[k]]));
  const signature=JSON.stringify([id,ym,prev,previous.confirmedAt,p.at,basis,rate??null,e.hire,e.leave??'',prior??null,tiers??null,roster??null,current.confirmedAt]);
  return {prev,basis,estimate,signature};
}
const api={inspect,priorMonth};
if(node)module.exports=api;else root.BhcsPremiumCarry=api;
})(globalThis);
