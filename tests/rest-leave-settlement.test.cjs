'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script>')[1].split('</script>')[0];
const blank={style:{},addEventListener(){},appendChild(){},classList:{add(){},remove(){}}};
const inputs={pYear:{value:'2026'},pMonth:{...blank,value:'11'},parseMsg:{innerHTML:''}};
const context=vm.createContext({document:{body:blank,createElement:()=>({}),getElementById:k=>inputs[k]??blank,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>({id:"v-slip"})},window:{addEventListener(){}},Intl,console,setTimeout,clearTimeout,TextEncoder,Blob,prompt:()=>null,confirm:()=>true});
const run=s=>vm.runInContext(s,context);
const read=s=>JSON.parse(run('JSON.stringify('+s+')'));
run(source.slice(0,source.indexOf('function bootUI()')));
inputs.pMonth.value='11';inputs.pYear.value='2026';
run(`
const ym='2026-11',sat='2026-11-07',mon='2026-11-09';
localDB.ready=true;
save=()=>true;renderSlips=renderAtt=toast=()=>{};
function fixture({work=true,academic=false,noBalance=false}={}){
  state={version:3,settings:DEF_SETTINGS(),employees:[],months:{}};
  const e={id:'SYN',empNo:'SYN-01',name:'合成休息日員工',payType:'monthly',base:36000,hourBasis:'punch',hire:'2024-01-01',sched:defaultSched(),fixedItems:[],leaveSystem:'anniv',yearEnd:'pay'};
  if(noBalance){e.hire='2026-07-01';}
  e.sched.d6={type:'rest',start:'09:00',end:'12:00'};
  e.sched.d1={type:'work',start:'09:00',end:'18:00'};
  state.employees.push(e);attendanceJournalRoster={rows:[{name:e.name,account:'synthetic_staff'}],expires:Date.now()+600000,epoch:dataEpoch};
  if(work){
    const headers=['員工編號','中文姓名','日期','打卡','備註'];
    ingestRows([headers,[e.empNo,e.name,sat,'09:00',''],['','',sat,'10:00','WH=01H00']],'synthetic.xlsx');
    if(!commitAttendanceImport())throw Error('synthetic punch import failed');
  }
  const r=mrec(e.id,ym);
  if(academic)r.schoolPay={ym,mode:'academic',start:'',end:'',allowance:4000,attendance:0,cut:0,basis:'合成測試',fridays:[],bonus:null};
  return {e,r};
}
const amount=(rows,name)=>rows.find(x=>x[0]===name)?.[1];
const values=c=>[c.ot.rest,amount(c.earnings,'加班費'),c.annualLeft,amount(c.deducts,'事假扣薪')];
const live=o=>computeLive(o.e,ym,o.r);
const partial=fixture();partial.r.annualEvents=[{date:sat,hours:2}];let c=live(partial);
`);
assert.deepEqual(read('values(c)'),[1,200,10,0]);
assert.deepEqual(read('restAnnualQuote(150,180,60,120)'),{workedMin:60,annualMin:120,workedPay:200,annualPay:450,total:650});
run('setReview(partial.e.id,"ot","ok");c=live(partial)');
assert.equal(run('c.pendingReviews'),0);
assert.equal(run('c.settlementBlocked'),true);
assert.match(run('c.leavePayrollBlocks[0]'),/休息日約定出勤涉及請假/);
assert.equal(run('setConfirm(partial.e.id,true)'),false);
assert.equal(run('payrollReadyForOutput(false)'),false);
assert.equal(run('partial.r.annualEvents[0].hours'),2,'preserve source record');
assert.equal(run('leaveStatus(partial.e,Date.UTC(2026,11,1)).cur.remaining'),10);
assert.equal(run('leaveStatus(partial.e,Date.UTC(2026,11,31)).cur.remaining'),10,'exclude from cumulative balance');

for(const source of [
  'r.annualEvents=[{date:sat,hours:3}]',
  'r.days=[{date:sat,wk:"六",kind:"rest",status:"annual",hours:3}]',
  'r.absChoice[sat]={type:"annual",hours:3}',
]){
  run('var o=fixture({work:false}); (({r})=>{'+source+'})(o); c=live(o)');
  assert.deepEqual(read('values(c)'),[0,0,10,0]);
  assert.equal(run('c.settlementBlocked'),true);
  assert.equal(run('setConfirm(o.e.id,true)'),false);
  assert.equal(run('payrollReadyForOutput(false)'),false);
}
run('o=fixture({work:false,noBalance:true});o.r.annualEvents=[{date:sat,hours:3}];c=live(o)');
assert.deepEqual(read('values(c)'),[0,0,0,0]);
assert.equal(run('c.reviews.some(x=>x.key==="annualShort")'),false);
run('o=fixture({work:false});o.r.absChoice[sat]={type:"personal",hours:3};c=live(o)');
assert.deepEqual(read('values(c)'),[0,0,10,0]);
assert.equal(run('c.leave.personal'),0);
assert.equal(run('c.settlementBlocked'),true);
run('o=fixture({work:false});o.r.annualEvents=[{date:mon,hours:2}];c=live(o)');
assert.equal(run('c.annualLeft'),9.75,'normal workday leave still counts');
assert.equal(run('c.settlementBlocked'),false);
run('o=fixture();setReview(o.e.id,"ot","ok");c=live(o)');
assert.deepEqual(read('values(c)'),[1,200,10,0]);
run('verifiedLeaveClose(curYM(),{pending:0,needsProof:0,approved:0,unknown:0},Date.now())');
assert.equal(run('setConfirm(o.e.id,true)'),true);
assert.equal(run('payrollReadyForOutput(false)'),true);
run('const savedSnapshot=JSON.stringify(o.r.snapshot);o.r.annualEvents=[{date:sat,hours:2}];');
assert.equal(run('JSON.stringify(compute(o.e,ym))===JSON.stringify({...JSON.parse(savedSnapshot),confirmed:true,locked:true})'),true);
assert.equal(run('JSON.stringify(o.r.snapshot)===savedSnapshot'),true);
run('o=fixture({academic:true});o.r.annualEvents=[{date:sat,hours:2}];c=live(o)');
assert.equal(run('c.settlementBlocked'),true);
assert.equal(run('setConfirm(o.e.id,true)'),false);
console.log('PASS: contracted non-academic rest-day leave preserves source and balance, hard-blocks settlement, preserves no-leave and locked-snapshot paths.');

// The release requires positive or zero explicit day-level decisions; guest/reset
// state and synthetic attendance are deliberately isolated from Firebase.
const unblock='verifiedLeaveClose(curYM(),{pending:0,needsProof:0,approved:0,unknown:0},Date.now())';
run(`const note='依測試班表及核對表確認';const approved=()=>computeLive(o.e,ym,o.r);
  const roll=c=>[val(c.earnings,'加班費'),val(c.earnings,REST_LEAVE_WAGE_LABEL),c.gross,c.annualLeft,c.leave.personal];
  const start=()=>{o=fixture();o.r.annualEvents=[{date:sat,hours:2}];setReview(o.e.id,'ot','ok');};
  start();invalidateLeaveCloseCheck();`);
assert.equal(run('approved().settlementBlocked'),true);
run(`var downloads=[],printed=0;dl=(b,n)=>downloads.push([b,n]);window.print=()=>{payrollBeforePrint();printed++;payrollAfterPrint()};exportExcel();exportWord();printPayroll(false)`);
assert.equal(run('downloads.length+printed'),0);
assert.throws(()=>run('recordRestLeaveReview(o.e,ym,o.r,sat,450.5,note)'),/整數/);
assert.throws(()=>run('recordRestLeaveReview(o.e,ym,o.r,sat,-1,note)'),/整數/);
for(const invalid of [' ','Ａ１２３４５６７８９','B8 7654-3210','員工 SYN-01','abc@example.test','字'.repeat(401)]){
  assert.throws(()=>run('recordRestLeaveReview(o.e,ym,o.r,sat,0,'+JSON.stringify(invalid)+')'),/核對依據/);
}
run(`var replies=['450',note];prompt=()=>replies.shift();confirm=()=>true;editRestLeaveReview(o.e.id,sat);`);
assert.deepEqual(read('roll(approved())'),[200,450,36650,10,0]);
assert.equal(run('state.log.filter(x=>x.action==="核對休息日請假時段工資").length'),1);
assert.equal(run('state.log.some(x=>x.detail.includes(note))'),false,'keep evidence out of the change-log text');
assert.equal(run('approved().settlementBlocked'),false);
assert.equal(run('approved().customE.includes(REST_LEAVE_WAGE_LABEL)'),true);
assert.match(run('restLeaveReviewPanel(o.e,approved(),o.r)'),/休息日請假人工核對/);
assert.equal(run('setConfirm(o.e.id,true)'),false,'independent leave-service month gate is still mandatory');
run(unblock);
run(`recordOtAdvance(o.e,ym,o.r,200,'2026-11-10','SYN-ADVANCE');`);
assert.equal(run('approved().gross'),36650);
assert.equal(run('val(approved().deducts,OT_PREPAID_LABEL)'),200);
run(`recordOtAdvance(o.e,ym,o.r,250,'2026-11-10','SYN-ADVANCE');`);
assert.equal(run('approved().settlementBlocked'),true,'manual leave wages do not extend the OT advance limit');
run(`delete o.r.otAdvance;o.r.overrides[REST_LEAVE_WAGE_LABEL]=999;`);
assert.equal(run('approved().settlementBlocked'),true);
assert.equal(run('val(approved().earnings,REST_LEAVE_WAGE_LABEL)'),450);
run(`delete o.r.overrides[REST_LEAVE_WAGE_LABEL]`);
assert.equal(run('setConfirm(o.e.id,true)'),true);
assert.equal(run('payrollReadyForOutput(false)'),true);
run(`var saved=JSON.stringify(o.r.snapshot);exportExcel();exportWord();printPayroll(false);`);
assert.equal(run('downloads.length'),2);
assert.equal(run('printed'),1);
run(`o.r.days[0].out='11:00';invalidateSavedRestLeaveReviews();`);
assert.equal(run('JSON.stringify(o.r.snapshot)===saved'),true);
assert.equal(run('compute(o.e,ym).gross'),36650);
assert.equal(run('leaveStatus(o.e,Date.UTC(2026,11,31)).cur.remaining'),10,'future period does not charge the locked manual rest-day settlement');
run('o.e.sched.d6={type:"work",start:"09:00",end:"17:00"}');
assert.equal(run('leaveStatus(o.e,Date.UTC(2026,11,31)).cur.remaining'),10,'later schedule edits do not retroactively consume annual leave');

for(const mutate of [
  'o.r.days[0].out="11:00";o.r.days[0].wh=120',
  'o.r.annualEvents[0].hours=1',
  'o.r.absChoice[sat]={type:"sick",hours:1}',
  'o.e.sched.d6.end="13:00"',
  'o.e.base=38400',
  'o.e.base=35000;o.e.perfect=1000',
  'o.r.restLeaveReviews[sat].amount=451'
]){
  run('start();recordRestLeaveReview(o.e,ym,o.r,sat,450,note);'+mutate);
  assert.equal(run('approved().settlementBlocked'),true,mutate);
  assert.equal(run('val(approved().earnings,REST_LEAVE_WAGE_LABEL)'),0,mutate);
  assert.equal(run('setConfirm(o.e.id,true)'),false);
}
run(`start();recordRestLeaveReview(o.e,ym,o.r,sat,450,note);o.r.annualEvents[0].hours=1;invalidateSavedRestLeaveReviews();o.r.annualEvents[0].hours=2;`);
assert.equal(run('approved().settlementBlocked'),true,'restoring saved changed data must not reactivate an invalidated approval');
run(`o=fixture({work:false});o.r.annualEvents=[{date:sat,hours:3},{date:'2026-11-14',hours:3}];recordRestLeaveReview(o.e,ym,o.r,sat,650,note);`);
assert.equal(run('approved().settlementBlocked'),true,'each affected date needs its own approval');
run(`recordRestLeaveReview(o.e,ym,o.r,'2026-11-14',0,note);`);
assert.deepEqual(read('roll(approved())'),[0,650,36650,10,0]);
assert.equal(run('approved().settlementBlocked'),false);
assert.equal(run('validateState(state)'),undefined);
assert.match(run('hourDetail(approved(),REST_LEAVE_WAGE_LABEL)'),/2026-11-14： 0 元/);
run(`o=fixture({work:false,academic:true});o.r.annualEvents=[{date:sat,hours:3}];`);
assert.throws(()=>run('recordRestLeaveReview(o.e,ym,o.r,sat,650,note)'),/僅能/);
assert.equal(run('approved().settlementBlocked'),true);
console.log('PASS: per-day rest leave approval, 200+450 and 0+650, zero, privacy, revalidation, independent gates/outputs, advances, and locked/academic preservation.');
