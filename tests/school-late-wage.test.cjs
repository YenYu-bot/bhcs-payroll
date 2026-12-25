'use strict';
// 工作規則第 21 條：學科班逾 15 分鐘，取消全勤，平日遲到早退也按分鐘扣薪。全部使用合成資料。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script>')[1].split('</script>')[0];
const end=src.indexOf('function bootUI()');
assert(end>0);
const blank=()=>({value:'',style:{},innerHTML:'',classList:{add(){},remove(){}},addEventListener(){},appendChild(){},querySelector(){return null;},querySelectorAll(){return [];}});
const nodes=new Map(),get=id=>nodes.get(id)||nodes.set(id,blank()).get(id);
const context=vm.createContext({confirm:()=>true,document:{getElementById:get,createElement:()=>blank(),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(){}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout,setInterval,clearInterval,Intl,location:{origin:'http://127.0.0.1'}});
vm.runInContext(src.slice(0,end),context);
const run=s=>vm.runInContext(s,context),read=s=>JSON.parse(run('JSON.stringify((()=>{'+s+'})())'));
get('pYear').value='2026';get('pMonth').value='12';
run(`
localDB.ready=true;save=()=>true;addLog=()=>{};toast=()=>{};renderSlips=renderAtt=()=>{};
const at=(c,l)=>c.earnings.concat(c.deducts).find(x=>x[0]===l)?.[1];
const money=c=>[at(c,'全勤獎金'),at(c,'遲到/早退扣薪'),c.gross-at(c,'遲到/早退扣薪')];
// 逐日分鐘；星期二起的三個一般工作日
const day=(ym,i)=>ym+'-'+['08','09','10'][i];
function setup(late,{ym='2026-12',mode='academic',cfg={},emp={}}={}){
 state={version:3,settings:DEF_SETTINGS(),employees:[],months:{}};
 const e={id:'fixture',name:'合成測試',payType:'monthly',base:35000,perfect:1000,summer:0,otFixed:0,labor:0,health:0,fixedItems:[],hire:'2024-01-01',leaveSystem:'cal',yearEnd:'defer',lateePolicy:'annualOffset',lateFallback:'both',sched:defaultSched(),...emp};
 for(let i=1;i<=5;i++)e.sched['d'+i]={type:'work',start:'09:00',end:'17:00'};
 state.employees.push(e);const r=mrec(e.id,ym);
 r.schoolPay={ym,mode,start:'',end:'',allowance:0,attendance:1000,cut:1000,basis:'合成資料',fridays:[],bonus:null,bonusNote:'',bonusBasis:'',...cfg};
 r.lateEvents=late.map((m,i)=>({date:day(ym,i),late:m,early:0}));
 r.days=late.map((m,i)=>({date:day(ym,i),wk:wkOf(day(ym,i)),kind:'work',status:'work',hours:7}));
 return {e,r,ym,calc:()=>computeLive(e,ym,r)};
}
const review=(x,d)=>{x.r.reviews.late={d,v:x.calc().reviews.find(q=>q.key==='late').sig};return x.calc();};
`);
const cases=[
 ['15 分鐘：全勤照發、不扣薪','return money(setup([10,5]).calc())',[1000,0,36000]],
 ['16 分鐘：取消全勤，16 分鐘全數按底薪時薪扣薪（38.9 捨去小數）','return money(setup([10,6]).calc())',[0,38,34962]],
 ['173 分鐘：全勤 0、扣 420，時薪不含已取消的全勤','const c=setup([60,60,53]).calc();return [...money(c),c.hr,c.late.totalMin]',[0,420,34580,35000/240,173]],
 ['早退同樣計入','const x=setup([10]);x.r.lateEvents[0].early=6;return money(x.calc())',[0,38,34962]],
 ['全勤只部分扣減時，時薪含仍實發的全勤','const c=setup([60,60,53],{cfg:{cut:400}}).calc();return [...money(c),c.hr]',[600,427,35173,35600/240]],
 ['抵充特休的日期不扣薪；剩餘 15 分鐘內不扣','const x=setup([60,15]);x.r.absChoice[day(x.ym,0)]={type:"annual",hours:1,min:60};const c=x.calc();return [...money(c),c.late.totalMin,c.leave.annualH]',[1000,0,36000,15,1]],
 ['只抵充一部分：只扣沒抵充的 53 分鐘，且不自動扣特休','const x=setup([60,60,53]);for(const i of [0,1])x.r.absChoice[day(x.ym,i)]={type:"annual",hours:1,min:60};const c=x.calc();return [...money(c),c.late.totalMin,c.leave.annualH,c.late.offsetDays]',[0,128,34872,53,2,0]],
 ['改列事假的日期只扣一次事假，不再扣遲到','const x=setup([60]);x.r.absChoice[day(x.ym,0)]={type:"personal",hours:1,min:60};const c=x.calc();return [...money(c),at(c,"事假扣薪")]',[0,0,35000,145]],
 ['事假併入 15 分鐘門檻，但事假分鐘不算進遲到扣薪','const x=setup([10]);x.r.att.personal=1;const c=x.calc();return [...money(c),at(c,"事假扣薪"),c.late.totalMin,/連同本月事假/.test(c.reviews.find(q=>q.key==="late").detail),/連同本月事假/.test(lateSlipNotes(c).join())]',[0,24,34976,145,10,true,true]],
 ['有事假但沒有遲到：不產生遲到扣薪','const x=setup([]);x.r.att.personal=1;const c=x.calc();return [...money(c),c.late.over]',[0,0,35000,false]],
 ['照顧家人事假不併入門檻','const x=setup([10]);x.r.att.carePersonal=8;return money(x.calc())',[1000,0,36000]],
 ['審核不採用：不扣薪；通過：照扣；分鐘改變須重審','const x=setup([60,60,53]);const s=c=>c.reviews.find(q=>q.key==="late").st;const p=s(x.calc()),n=review(x,"no"),y=review(x,"ok");x.r.lateEvents[0].late=50;return [p,money(n),s(n),money(y),s(y),s(x.calc())]',['pending',[0,0,35000],'no',[0,420,34580],'ok','pending']],
 ['2026-11 以前沿用舊規則，不因解鎖重算而扣薪','return money(setup([60,60,53],{ym:"2026-09"}).calc()).concat(money(setup([60,60,53],{ym:"2026-11"}).calc()))',[0,0,35000,0,0,35000]],
 ['已確認薪資維持快照','const x=setup([60,60,53]);x.r.confirmed=true;x.r.snapshot={net:12345};return [compute(x.e,x.ym).net,compute(x.e,x.ym).locked]',[12345,true]],
 ['課輔／行政方案維持只扣全勤','return money(setup([60,60,53],{mode:"standard"}).calc())',[0,0,35000]],
 ['未套用百宏規則的員工不變：特休抵扣原規則','const x=setup([60,60,53]);delete x.r.schoolPay;const c=x.calc();return [...money(c),Math.round(c.late.offsetDays*480)]',[1000,0,36000,173]],
 ['休息日的手動遲到不在平日扣薪','const x=setup([10]);x.e.sched.d6={type:"rest",start:"09:00",end:"12:00"};x.r.lateEvents.push({date:"2026-12-05",late:60,early:0});x.r.days.push({date:"2026-12-05",wk:"六",kind:"rest",status:"work",in:"10:00",out:"12:00",punches:2,wh:120,hours:2});const c=x.calc();return [at(c,"遲到/早退扣薪"),c.late.totalMin,c.restShort.map(q=>[q.date,q.late,q.status])]',[0,10,[['2026-12-05',60,'pending']]]],
 ['核實的休息日未出勤只併入門檻，扣薪仍只有平日 10 分鐘','const x=setup([10]);x.e.sched.d6={type:"rest",start:"09:00",end:"12:00"};x.r.days.push({date:"2026-12-05",wk:"六",kind:"rest",status:"work",in:"10:00",out:"12:00",punches:2,wh:120,hours:2});const q=x.calc().reviews.find(q=>q.key==="restShort:2026-12-05");x.r.reviews[q.key]={d:"personal",v:q.sig};const c=x.calc();return [at(c,"全勤獎金"),at(c,"遲到/早退扣薪"),c.late.totalMin]',[0,24,10]],
];
for(const [name,body,expected] of cases){assert.deepEqual(read(body),expected,name);console.log('PASS',name);}

// 主管核定不扣薪走正式入口（須有自排特休保留設定）；被核定的分鐘不扣，全勤仍依實際出勤。
run(`var w=setup([60,20],{emp:{hire:'2025-01-01',leaveSystem:'anniv',annualReserve:{days:7,from:'2026-12'}}});setLateWaiver(w.e.id,day(w.ym,0));setAbs(w.e.id,'part',day(w.ym,1),-1,'late');`);
assert.deepEqual(read('const c=w.calc();return [...money(c),c.late.waivedMin,c.late.totalMin]'),[0,48,34952,60,20]);
run(`w=setup([60,10],{emp:{hire:'2025-01-01',leaveSystem:'anniv',annualReserve:{days:7,from:'2026-12'}}});setLateWaiver(w.e.id,day(w.ym,0));setAbs(w.e.id,'part',day(w.ym,1),-1,'late');`);
assert.deepEqual(read('const c=w.calc();return [...money(c),c.late.waivedMin]'),[0,0,35000,60]);
console.log('PASS 主管核定不扣薪的分鐘不扣');

// 明細頁顯示與實際計算一致
run(`w=setup([60,60,53]);det.id=w.e.id;det.kind='late';renderDet();`);
assert.match(get('detSummary').innerHTML,/取消當月全勤＋扣薪 -420/);
run(`w=setup([60,60,53],{mode:'standard'});det.id=w.e.id;renderDet();`);
assert.match(get('detSummary').innerHTML,/取消當月全勤<\/b>/);
console.log(cases.length+3+' passed');
