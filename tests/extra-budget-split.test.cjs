'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8'),src=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>nodes.get(id)??(nodes.set(id,{value:'',appendChild(){},addEventListener(){},textContent:'',innerHTML:'',checked:false,open:false,showModal(){this.open=true;},close(){this.open=false;},style:{},classList:{add(){},remove(){}}}),nodes.get(id));
const ctx={document:{createElement(){return {};},getElementById:get,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,Intl,TextEncoder,TextDecoder,setTimeout,clearTimeout};
vm.createContext(ctx);vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),ctx);
const run=s=>vm.runInContext(s,ctx);
const t=q=>JSON.parse(run('JSON.stringify('+q+')'));
assert.match(html,/onclick="openExtraBudget.*額外預算拆分/);
assert.equal(t('extraBudgetInteger("")'),null);
assert.equal(t('extraBudgetInteger("0")'),0);
assert.equal(t('extraBudgetInteger("1.2")'),null);
assert.equal(t('splitExtraBudget(4000,150,0,1,0)'),null);
assert.deepEqual(t('splitExtraBudget(500,150,240,13/3,0)'),{pool:500,ot:650,allowance:0,short:150,rate:150,statutory:650});
assert.equal(t('splitExtraBudget(2500,150,240,0,0).allowance'),2500);
assert.equal(t('splitExtraBudget(4000,150,240,13/3,1000).ot'),1000);
assert.equal(t('splitExtraBudget(500,150,240,13/3,900).short'),400);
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
