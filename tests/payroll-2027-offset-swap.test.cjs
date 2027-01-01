'use strict';
// 2027 年薪資：逐筆抵充、15 分鐘合計、國定假日與週六對調、更正出勤留紀錄。全部是合成資料。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const src=html.split('<script>')[1].split('</script>')[0];
const makeNode=()=>({value:'',html:'',options:[],style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},addEventListener(){},setAttribute(){},appendChild(o){this.options.push(o);},querySelector(){return null;},querySelectorAll(){return[];},set innerHTML(v){this.html=v;},get innerHTML(){return this.html;}});
const nodes=new Map(),get=id=>nodes.get(id)??(nodes.set(id,makeNode()),nodes.get(id));
let answer=null,asked=[];
const c=vm.createContext({confirm:()=>true,prompt:(m,d)=>{asked.push([m,d]);return typeof answer==='function'?answer(m,d):answer;},document:{createElement:()=>makeNode(),getElementById:get,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(){},classList:{add(){},remove(){}}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout,Intl,URL,location:{hash:'',origin:'http://127.0.0.1'},navigator:{}});
vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),c);
const run=s=>vm.runInContext(s,c),J=s=>JSON.parse(run('JSON.stringify('+s+')')??'null');
const month=(y,m)=>{get('pYear').value=String(y);get('pMonth').value=String(m);};
month(2027,1);
run(`localDB.ready=true;save=()=>true;renderDet=()=>{};renderAtt=()=>{};openAbs=()=>{};refreshAbs=()=>{};let msgs=[];toast=m=>msgs.push(m);let logs=[];addLog=(...x)=>logs.push(x);
const staff=(id,mode)=>{const e={id,name:'合成'+id,payType:'monthly',hire:'2022-01-01',base:36000,perfect:1000,wagePerfect:true,lateGrace:15,lateePolicy:'annualOffset',lateFallback:'both',leaveSystem:'cal',fullTimeMonthly:true,sched:defaultSched()};
 for(let i=1;i<=5;i++)e.sched['d'+i]={type:'work',start:'14:00',end:'22:00'};
 e.sched.d6={type:'rest',start:'09:00',end:'12:00'};e.mode=mode;return e;};
const targets={'02-06':'02-09','02-07':'02-10','02-28':'03-01','04-04':'04-06','05-01':'04-30','10-10':'10-11','12-25':'12-24'};
const setPlan=(e,edit)=>{const plan=calendarDefaultDraft(e);plan.rows.filter(x=>x.mode==='substitute').forEach(x=>{x.target='2027-'+targets[x.source.slice(5)];x.note='合成約定';});plan.coverage='lsa';plan.regularSchedule=true;edit?.(plan);recordCalendarPlan(e,plan);};
const fill=(e,ym)=>{state.months={};det={id:e.id,kind:'day'};genDays();const r=mrec(e.id,ym);
 r.days.filter(d=>d.status==='pending').forEach(d=>Object.assign(d,{status:'work',kind:'work',punches:2,in:'14:00',out:'22:00',wh:480}));
 r.schoolPay={ym,mode:e.mode,start:'',end:'',allowance:e.mode==='academic'?4000:0,attendance:1000,cut:1000,basis:'合成資料',fridays:[],bonus:null,bonusNote:'',bonusBasis:''};return r;};
const settle=(e,ym,r)=>{recordCalendarReview(e,ym,r,'查核','測試','noneThisMonth',false);verifiedLeaveClose(ym,{pending:0,needsProof:0,approved:0,unknown:0},Date.now());
 for(let k=0;k<4;k++)for(const x of computeLive(e,ym,r).reviews)(r.reviews??={})[x.key]={d:'ok',v:x.sig,t:1};
 const c=computeLive(e,ym,r);return {net:c.net,perfect:val(c.earnings,'全勤獎金'),late:val(c.deducts,'遲到/早退扣薪'),personal:val(c.deducts,'事假扣薪'),annualMin:Math.round(c.leave.annualH*60),left:c.late.totalMin,ok:setConfirm(e.id,true),msg:msgs.at(-1),blocks:c.leavePayrollBlocks};};
const g=staff('A','standard');state.employees=[g];setPlan(g);
const ym='2027-01',day='2027-01-06',day2='2027-01-13';var r,i;
const idx=d=>r.days.findIndex(x=>x.date===d);`);
const ok=(label,o,want)=>{for(const k of Object.keys(want))assert.deepEqual(o[k],want[k],label+' '+k+' '+JSON.stringify(o));assert.equal(o.ok,true,label+' 可確認 '+JSON.stringify(o));};

run("r=fill(g,ym)");ok('正常月',J('settle(g,ym,r)'),{net:37000,perfect:1000,late:0});
for(const [m,perfect,late] of [[15,1000,0],[16,0,40],[20,0,50]]){run(`r=fill(g,ym);r.lateEvents=[{date:day,late:${m},early:0}]`);ok('遲到 '+m,J('settle(g,ym,r)'),{perfect,late});}

// 抵特休預設只抵超過 15 分鐘的部分，其餘仍記為遲到。
answer=(m,d)=>d;asked=[];run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'annual')");
assert.equal(asked[0][1],'5');assert.deepEqual(J('r.absChoice[day]'),{type:'annual',hours:5/60,min:5,of:20});
ok('遲到 20 抵 5',J('settle(g,ym,r)'),{perfect:1000,late:0,annualMin:5,left:15});
answer='20';run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'annual')");
ok('改抵整筆',J('settle(g,ym,r)'),{perfect:1000,late:0,annualMin:20,left:0});
for(const bad of ['0','21','3.5','abc']){answer=bad;run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'annual')");assert.deepEqual(J('r.absChoice'),{},bad);}
answer=null;run("setAbs(g.id,'part',day,-1,'annual')");assert.deepEqual(J('r.absChoice'),{},'取消不寫入');

// 出勤改了，舊核定就失效。
answer=(m,d)=>d;run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'annual');r.lateEvents[0].late=30");
assert.match(run("calendarMonthIssues(g,ym,r,true).join()"),/缺勤分鐘已變更/);

// 批次：先抵早發生的，抵到剩 15 分鐘為止。
run("r=fill(g,ym);r.lateEvents=[{date:day,late:12,early:0},{date:day2,late:10,early:8}];logs=[];quickAnnualBatch()");
assert.deepEqual(J("Object.entries(r.absChoice).map(([d,x])=>[d,x.min,x.of??null])"),[['2027-01-06',12,null],['2027-01-13',3,18]]);
ok('批次',J('settle(g,ym,r)'),{perfect:1000,late:0,annualMin:15,left:15});
run("r=fill(g,ym);r.lateEvents=[{date:day,late:15,early:0}];quickAnnualBatch()");assert.deepEqual(J('r.absChoice'),{},'15 分鐘以內不用抵');
// 特休不足以抵到 15 分鐘以內時整個人不抵。
run("r=fill(g,ym);g.annualReserve={days:30,from:ym};r.lateEvents=[{date:day,late:20,early:0}];quickAnnualBatch()");assert.deepEqual(J('r.absChoice'),{});

// 有保留 7 天自排特休的員工：維持遲到早退、部分抵充都能確認。
run("r=fill(g,ym);g.annualReserve={days:7,from:ym};r.lateEvents=[{date:day,late:5,early:0}];setAbs(g.id,'part',day,-1,'late')");ok('保留＋遲到 5',J('settle(g,ym,r)'),{perfect:1000,late:0});
run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'late')");ok('保留＋遲到 20',J('settle(g,ym,r)'),{perfect:0,late:50});
run("r=fill(g,ym);r.lateEvents=[{date:day,late:20,early:0}];setAbs(g.id,'part',day,-1,'annual')");ok('保留＋抵 5',J('settle(g,ym,r)'),{perfect:1000,annualMin:5});
run("delete g.annualReserve");

// 超過 120 分鐘：人工審批為事假。
run("r=fill(g,ym);r.lateEvents=[{date:day,late:0,early:180}];setAbs(g.id,'part',day,-1,'personal',true)");ok('早退 180 事假',J('settle(g,ym,r)'),{perfect:0,late:0,personal:450});
run("r=fill(g,ym);r.lateEvents=[{date:day,late:0,early:180}]");assert.match(run("calendarMonthIssues(g,ym,r,true).join()+computeLive(g,ym,r).leavePayrollBlocks.join()"),/尚未完成逐日人工審批/);

// 事假與遲到合計 15 分鐘以內，全勤照發；事假時間仍不給薪。
run("r=fill(g,ym);r.lateEvents=[{date:day2,late:5,early:0}];i=idx(day);r.days[i].status='personal';r.days[i].hours=10/60;");ok('事假 10＋遲到 5',J('settle(g,ym,r)'),{perfect:1000,late:0,personal:25});
run("r=fill(g,ym);r.lateEvents=[{date:day2,late:6,early:0}];i=idx(day);r.days[i].status='personal';r.days[i].hours=10/60;");ok('事假 10＋遲到 6',J('settle(g,ym,r)'),{perfect:0,late:15,personal:25});
// 2026 年算法不變：任何一般事假仍列全勤扣減。
month(2026,12);run("r=fill(g,'2026-12');i=r.days.findIndex(x=>x.date==='2026-12-02');r.days[i].status='personal';r.days[i].hours=10/60;");
assert.equal(J("computeLive(g,'2026-12',r).reviews.find(x=>x.key==='perfect')?.amt"),1000);
month(2027,1);

// 國定假日與週六對調：週五元旦改為休息日，週六放國定假日。
run("const swap=(p,source,other)=>{const x=p.rows.find(x=>x.source===source);Object.assign(x,{mode:'swap',...calendarSwapPair(b,source,other),consent:true,note:'勞動契約約定，合成'});};const b=staff('B','academic');state.employees=[b];setPlan(b,p=>swap(p,'2027-01-01','2027-01-02'))");
assert.deepEqual(J("[schedFor(b,'五','2027-01-01'),schedFor(b,'六','2027-01-02'),[...employeeHolidaySet(b,ym)].filter(d=>d>'2027')].map(x=>Array.isArray(x)?x:[x.type,x.start,x.end,x.swapped])"),[['rest','09:00','12:00','toRest'],['work','14:00','22:00','toWork'],['2027-01-02']]);
run("r=fill(b,ym)");assert.deepEqual(J("r.days.slice(0,2).map(d=>[d.date,d.status])"),[['2027-01-02','holiday'],['2027-01-04','work']]);
// 週五照週六課表上 3 小時：打卡匯入即判為休息日出勤，依休息日計給。
run("const pu=derivePunch({'2027-01-01':{times:['09:00','12:00'],whMin:180},'2027-01-02':{times:[],whMin:0}},b)");
assert.deepEqual(J("pu.days.map(d=>[d.date,d.kind,d.status])"),[['2027-01-01','rest','work'],['2027-01-02','work','holiday']]);
run("r.days.unshift({...pu.days[0]})");
let s=J("(()=>{const c=computeLive(b,ym,r);return {ot:dayAgg(b,r).ot,issues:calendarMonthIssues(b,ym,r,true),school:schoolSplit(b,ym,r,employment(b,ym)).fridays}})()");
assert.deepEqual(s,{ot:[{type:'rest',hours:3,date:'2027-01-01'}],issues:[],school:['2027-01-01']});
ok('對調月',J('settle(b,ym,r)'),{perfect:1000,late:0});
// 已確認後不能再改這兩天。
assert.throws(()=>run("recordCalendarPlan(b,calendarDefaultDraft(b))"),/已確認薪資/);
// 課輔／行政的加班費同樣用休息日級距。
run("const k=staff('K','standard');state.employees=[k];setPlan(k,p=>{const x=p.rows[0];Object.assign(x,{mode:'swap',...calendarSwapPair(k,x.source,'2027-01-02'),consent:true,note:'合成約定'});});r=fill(k,ym);r.days.unshift({...pu.days[0]})");
assert.equal(J("computeLive(k,ym,r).ot?.pay??val(computeLive(k,ym,r).earnings,'加班費')"),Math.round(37000/240*(2*4/3+5/3)));
ok('課輔對調月',J('settle(k,ym,r)'),{perfect:1000});
// 國定假日落在週六：休息日改到同週週五，假日維持週六。
run("state.months={};setPlan(k,p=>{const x=p.rows.find(x=>x.source==='2027-12-25');Object.assign(x,{mode:'swap',...calendarSwapPair(k,x.source,'2027-12-24'),consent:true,note:'合成約定'});})");
assert.deepEqual(J("[schedFor(k,'五','2027-12-24').type,schedFor(k,'六','2027-12-25').type,[...employeeHolidaySet(k,'2027-12')].filter(d=>d>'2027'),employeeHolidayName(k,'2027-12-25')]"),['rest','work',['2027-12-25'],'行憲紀念日（休息日對調至 2027-12-24）']);
// 不合規則的對調一律擋下。
const bad=(source,other,why,extra='')=>assert.throws(()=>run(`setPlan(k,p=>{const x=p.rows.find(x=>x.source==='${source}');Object.assign(x,{mode:'swap',...(calendarSwapPair(k,x.source,'${other}')||{target:'',rest:''}),consent:true,note:'合成'});${extra}})`),why,source+other);
bad('2027-01-01','2027-01-09',/同一週/);bad('2027-01-01','2027-01-03',/原休息日/);bad('2027-02-05','2027-02-06',/本身也是國定假日/);bad('2027-01-01','',/另一天/);
bad('2027-01-01','2027-01-02',/勾選同意/,'x.consent=false');bad('2027-01-01','2027-01-02',/依據/,"x.note=''");
bad('2027-12-25','2027-12-24',/重複使用/,"p.rows.find(y=>y.source==='2027-10-10').target='2027-12-24'");
run("const h={...staff('H','standard'),payType:'hourly',rate:210};");assert.match(run("calendarSwapIssue(h,{source:'2027-01-01',target:'2027-01-02',rest:'2027-01-01',consent:true,note:'x'})"),/計時/);
run("calendarDialog={eid:k.id}");assert.deepEqual(J("['2027-01-01','2027-12-25','2027-02-05','2027-10-10'].map(d=>calendarSwapSuggest(k,d))"),['2027-01-02','2027-12-24','','']);run("calendarDialog=null");

// 更正出勤：須寫原因，原始紀錄留著，異動紀錄有前後值。
run("state.employees=[g];r=fill(g,ym);openDet=null;det={id:g.id,kind:'day'};i=idx(day);logs=[]");
answer=null;run("editDet(i,'in','14:05')");assert.equal(run("r.days[i].in"),'14:00','取消就不改');
answer='';run("editDet(i,'in','14:05')");assert.equal(run("r.days[i].in"),'14:00','沒寫原因不改');
answer='漏打卡，已向本人確認';asked=[];run("editDet(i,'in','14:05');editDet(i,'out','22:10')");
assert.equal(asked.length,1,'同一天只問一次');
assert.deepEqual(J("[r.days[i].orig.in,r.days[i].orig.out,r.days[i].in,r.days[i].out,r.days[i].fixes.length,r.days[i].fixes[0].why]"),['14:00','22:00','14:05','22:10',1,'漏打卡，已向本人確認']);
assert.match(run("logs.filter(x=>x[0]==='更正出勤').map(x=>x[1]).join('|')"),/14:00–22:00 → .*14:05–22:00；原因：漏打卡/);
// 未打卡待確認的第一次歸類不算更正，不問原因但留紀錄。
run("const p0=idx(day2);Object.assign(r.days[p0],{status:'pending',in:'',out:'',wh:0,punches:0});");asked=[];run("editDet(p0,'status','personal')");
assert.equal(asked.length,0);assert.equal(run("r.days[p0].orig??null"),null);assert.match(run("logs.at(-1)[1]"),/待確認.*→ 事假/);
console.log('PASS 2027 offsets, 15-minute pool, holiday/rest swap, correction trail');
