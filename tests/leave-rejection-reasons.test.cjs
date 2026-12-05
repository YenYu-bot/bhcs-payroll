'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('leave-public/portal.mjs','utf8');
const rules=fs.readFileSync('leave-backend/firestore.rules','utf8');
const section=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end));
const support=section('const types=','const selectedPhoto');
const card=section('  function card(','  async function checkDates');
function makeCard(mode,data){
  const writes=[],prompts=[],notes=[];
  let invalidations=0,allow=true;
  const ctx={
    mode,document:{createElement:tag=>({tag,children:[],dataset:{},append(...xs){this.children.push(...xs)},addEventListener(_,cb){this.click=cb},focus(){this.focused=true}})},
    confirm:msg=>{prompts.push(msg);return allow},
    fs:{updateDoc:async(id,patch)=>{writes.push({id,...patch});}},
    settlement:{invalidate:()=>invalidations++},
    action:fn=>fn(1),ref:id=>id,sent:()=>'timestamp',alive:()=>true,integrate:false,
    photoFields:()=>({}),say:msg=>notes.push(msg)
  };
  vm.createContext(ctx);vm.runInContext(support+card,ctx);
  const root=ctx.card({id:'request',data:()=>({scope:'production',date:'2026-12-04',type:'sick',status:'pending',proofRequired:false,proofOnline:true,...data})},{uid:'manager'},()=>{});
  const nodes=[root];for(let i=0;i<nodes.length;i++)nodes.push(...(nodes[i]?.children||[]));
  return {nodes,query:label=>nodes.find(n=>n?.textContent===label),writes,prompts,notes,cancel:()=>{allow=false},count:()=>invalidations};
}
(async()=>{
  const mgr=makeCard('manager',{});
  const reason=mgr.nodes.find(n=>n.tag==='select'),submit=mgr.query('確認不核准');
  assert.equal(reason.children.length,5);
  reason.value='';await submit.click();
  assert.equal(mgr.writes.length,0);assert.equal(reason.focused,true);
  reason.value='wrongLeaveType';await submit.click();
  assert.match(mgr.prompts.at(-1),/員工可在請假入口看到原因/);
  assert.equal(mgr.count(),1);
  assert.equal(mgr.writes.length,1);
  assert.equal(mgr.writes[0].status,'rejected');
  assert.equal(mgr.writes[0].rejectReason,'wrongLeaveType');
  const cancelled=makeCard('manager',{});
  cancelled.nodes.find(n=>n.tag==='select').value='duplicateRequest';cancelled.cancel();
  await cancelled.query('確認不核准').click();assert.equal(cancelled.writes.length,0);
  const proof=makeCard('manager',{});
  await proof.query('要求補證明').click();
  assert.equal(proof.writes[0].status,'needsProof');assert.equal(proof.writes[0].proofRequired,true);
  assert.equal(Object.hasOwn(proof.writes[0],'rejectReason'),false);
  const offline=makeCard('manager',{proofOnline:false});
  assert.equal(offline.query('要求補證明'),undefined);
  assert.equal(offline.query('查看證明'),undefined);
  assert.ok(offline.nodes.some(n=>n.textContent?.includes('請先保留待審')));
  const employee=makeCard('staff',{status:'rejected',rejectReason:'wrongLeaveType'});
  assert.ok(employee.nodes.some(n=>n.textContent?.startsWith('不核准原因：假別有誤')));
  assert.equal(employee.query('確認不核准'),undefined);
  const legacy=makeCard('staff',{status:'rejected'});
  assert.equal(legacy.nodes.some(n=>n.textContent?.startsWith('不核准原因：')),false);
  const unsafe=makeCard('staff',{status:'rejected',rejectReason:'__proto__'});
  assert.equal(unsafe.nodes.some(n=>n.textContent?.startsWith('不核准原因：')),false);
  for(const opt of reason.children.slice(1))assert.ok(rules.includes("'"+opt.value+"'"),opt.value+' missing from Rules');
  console.log('PASS review card: presets, review write, cancellation, proof path, offline instructions, legacy and employee readback');
})().catch(e=>{console.error(e);process.exitCode=1});
