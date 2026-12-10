/* 年度出缺勤：只讀鎖定的薪資快照，不讀草稿或現行班表。 */
(function(root){
'use strict';
const TYPES={sick:'病假',protectedSick:'受保護病假',menstrual:'生理假',personal:'事假',family:'家庭照顧假',carePersonal:'照顧家人事假',paidLeave:'照給請假',annual:'特休',typhoon:'天災停班'};
const REST='休息日加班出勤差額';
const sources={rest:'休息日（另核）',short:'缺勤核定',legacyLate:'遲到早退抵特休',legacyLatePending:'抵特休待核定',leave:'請假'};
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:0;
const yearKey=y=>typeof y==='string'&&/^[1-9][0-9]{3}$/.test(y);
function day(date,ym){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(ym+'-'))return '';
  const d=new Date(date+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date?date:'';
}
function summarizeMonth(snapshot,ym){
  const detail=snapshot.slipAttendance;
  const lateKnown=Array.isArray(detail?.late),leaveKnown=Array.isArray(detail?.leave);
  const dailyLate=new Map(),late={late:0,early:0,lateDays:0,earlyDays:0,restLate:0,restEarly:0,unknown:0,undated:false};
  for(const x of lateKnown?detail.late:[]){
    const l=positive(x?.late),e=positive(x?.early),unknown=Math.max(0,positive(x?.m)-l-e);
    if(!l&&!e&&!unknown)continue;
    const date=day(x.date,ym),rest=x.mark===REST;
    if(!date)late.undated=true;
    const key=JSON.stringify([date,rest]);
    const row=dailyLate.get(key)??{date,rest,late:0,early:0,unknown:0};
    row.late+=l;row.early+=e;row.unknown+=unknown;dailyLate.set(key,row);
  }
  for(const d of dailyLate.values()){
    late.unknown+=d.unknown;
    if(d.rest){late.restLate+=d.late;late.restEarly+=d.early;continue;}
    late.late+=d.late;late.early+=d.early;
    if(d.date&&d.late)late.lateDays++;
    if(d.date&&d.early)late.earlyDays++;
  }
  const dailyLeave=[],groups=new Map(),fullSeen=new Set();
  for(const x of leaveKnown?detail.leave:[]){
    if(!Object.hasOwn(TYPES,x?.type)||!positive(x.h))continue;
    const date=day(x.date,ym),source=Object.hasOwn(sources,x.source)?x.source:'leave';
    const full=x.full===true&&!!date&&source!=='rest'&&source!=='legacyLatePending';
    dailyLeave.push({date,type:x.type,source,full,min:x.h*60});
    if(source==='rest'||source==='legacyLatePending')continue;
    const g=groups.get(x.type)??{type:x.type,days:0,min:0,undated:false};
    if(!date)g.undated=true;
    const key=date+'|'+x.type;
    if(full){if(!fullSeen.has(key)){g.days++;fullSeen.add(key);}}
    else g.min+=x.h*60;
    groups.set(x.type,g);
  }
  return {ym,lateKnown,leaveKnown,late,leave:[...groups.values()],dailyLate:[...dailyLate.values()].sort((a,b)=>a.date.localeCompare(b.date)),
    dailyLeave:dailyLeave.sort((a,b)=>a.date.localeCompare(b.date)),
    otMinutes:Number.isFinite(snapshot.ot?.hours)&&snapshot.ot.hours>=0?snapshot.ot.hours*60:null,
    annualBalance:Number.isFinite(snapshot.annualLeft)?snapshot.annualLeft:null};
}
function buildReport(source,year){
  if(!yearKey(year))return [];
  const byId=new Map();
  const names=new Map((source.employees??[]).map(e=>[e.id,e.name]));
  for(const ym of Object.keys(source.months??{}).filter(k=>new RegExp('^'+year+'-(0[1-9]|1[0-2])$').test(k)).sort()){
    for(const [id,row] of Object.entries(source.months[ym]??{})){
      const snapshot=row?.snapshot;
      if(row?.confirmed!==true||!snapshot||typeof snapshot!=='object'||!Number.isFinite(snapshot.net))continue;
      const p=byId.get(id)??{id,name:'',months:[]};
      p.name=snapshot.payrollIdentity?.name||p.name||names.get(id)||'姓名未記錄';
      p.months.push(summarizeMonth(snapshot,ym));byId.set(id,p);
    }
  }
  return [...byId.values()].sort((a,b)=>String(a.name).localeCompare(String(b.name),'zh-Hant')||a.id.localeCompare(b.id)).map(p=>{
    const leave=new Map(),total={late:0,early:0,lateDays:0,earlyDays:0,restLate:0,restEarly:0,unknown:0};
    let lateMonths=0,leaveMonths=0,otMonths=0,otMinutes=0,undated=false;
    for(const m of p.months){
      if(m.lateKnown){lateMonths++;for(const key of Object.keys(total))total[key]+=m.late[key];undated||=m.late.undated;}
      if(m.leaveKnown){leaveMonths++;for(const g of m.leave){
        const q=leave.get(g.type)??{type:g.type,days:0,min:0,undated:false};
        q.days+=g.days;q.min+=g.min;q.undated||=g.undated;leave.set(g.type,q);
      }}
      if(m.otMinutes!=null){otMonths++;otMinutes+=m.otMinutes;}
    }
    const last=p.months.at(-1);
    return {...p,total,leave:[...leave.values()],lateMonths,leaveMonths,otMonths,otMinutes,undated,
      balance:last.annualBalance,balanceMonth:last.ym};
  });
}
const formatNumber=n=>Number(Number(n).toFixed(2)).toLocaleString('zh-TW');
const duration=m=>Math.abs(m)>=60?formatNumber(Math.trunc(m/60))+' 小時'+(m%60>0.00001?' '+formatNumber(m%60)+' 分':''):formatNumber(m)+' 分';
const leaveText=g=>[g.days?formatNumber(g.days)+' 天':'',g.min?duration(g.min):''].filter(Boolean).join('＋')+(g.undated?'（部分日期未記錄）':'');
const csvCell=x=>{let t=String(x??'');if(/^[=+\-@\t\r]/.test(t))t="'"+t;return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;};
/* 全員 × 假別：與個人年度統計同一份 buildReport 結果，不另外計算。 */
function leaveSummary(people){
  const used=new Set(people.flatMap(p=>p.leave.map(g=>g.type)));
  const types=Object.keys(TYPES).filter(t=>used.has(t));
  const months=[...new Set(people.flatMap(p=>p.months.map(m=>m.ym)))].sort();
  const rows=people.map(p=>({id:p.id,name:p.name,months:p.months.length,leaveMonths:p.leaveMonths,
    cells:Object.fromEntries(p.leave.map(g=>[g.type,g])),late:p.lateMonths?p.total.late:null,early:p.lateMonths?p.total.early:null,balance:p.balance}));
  return {types,months,rows};
}
const leaveAmount=g=>g?g.days*8*60+g.min:0;
function leaveSummaryCsv(summary,year){
  const head=['年度','員工','已確認月數',...summary.types.flatMap(t=>[TYPES[t]+'（天）',TYPES[t]+'（分鐘）']),'平日遲到（分鐘）','平日早退（分鐘）','最近確認特休餘額（天）'];
  const lines=summary.rows.map(r=>[year,r.name,r.months,...summary.types.flatMap(t=>[r.cells[t]?.days??0,r.cells[t]?Number(r.cells[t].min.toFixed(2)):0]),r.late??'未記錄',r.early??'未記錄',r.balance??'未記錄']);
  return '\ufeff'+[head,...lines].map(a=>a.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
function mount(container,year,source){
  if(!container)return;
  const selection=container.querySelector('select')?.value;
  const opened=[...container.querySelectorAll('details[open][data-month]')].map(x=>x.dataset.month);
  container.replaceChildren();
  const d=container.ownerDocument,make=(tag,text)=>{const x=d.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const people=buildReport(source,year);
  if(!people.length){container.append(make('p','本年度沒有已確認的薪資紀錄。'));return;}
  const caption=make('label','查看員工 '), select=make('select'), out=make('div');
  select.setAttribute('aria-label','查看員工');
  const duplicates=new Map(), seen=new Map();
  for(const p of people)duplicates.set(p.name,(duplicates.get(p.name)||0)+1);
  for(const p of people){
    const i=(seen.get(p.name)||0)+1;seen.set(p.name,i);
    const o=make('option',p.name+(duplicates.get(p.name)>1?'（同名 '+i+'）':''));o.value=p.id;select.append(o);
  }
  function txt(parent,tag,text){const node=make(tag,text);parent.append(node);return node;}
  const summary=leaveSummary(people),board=make('section'),filter=make('select'),download=make('button','下載總表 CSV'),tableHost=make('div');
  const previousFilter=container.dataset.leaveFilter||'';
  board.className='annual-leave-board';board.setAttribute('aria-label','全員假別總表');
  txt(board,'h4',year+' 年全員假別總表');
  txt(board,'p','計入已確認月份：'+summary.months.map(m=>Number(m.slice(5))+' 月').join('、')+'。未確認的月份不計入；整天假以天計，其餘以實際時間計。');
  const bar=txt(board,'p'),filterLabel=make('label','假別 ');
  filter.setAttribute('aria-label','篩選假別');
  for(const [value,label] of [['','全部假別'],...summary.types.map(t=>[t,TYPES[t]])]){const o=make('option',label);o.value=value;filter.append(o);}
  if(summary.types.includes(previousFilter))filter.value=previousFilter;
  download.type='button';download.className='btn ghost sm';download.style.marginLeft='8px';
  filterLabel.append(filter);bar.append(filterLabel,download);board.append(tableHost);
  function renderBoard(){
    container.dataset.leaveFilter=filter.value;tableHost.replaceChildren();
    const types=filter.value?[filter.value]:summary.types;
    let rows=summary.rows;
    if(filter.value)rows=rows.filter(r=>r.cells[filter.value]).sort((a,b)=>leaveAmount(b.cells[filter.value])-leaveAmount(a.cells[filter.value]));
    if(!summary.types.length){txt(tableHost,'p','本年度已確認月份沒有請假紀錄。');return;}
    if(!rows.length){txt(tableHost,'p','沒有人請'+TYPES[filter.value]+'。');return;}
    const wrap=txt(tableHost,'div'),table=txt(wrap,'table'),head=txt(txt(table,'thead'),'tr'),body=txt(table,'tbody');
    wrap.className='tbl-wrap';table.className='data';
    for(const h of ['員工','已確認月數',...types.map(t=>TYPES[t]),...(filter.value?[]:['平日遲到','平日早退'])])txt(head,'th',h);
    for(const r of rows){
      const tr=txt(body,'tr'),name=txt(txt(tr,'td'),'button',r.name);
      name.type='button';name.className='btn ghost tiny';name.title='查看 '+r.name+' 的逐月明細';
      name.onclick=()=>{select.value=r.id;select.onchange();caption.scrollIntoView?.({block:'nearest'});};
      txt(tr,'td',r.months+(r.leaveMonths<r.months?'（'+(r.months-r.leaveMonths)+' 個月無請假明細）':''));
      for(const t of types)txt(tr,'td',r.cells[t]?leaveText(r.cells[t]):'—');
      if(!filter.value){txt(tr,'td',r.late==null?'未記錄':duration(r.late));txt(tr,'td',r.early==null?'未記錄':duration(r.early));}
    }
  }
  filter.onchange=renderBoard;
  download.onclick=()=>{
    const view=d.defaultView,link=make('a');
    link.href=view.URL.createObjectURL(new view.Blob([leaveSummaryCsv(summary,year)],{type:'text/csv;charset=utf-8'}));
    link.download='百宏_'+year+'_全員假別總表.csv';d.body.append(link);link.click();link.remove();
    view.setTimeout(()=>view.URL.revokeObjectURL(link.href),1000);
  };
  caption.append(select);container.append(board,make('h4','個人年度明細'),caption,out);
  if(people.some(p=>p.id===selection))select.value=selection;
  renderBoard();
  function lateText(q){
    return '平日遲到 '+duration(q.late)+'（'+q.lateDays+' 天）、早退 '+duration(q.early)+'（'+q.earlyDays+' 天）'+
      (q.undated?'；有缺日期，天數僅計有日期項目':'')+(q.unknown?'；另有 '+duration(q.unknown)+' 未拆分':'')+
      '。休息日加班出勤差額另列：遲到 '+duration(q.restLate)+'、早退 '+duration(q.restEarly)+'。';
  }
  function render(p,restore){
    out.replaceChildren();
    txt(out,'p',year+' 年｜已確認 '+p.months.length+' 個月。平日與休息日分開，分鐘為已存考勤，不等於扣薪分鐘。');
    const q={...p.total,undated:p.undated};
    txt(out,'p',p.lateMonths?'已存遲到／早退明細（'+p.lateMonths+'／'+p.months.length+' 個月）：'+lateText(q):'舊薪資單未保存遲到／早退逐日明細。');
    txt(out,'p',p.leaveMonths?'已存請假明細（'+p.leaveMonths+'／'+p.months.length+' 個月）：'+(p.leave.length?p.leave.map(g=>TYPES[g.type]+' '+leaveText(g)).join('；'):'無請假紀錄。'):'舊薪資單未保存請假逐日明細。');
    txt(out,'p','加班：'+(p.otMonths?duration(p.otMinutes)+'（'+p.otMonths+'／'+p.months.length+' 個月有紀錄）':'未記錄')+
      '｜ '+p.balanceMonth+' 已確認特休餘額：'+(p.balance==null?'未記錄':formatNumber(p.balance)+' 天'));
    for(const m of [...p.months].reverse()){
      const dd=txt(out,'details');dd.dataset.month=m.ym;
      if(restore&&opened.includes(m.ym))dd.open=true;
      txt(dd,'summary',m.ym+'｜逐月明細');dd.style.margin='0.45rem 0';
      txt(dd,'p',m.lateKnown?lateText(m.late):'遲到／早退逐日明細未記錄。');
      txt(dd,'p','加班：'+(m.otMinutes==null?'未記錄':duration(m.otMinutes))+'｜特休餘額：'+(m.annualBalance==null?'未記錄':formatNumber(m.annualBalance)+' 天'));
      if(m.dailyLate.length){
        const list=txt(dd,'ul');
        for(const e of m.dailyLate)txt(list,'li',(e.date||'日期未記錄')+'｜'+(e.rest?'休息日加班':'平日')+'｜遲到 '+duration(e.late)+'，早退 '+duration(e.early)+(e.unknown?'，未拆分 '+duration(e.unknown):''));
      }
      if(m.dailyLeave.length){
        const list=txt(dd,'ul');
        for(const e of m.dailyLeave)txt(list,'li',(e.date||'日期未記錄')+'｜'+TYPES[e.type]+'｜'+(e.full?'1 天':duration(e.min))+'｜'+sources[e.source]);
      }else txt(dd,'p',m.leaveKnown?'本月無請假紀錄。':'請假逐日明細未記錄。');
    }
  }
  select.onchange=()=>render(people.find(p=>p.id===select.value)||people[0],false);
  render(people.find(p=>p.id===select.value)||people[0],true);
}
const api={buildReport,mount,leaveSummary,leaveSummaryCsv};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BhcsAnnualAttendance=api;
})(typeof window==='undefined'?globalThis:window);
