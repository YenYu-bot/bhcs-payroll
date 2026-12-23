'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8'),src=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>nodes.get(id)??(nodes.set(id,{value:'',appendChild(){},addEventListener(){},textContent:'',innerHTML:'',checked:false,open:false,showModal(){this.open=true;},close(){this.open=false;},style:{},classList:{add(){},remove(){}}}),nodes.get(id));
const ctx={document:{createElement(){return {};},getElementById:get,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,Intl,TextEncoder,TextDecoder,setTimeout,clearTimeout};
vm.createContext(ctx);vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),ctx);
const run=s=>vm.runInContext(s,ctx);
const t=q=>JSON.parse(run('JSON.stringify('+q+')'));
assert.match(html,/data-pact="openExtraBudget".*額外預算拆分/);
assert.equal(t('extraBudgetInteger("")'),null);
assert.equal(t('extraBudgetInteger("0")'),0);
assert.equal(t('extraBudgetInteger("1.2")'),null);
assert.equal(t('splitExtraBudget(4000,150,0,1,0)'),null);
assert.deepEqual(t('splitExtraBudget(500,150,240,13/3,0)'),{pool:500,ot:650,allowance:0,short:150,rate:150,statutory:650});
assert.equal(t('splitExtraBudget(2500,150,240,0,0).allowance'),2500);
assert.equal(t('splitExtraBudget(4000,150,240,13/3,1000).ot'),1000);
assert.equal(t('splitExtraBudget(500,150,240,13/3,900).short'),400);
const plus=t('splitExtraBudgetWithPremium(5500,143.75,240,26/3,1246,55)');
assert.deepEqual([plus.ot,plus.allowance,plus.statutory,plus.premium],[1450,4050,1393,55]);
assert.match(t('splitExtraBudgetWithPremium(5500,143.75,240,0,0,55).error'),/沒有核實/);
assert.match(t('splitExtraBudgetWithPremium(5500,143.75,240,26/3,1246,4106).error'),/最多可填/);
assert.equal(t('splitExtraBudgetWithPremium(1000,143.75,240,26/3,1246,55).short'),246);
assert.equal(t('splitExtraBudgetWithPremium(5500,143.75,240,26/3,1246,-1)'),null);
for(const pool of [0,500,650,651,1000,1500,4000,20000]){
 for(const factor of [0,1.5,13/3,26/3,30]){
  for(const committed of [0,400,1400]){
   const x=t(`splitExtraBudget(${pool},150,240,${factor},${committed})`);
   assert.ok(x.ot>=x.statutory&&x.ot>=committed);
   assert.equal(x.ot+x.allowance,pool+x.short);
   if(!x.short&&x.ot>0){const smaller=x.ot-1;assert.ok(smaller<committed||smaller<Math.ceil((150+(pool-smaller)/240)*factor));}
  }
 }
}
run(`
const ym='2026-11';
const e={id:'m',name:'合成老師',payType:'monthly',base:35000,perfect:1000,hire:'2025-01-01',sched:defaultSched(),leaveSystem:'cal'};
state.employees=[e]; localDB.ready=true;
const d=mrec('m',ym);
d.otEvents=[{type:'rest',date:'2026-11-07',hours:1},{type:'rest',date:'2026-11-07',hours:2},{type:'rest',date:'2026-11-14',hours:3}];
`);
get('pYear').value='2026';get('pMonth').value='11';
let before=t('JSON.stringify(state)');
let evidence=t('extraBudgetEvidence(e,ym)');
assert.ok(!evidence.error,JSON.stringify(evidence));
assert.equal(evidence.rate,150);assert.equal(evidence.hours,6);assert.equal(evidence.committedOT,1300);assert.ok(Math.abs(evidence.factor-26/3)<1e-9);
run("openExtraBudget('m')");
assert.equal(get('extraBudgetBox').open,true);
get('extraBudgetAmount').value='4000';get('extraBudgetRate').value='150';get('extraBudgetDivisor').value='240';get('extraBudgetAck').checked=true;
run('runExtraBudget({preventDefault(){}})');
assert.match(get('extraBudgetOut').innerHTML,/加班費 <b>1,395 元/);
assert.match(get('extraBudgetOut').innerHTML,/津貼 <b>2,605 元/);
for(const bad of ['300','9999','120']){
 get('extraBudgetDivisor').value=bad;run('runExtraBudget({preventDefault(){}})');
 assert.equal(get('extraBudgetApply').hidden,true);assert.match(get('extraBudgetOut').textContent,/不能手填分母/);
}
get('extraBudgetDivisor').value='240';
get('extraBudgetAmount').value='1000';run('runExtraBudget({preventDefault(){}})');
assert.match(get('extraBudgetOut').innerHTML,/預算不足，須另補 300 元/);
assert.equal(t('JSON.stringify(state)'),before,'all preview operations are read-only');
run('closeExtraBudget()');assert.equal(get('extraBudgetBox').open,false);assert.equal(get('extraBudgetAmount').value,'');
run('d.confirmed=true');assert.match(t('extraBudgetEvidence(e,ym).error'),/已確認/);run('d.confirmed=false');
run('d.otEvents.push({type:"weekday",date:"2026-11-07",hours:1})');assert.match(t('extraBudgetEvidence(e,ym).error'),/不同加班類別/);run('d.otEvents.pop()');
run('d.otEvents.push({type:"offday",date:"2026-11-08",hours:1})');assert.match(t('extraBudgetEvidence(e,ym).error'),/例假/);run('d.otEvents.pop()');
run('d.otEvents.push({type:"rest",date:"",hours:1})');assert.match(t('extraBudgetEvidence(e,ym).error'),/未填日期/);run('d.otEvents.pop()');
assert.match(t('extraBudgetEvidence(e,"2026-12").error'),/沒有逐日出勤/);
console.log('PASS budget allocation, rounding, shortage, contract floor, grouped dates, read-only UI and unavailable evidence');

// The preview button writes one dedicated draft. No writes to ordinary items or overrides.
(async()=>{
 run(`
 dataOp=async fn=>fn(dataEpoch);replaceLocalState=async next=>{state=next;return true;};
 savedOK=()=>{};schedulePush=()=>{};toast=()=>{};renderSlips=()=>{};
 `);
 get('pYear').value='2026';get('pMonth').value='11';
 run("openExtraBudget('m')");
 get('extraBudgetAck').checked=true;get('extraBudgetRate').value='150';get('extraBudgetDivisor').value='240';
 get('extraBudgetAmount').value='1000';run('runExtraBudget({preventDefault(){}})');
 assert.equal(get('extraBudgetApply').hidden,true);
 get('extraBudgetAmount').value='4000';run('runExtraBudget({preventDefault(){}})');
 assert.equal(get('extraBudgetApply').hidden,false);
 const unmodified=t('compute(e,ym).gross');
 await run("commitExtraBudgetDraft('m',ym,extraBudgetDialog.preview)");
 let c=t('compute(e,ym)');
 assert.deepEqual(c.extraBudgetStatus,{active:true,ot:1395,allowance:2605});
 await assert.rejects(run("commitExtraBudgetDraft('m',ym,{...extraBudgetDialog.preview,divisor:9999})"),/已變更/);
 run("mrec('m',ym).extraBudgetDraft.divisor=9999");
 assert.equal(t('compute(e,ym).settlementBlocked'),true);
 run("mrec('m',ym).extraBudgetDraft.divisor=240");
 assert.equal(c.gross,unmodified-1300+4000);
 assert.deepEqual(c.earnings.filter(([l])=>['加班費','額外預算津貼'].includes(l)),[['加班費',1395],['額外預算津貼',2605]]);
 assert.equal(c.confirmed,false);
 assert.equal(c.reviews.find(x=>x.key==='extraBudgetPayroll').st,'pending');
 assert.equal(c.reviews.find(x=>x.key==='extraBudgetPayroll').ack,true,'not bulk-approved');
 await run("commitExtraBudgetDraft('m',ym,extraBudgetDialog.preview)");
 assert.equal(t('compute(e,ym).gross'),c.gross);
 assert.equal(t("mrec('m',ym).extraBudgetDraft.premium??0"),0);
 get('extraBudgetPremium').value='2606';run('runExtraBudget({preventDefault(){}})');
 assert.equal(get('extraBudgetApply').hidden,true);
 assert.match(get('extraBudgetOut').textContent,/最多可填/);
 get('extraBudgetPremium').value='55';run('runExtraBudget({preventDefault(){}})');
 await run("commitExtraBudgetDraft('m',ym,extraBudgetDialog.preview)");
 assert.equal(t("mrec('m',ym).extraBudgetDraft.premium"),55);
 assert.equal(t('compute(e,ym).gross'),c.gross);
 assert.deepEqual(t('compute(e,ym).extraBudgetStatus'),{active:true,ot:1450,allowance:2550});
 run("mrec('m',ym).otEvents[0].hours=2;invalidateSavedExtraBudgets()");
 assert.equal(t('compute(e,ym).settlementBlocked'),true);
 assert.equal(t('compute(e,ym).extraBudgetStatus.active'),false);
 await assert.rejects(run("commitExtraBudgetDraft('m',ym,extraBudgetDialog.preview)"),/已變更/);
 run("mrec('m',ym).otEvents[0].hours=1");
 assert.equal(t('compute(e,ym).extraBudgetStatus.active'),false,'restoring old hours does not revive the draft');
 await run("commitExtraBudgetDraft('m',ym,null)");
 assert.equal(t('compute(e,ym).gross'),unmodified);
 run("mrec('m',ym).overrides['加班費']=1400");
 run('runExtraBudget({preventDefault(){}})');
 assert.equal(get('extraBudgetApply').hidden,true);
 assert.match(get('extraBudgetOut').innerHTML,/手動加班費覆寫/);
 run("delete mrec('m',ym).overrides['加班費'];mrec('m',ym).confirmed=true;mrec('m',ym).snapshot={net:12345}");
 await assert.rejects(run("commitExtraBudgetDraft('m',ym,null)"),/尚未確認/);
 assert.equal(t('compute(e,ym).net'),12345);
 run(`
 const hourlyFixture={...e,id:'h',name:'合成計時',payType:'hourly',rate:210,perfect:0,base:0};
 state.employees.push(hourlyFixture);
 const hourlyRec=mrec('h',ym);
 hourlyRec.days=[{date:'2026-11-02',wk:'一',kind:'work',status:'work',hours:4},{date:'2026-11-03',wk:'二',kind:'work',status:'work',hours:4}];
 hourlyRec.otEvents=[{date:'2026-11-07',type:'rest',hours:2}];
 `);
 let h=t("extraBudgetEvidence(hourlyFixture,ym)");
 assert.equal(h.rate,210);
 assert.equal(h.divisor,8);
 run("hourlyRec.otherBonus=80;hourlyRec.items=[{type:'add',name:'合成津貼',amount:160}]");
 h=t("extraBudgetEvidence(hourlyFixture,ym)");
 assert.equal(h.rate,240,'210 hourly plus conservative 240/8 existing allowance, not contractual pay change');
 assert.equal(t('compute(hourlyFixture,ym).hr'),210);
 run("openExtraBudget('h')");
 assert.equal(get('extraBudgetDivisor').value,'8');
 assert.equal(get('extraBudgetRate').value,'240.00');
 get('extraBudgetAmount').value='1600';get('extraBudgetDivisor').value='240';get('extraBudgetAck').checked=true;
 run('runExtraBudget({preventDefault(){}})');assert.equal(get('extraBudgetApply').hidden,true);
 get('extraBudgetDivisor').value='8';run('runExtraBudget({preventDefault(){}})');assert.equal(get('extraBudgetApply').hidden,false);
 console.log('PASS draft application, authenticated payroll basis, divisor tampering, hourly wage, individual approval, invalidation, locked history');
})().catch(e=>{console.error(e);process.exitCode=1;});
