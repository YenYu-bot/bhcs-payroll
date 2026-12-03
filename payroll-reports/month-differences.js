/* Only compares displayed/confirmed figures. Never reconciles or mutates payroll. */
((root)=>{
'use strict';
function previousMonth(month){
  if(typeof month!=='string'||!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))return '';
  const [y,m]=month.split('-').map(Number);
  return m===1?String(y-1)+'-12':String(y)+'-'+String(m-1).padStart(2,'0');
}
const finite=Number.isFinite, calc=n=>Math.round(n*100)/100;
const pair=(s)=>s&&finite(s.net)?s:null;
const settled=r=>r?.confirmed===true?pair(r.snapshot):null;
function itemAmounts(s){
  if(!Array.isArray(s.earnings)||!Array.isArray(s.deducts))return null;
  const map=new Map();
  for(const [kind,list,sign] of [['應發',s.earnings,1],['應扣',s.deducts,-1]]){
    for(const line of list){
      if(!Array.isArray(line)||typeof line[0]!=='string'||!line[0].trim()||!finite(line[1]))return null;
      const label=line[0].trim(),key=JSON.stringify([kind,label]),row=map.get(key)??{kind,label,amount:0};
      row.amount=calc(row.amount+sign*line[1]);map.set(key,row);
    }
  }
  return map;
}
function compareItems(now,before){
  const a=itemAmounts(now),b=itemAmounts(before);
  if(!a||!b)return {items:null,residue:null};
  const items=[...new Set([...a.keys(),...b.keys()])].flatMap(k=>{
    const n=a.get(k),p=b.get(k),{kind,label}=n??p;
    const before=p?.amount??0,after=n?.amount??0,diff=calc(after-before);
    return diff?[{kind,label,before,after,diff}]:[];
  }).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)||a.label.localeCompare(b.label,'zh-Hant'));
  return {items,residue:calc(now.net-before.net-items.reduce((n,i)=>n+i.diff,0))};
}
function report(source,ym,currentRows){
  const prev=previousMonth(ym);
  if(!prev)return {ym,prev,rows:[]};
  const old=source.months?.[prev]??{},now=source.months?.[ym]??{};
  const people=new Map((source.employees??[]).map(e=>[e.id,e.name]));
  const eligible=new Map(currentRows.filter(r=>r.include).map(r=>[r.id,r]));
  const all=new Set([...eligible.keys(),...Object.keys(now).filter(id=>settled(now[id])),...Object.keys(old).filter(id=>settled(old[id]))]);
  const rows=[...all].map(id=>{
    const active=eligible.get(id), current=settled(now[id]),prior=settled(old[id]);
    const canEstimate=active&&!active.locked&&now[id]?.confirmed!==true&&!active.conflict&&(!active.issues?.length)&&!active.c?.settlementBlocked&&(active.attendance||active.adjustments);
    const estimate=!current&&canEstimate?pair(active.c):null;
    const next=current??estimate;
    const name=next?.payrollIdentity?.name||prior?.payrollIdentity?.name||people.get(id)||active?.name||'姓名未記錄';
    const state=current?'已確認':estimate?'本月試算，未確認':active?(active.issues?.length?'本月有待辦，暫不比較':'本月尚無可比較金額'):'本月沒有已確認或可比較資料';
    const last=prior?'上月已確認':old[id]?.confirmed?'上月確認紀錄不完整':old[id]?'上月尚未確認':'上月沒有已確認紀錄';
    const diff=next&&prior?calc(next.net-prior.net):null;
    return {id,name,state,last,navigate:!!active,isDraft:!!estimate,before:prior?.net??null,after:next?.net??null,diff,...(diff==null?{items:null,residue:null}:compareItems(next,prior))};
  }).sort((a,b)=>Number(b.diff!=null)-Number(a.diff!=null)||Math.abs(b.diff??0)-Math.abs(a.diff??0)||String(a.name).localeCompare(String(b.name),'zh-Hant')||a.id.localeCompare(b.id));
  return {ym,prev,rows};
}
const money=n=>new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2}).format(n);
const signed=n=>(n>0?'+':'')+money(n)+' 元';
const lockWatch=new WeakSet();
function mount(parent,result,go){
  if(!lockWatch.has(parent)){
    const body=parent.ownerDocument.body;
    const Observer=parent.ownerDocument.defaultView.MutationObserver;
    new Observer(()=>{if(body.classList.contains('data-locked'))parent.replaceChildren();})
      .observe(body,{attributes:true,attributeFilter:['class']});
    lockWatch.add(parent);
  }
  const filter=parent.querySelector('select')?.value??'changed';
  const opened=new Set([...parent.querySelectorAll('details[open][data-person]')].map(d=>d.dataset.person));
  parent.replaceChildren();
  const d=parent.ownerDocument;
  function add(node,tag,text){const item=d.createElement(tag);if(text!=null)item.textContent=text;node.append(item);return item;}
  const {ym,prev,rows}=result;
  if(!prev||!rows.length){add(parent,'p','目前沒有可比對的薪資紀錄。');return;}
  add(parent,'p',prev+' 已確認金額 → '+ym+' 金額。本月未確認的試算僅供核對，不可當付款依據。缺資料不當作 0 元。');
  const comparable=rows.filter(x=>x.diff!==null), drafts=comparable.filter(x=>x.isDraft).length;
  const differs=x=>x.diff!==null&&(x.diff!==0||x.items?.length);
  add(parent,'p','可比較 '+comparable.length+' 人（本月試算 '+drafts+' 人）｜有變動 '+comparable.filter(differs).length+' 人｜資料不足 '+(rows.length-comparable.length)+' 人');
  const label=add(parent,'label','顯示 '),select=add(label,'select');
  select.setAttribute('aria-label','顯示月薪差異');
  for(const [key,name] of [['changed','有變動'],['all','所有員工'],['missing','資料不足']]){const o=add(select,'option',name);o.value=key;}
  select.value=filter;
  const output=add(parent,'div');
  function draw(restore){
    output.replaceChildren();
    const visible=rows.filter(x=>select.value==='all'||(select.value==='missing'?x.diff===null:differs(x)));
    if(!visible.length){add(output,'p',select.value==='changed'?'目前沒有可比較的差異。可切到「資料不足」查看缺少哪一個月。':'沒有符合的員工。');return;}
    for(const x of visible){
      const card=add(output,'details');card.dataset.person=x.id;card.open=restore&&opened.has(x.id);card.style.margin='0.6rem 0';
      add(card,'summary',x.name+'｜'+(x.diff==null?'不可比較':x.diff===0&&x.items?.length?'實發不變，項目有變動':'實發差 '+signed(x.diff))+(x.isDraft?'（試算）':''));
      add(card,'p','上月 '+(x.before==null?'—':money(x.before)+' 元')+'（'+x.last+'） → 本月 '+(x.after==null?'—':money(x.after)+' 元')+'（'+x.state+'）');
      if(x.diff!=null){
        if(x.items==null)add(card,'p','已保存的金額明細不完整，無法拆分差額。');
        else if(x.items.length){
          const list=add(card,'ul');
          for(const i of x.items)add(list,'li',i.kind+'・'+i.label+'：'+money(Math.abs(i.before))+' → '+money(Math.abs(i.after))+' 元（對實發影響 '+signed(i.diff)+'）');
        }
        if(x.residue)add(card,'p','另有 '+signed(x.residue)+' 未能從明細對應，請查看本月薪資單核對。');
      }
      if(x.navigate){const b=add(card,'button','查看本月薪資單');b.type='button';b.className='btn ghost sm';b.addEventListener('click',()=>go(x.id));}
    }
  }
  select.addEventListener('change',()=>draw(false));draw(true);
}
const api={previousMonth,report,mount};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BhcsMonthDifferences=api;
})(typeof window==='undefined'?globalThis:window);
