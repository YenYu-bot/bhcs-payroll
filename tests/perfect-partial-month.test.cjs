'use strict';
// 工作規則第 19 條：到職或離職未滿整月，全勤與底薪同一比例；金額由主管核薪時決定。全部使用合成資料。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script>')[1].split('</script>')[0];
const end=src.indexOf('function bootUI()');
assert(end>0);
const blank=()=>({value:'',style:{},innerHTML:'',classList:{add(){},remove(){}},addEventListener(){},appendChild(){},querySelector(){return null;},querySelectorAll(){return [];}});
const nodes=new Map(),get=id=>nodes.get(id)||nodes.set(id,blank()).get(id);
const context=vm.createContext({confirm:()=>true,document:{getElementById:get,createElement:()=>blank(),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(){}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout,setInterval,clearInterval,Intl,location:{origin:'http://127.0.0.1'}});
vm.runInContext(src.slice(0,end),context);
const run=s=>vm.runInContext(s,context),read=s=>JSON.parse(run('JSON.stringify((()=>{'+s+'})())'));
run(`
localDB.ready=true;save=()=>true;addLog=()=>{};let lastToast='';toast=s=>{lastToast=s;};renderSlips=renderAtt=()=>{};
const at=(c,l)=>c.earnings.concat(c.deducts).find(x=>x[0]===l)?.[1];
const LEAVE={leave:'2026-12-15'},JOIN={hire:'2026-12-17'};
// 未套用百宏規則；離職日 12/15＝在職 15 日
function setup(emp={},{ym='2026-12',basis='cal',late=[],school=null,att={}}={}){
 document.getElementById('pYear').value=ym.slice(0,4);document.getElementById('pMonth').value=String(+ym.slice(5));
 state={version:3,settings:{...DEF_SETTINGS(),prorateBase:basis},employees:[],months:{}};
 const e={id:'fixture',name:'合成測試',payType:'monthly',base:36000,perfect:1000,summer:0,otFixed:0,labor:0,health:0,fixedItems:[],hire:'2024-01-01',leaveSystem:'cal',yearEnd:'defer',lateePolicy:'both',sickPolicy:'prorate',sched:defaultSched(),...emp};
 for(let i=1;i<=5;i++)e.sched['d'+i]={type:'work',start:'09:00',end:'17:00'};
 state.employees.push(e);const r=mrec(e.id,ym);Object.assign(r.att,att);
 if(school)r.schoolPay={ym,mode:school,start:'',end:'',allowance:0,attendance:1000,cut:1000,basis:'合成資料',fridays:[],bonus:null,bonusNote:'',bonusBasis:''};
 r.lateEvents=late.map((m,i)=>({date:ym+'-'+['08','09','10'][i],late:m,early:0}));
 r.days=late.map((m,i)=>({date:ym+'-'+['08','09','10'][i],wk:wkOf(ym+'-'+['08','09','10'][i]),kind:'work',status:'work',hours:7}));
 return {e,r,id:e.id,calc:()=>computeLive(e,ym,r)};
}
const row=(c,k)=>c.reviews.find(x=>x.key===k);
const full=c=>at(c,'全勤獎金');
`);
const cases=[
 ['月中離職、當月日數基準：1,000 × 15 ÷ 31 ＝ 484，與底薪同比例且待審核','const c=setup(LEAVE).calc(),q=row(c,"perfectPartial");return [full(c),at(c,"底薪"),q.amt,q.st,c.perfectStatus,c.perfectNote,/整月 1,000 × 15 ÷ 31 ＝ 484 元，少發 516 元/.test(q.detail)]',[484,17419,516,'pending','partial','在職 15/31 日，按比例以 484 元計（整月 1,000 元）',true]],
 ['月中離職、固定 30 日基準：500','return full(setup(LEAVE,{basis:"30"}).calc())',500],
 ['月中到職（12/17 起 15 日）：兩種基準','return [full(setup(JOIN).calc()),full(setup(JOIN,{basis:"30"}).calc())]',[484,500]],
 ['固定 30 日基準下在職滿 30 日：不折算、不列審核','const c=setup({leave:"2026-12-30"},{basis:"30"}).calc();return [full(c),!!row(c,"perfectPartial")]',[1000,false]],
 ['整月在職、月底離職：不變也不多一項審核','return [{},{leave:"2026-12-31"},{hire:"2026-12-01"}].map(x=>{const c=setup(x).calc();return [full(c),!!row(c,"perfectPartial"),c.perfectNote]})',[[1000,false,''],[1000,false,''],[1000,false,'']]],
 ['當月未在職或沒有全勤：0，不列審核','return [{leave:"2026-11-30"},{...LEAVE,perfect:0}].map(x=>{const c=setup(x).calc();return [full(c),!!row(c,"perfectPartial")]})',[[0,false],[0,false]]],
 ['2026-11 以前沿用整筆','const c=setup({leave:"2026-11-15"},{ym:"2026-11"}).calc();return [full(c),!!row(c,"perfectPartial")]',[1000,false]],
 ['已確認薪資維持快照','const x=setup(LEAVE);x.r.confirmed=true;x.r.snapshot={net:12345};return compute(x.e,"2026-12").net',12345],
 ['不採用＝發整月；改扣 300＝發 700；超過計算金額拒絕','const x=setup(LEAVE);setReview(x.id,"perfectPartial","no");const a=full(x.calc());setReviewAmount(x.id,"perfectPartial","300");const c=x.calc();return [a,full(c),row(c,"perfectPartial").st,c.perfectNote,setReviewAmount(x.id,"perfectPartial","517"),setReviewAmount(x.id,"perfectPartial","-1"),full(x.calc())]',[1000,700,'amt','在職 15/31 日，主管核定以 700 元計（整月 1,000 元）',false,false,700]],
 ['全部通過即採用計算金額；離職日改變須重審','const x=setup(LEAVE);approveAll(x.id);const a=row(x.calc(),"perfectPartial").st;x.e.leave="2026-12-16";const c=x.calc();return [a,full(c),row(c,"perfectPartial").st]',['ok',516,'pending']],
 ['時薪仍以整月全勤換算，加班費不因離職變少','const w=c=>c.hr;const a=setup(LEAVE),b=setup({});for(const x of [a,b])x.r.otEvents=[{date:"2026-12-08",type:"weekday",hours:2}];const p=a.calc(),q=b.calc();return [p.hr===37000/240,p.hr===q.hr,at(p,"加班費")===at(q,"加班費")]',[true,true,true]],
 ['改扣或不採用都不影響時薪','const x=setup(LEAVE);setReviewAmount(x.id,"perfectPartial","300");const a=x.calc().hr;setReview(x.id,"perfectPartial","no");return [a===37000/240,x.calc().hr===37000/240]',[true,true]],
 ['遲到逾 15 分鐘：折算後的全勤全部取消，合計不超過整月金額，時薪不含全勤','const c=setup(LEAVE,{late:[10,10]}).calc();return [full(c),row(c,"perfectPartial").amt+row(c,"perfect").amt,c.hr,at(c,"遲到/早退扣薪")]',[0,1000,150,50]],
 ['遲到取消不採用：恢復的是折算後的 484','const x=setup(LEAVE,{late:[10,10]});setReview(x.id,"perfect","no");return full(x.calc())',484],
 ['病假一日：每日仍扣整月全勤的 1/30，時薪與整月員工相同','const a=setup(LEAVE,{att:{sick:8}}).calc(),b=setup({},{att:{sick:8}}).calc();return [full(a),full(b),Math.abs(a.hr-b.hr)<1e-9]',[451,967,true]],
 ['在職期間全請病假：全勤不會倒扣成負數','return full(setup(LEAVE,{att:{sick:15*8}}).calc())',0],
 ['事假取消全勤','return full(setup(LEAVE,{att:{personal:1}}).calc())',0],
 ['手動覆寫只當作實發金額，不再乘比例','const x=setup(LEAVE);x.r.overrides["全勤獎金"]="500";const c=x.calc();return [full(c),c.hr===37000/240,row(c,"perfectPartial").label]',[500,true,'全勤原自動試算差額（已覆寫，不另扣薪）']],
 ['覆寫為 0 時薪不含全勤','const x=setup(LEAVE);x.r.overrides["全勤獎金"]="0";const c=x.calc();return [full(c),c.hr]',[0,150]],
 ['薪資單欄位填 700＝同一筆審核，不留下覆寫；清空恢復待審','const x=setup(LEAVE),el=v=>({dataset:{eid:x.id,lb:"全勤獎金"},value:v});slipEdit(el("700"));const a=[row(x.calc(),"perfectPartial").set,x.r.overrides["全勤獎金"]??null,full(x.calc())];slipEdit(el(""));return [...a,row(x.calc(),"perfectPartial").st]',[300,null,700,'pending']],
 ['薪資單欄位填低於比例金額：照原覆寫流程，仍可調整','const x=setup(LEAVE);slipEdit({dataset:{eid:x.id,lb:"全勤獎金"},value:"200"});return [full(x.calc()),x.r.overrides["全勤獎金"]!=null]',[200,true]],
 ['覆寫後改用審核金額，覆寫自動移除','const x=setup(LEAVE);x.r.overrides["全勤獎金"]="200";setReviewAmount(x.id,"perfectPartial","300");return [full(x.calc()),x.r.overrides["全勤獎金"]??null]',[700,null]],
 ['計時人員有設定全勤時也按比例','const c=setup({...LEAVE,payType:"hourly",rate:200}).calc();return [full(c),c.hr]',[484,200]],
];
for(const mode of ['academic','standard'])cases.push(
 [mode+'：先套用百宏規則再登記離職：按比例，仍須另行核算不能確認，並可撤回','const x=setup(LEAVE,{school:"'+mode+'"});const c=x.calc(),h=schoolPayBlock(x.e,c);return [full(c),c.settlementBlocked,/破月須另行核算/.test(c.leavePayrollBlocks.join()),/撤回本月設定/.test(h),c.wage]',[484,true,true,true,37000]],
 [mode+'：遲到逾 15 分鐘取消折算後的全勤；改填後時薪仍以整月換算','const x=setup(LEAVE,{school:"'+mode+'",late:[10,10]});const c=x.calc();setReview(x.id,"perfect","no");const d=x.calc();return [full(c),row(c,"perfectPartial").amt+row(c,"perfect").amt,c.hr,full(d),d.hr===37000/240]',[0,1000,150,484,true]],
 [mode+'：部分扣減額也按同一比例','const x=setup(LEAVE,{school:"'+mode+'",late:[10,10]});x.r.schoolPay.cut=400;return full(x.calc())',290],
 [mode+'：整月員工不變','const x=setup({},{school:"'+mode+'"});const c=x.calc();return [full(c),!!row(c,"perfectPartial"),c.settlementBlocked&&/破月/.test(c.leavePayrollBlocks.join())]',[1000,false,false]]);
cases.push(['撤回百宏規則後，全勤仍按比例','const x=setup(LEAVE,{school:"standard"});writeSchoolPay({dataset:{eid:x.id,ym:"2026-12",schoolVersion:JSON.stringify(x.r.schoolPay)},elements:{namedItem:()=>null}},true);const c=x.calc();return [!!x.r.schoolPay,full(c),/破月須另行核算/.test(c.leavePayrollBlocks.join()),schoolPayBlock(x.e,c)]',[false,484,false,'']]);
cases.push(['薪資單審核列可通過、不採用、改扣','const x=setup(LEAVE),h=reviewBlock(x.e,x.calc());return [/全勤按在職日數比例/.test(h),/data-rv-amt data-eid="fixture" data-key="perfectPartial"/.test(h),/max="516"/.test(h)]',[true,true,true]]);
let bad=0;for(const [name,body,expected] of cases){try{assert.deepEqual(read(body),expected);console.log('PASS',name);}catch(e){bad++;console.log('FAIL',name,e.actual?JSON.stringify(e.actual):e.message);}}
assert.equal(bad,0);console.log(cases.length+' passed');
