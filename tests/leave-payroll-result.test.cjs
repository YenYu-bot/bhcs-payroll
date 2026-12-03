'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script>')[1].split('</script>')[0];
assert(source.includes('function bootUI()'));
const date='2026-11-16', year='2026', month='11';
const els=new Map(),node=()=>({value:'',options:[],appendChild(x){this.options.push(x);},addEventListener(){},style:{}});
const get=id=>els.get(id)??(els.set(id,node()),els.get(id));
const ctx=vm.createContext({document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll:()=>[]},window:{addEventListener(){}},Intl,console,Blob,setTimeout,clearTimeout});
const r=s=>vm.runInContext(s,ctx),read=s=>JSON.parse(r('JSON.stringify('+s+')'));
r(source.slice(0,source.indexOf('function bootUI()')));
get('pYear').value=year;get('pMonth').value=month;
r(`
const ym="2026-11",day="2026-11-16", first='A'.repeat(20),other='B'.repeat(20);
const claim=(type,extra={})=>({employeeId:'calc-fixture-id',date:day,type,minutes:0,start:'',end:'',status:'approved',scope:'production',...extra});
let nWrites=0;
function setup({hourly=false,workday=8}={}){
 const e={id:'calc-fixture-id',name:'測試員工',payType:hourly?'hourly':'monthly',base:36000,rate:220,perfect:1000,summer:0,otFixed:0,labor:0,health:0,fixedItems:[],hire:'2024-01-01',leaveSystem:'cal',yearEnd:'carry',brkMin:30,brkAfter:4,sched:defaultSched()};
 const g={type:'work',start:'13:30',end:workday===8?'22:00':'20:30',breakM:30};
 for(let i=1;i<=5;i++)e.sched['d'+i]={...g};
 state={version:3,settings:DEF_SETTINGS(),employees:[e],months:{}};
 localDB.ready=true;sec.key={};sec.locked=false;sec.locking=false;cloud.conflict=false;nWrites=0;
 return e;
}
dataOp=fn=>Promise.resolve().then(()=>fn(dataEpoch));
replaceLocalState=async (next,k,s,e,expected)=>{validateState(next);if(JSON.stringify(state)!==expected)throw Error('測試狀態已更新');state=JSON.parse(JSON.stringify(next));nWrites++};
savedOK=schedulePush=renderActive=toast=save=()=>{};
const raw=()=>leaveDeskRaw('calc-fixture-id',ym);
const calc=()=>computeLive(emp('calc-fixture-id'),ym,raw()||blankRec());
const amounts=()=>{const c=calc();return {net:c.net,gross:c.gross,attendance:c.earnings.find(x=>x[0]==='全勤獎金')?.[1]||0,unpaid:c.deducts.find(x=>x[0]==='事假扣薪')?.[1]||0,sick:c.deducts.find(x=>x[0]==='病假扣薪')?.[1]||0,annual:c.leave.annualH,hours:raw()?.days[0]?.hours??null,pending:c.reviews.filter(x=>x.st==='pending').map(x=>x.key)};};
`);
(async()=>{
 const table=[];
 const cases=[
  ['annual',0,0,8,1000],['paidLeave',0,0,0,1000],['personal',1200,0,0,0],
  ['family',1233,0,0,1000],['carePersonal',1233,0,0,1000],['sick',0,616,0,967]
 ];
 const approve=()=>r("approveAll('calc-fixture-id')");
 r('setup()');
 const base=read('amounts()');
 for(const [type,unpaid,sick,annual,attendance] of cases){
  r('setup()');
  const status=await r(`leavePortalApply(claim('${type}',{status:'pending'}),first)`);
  assert.equal(status.ok,false);
  assert.equal(read('nWrites'),0);
  const z=await r(`leavePortalApply(claim('${type}'),first)`);assert.equal(z.ok,true,JSON.stringify(z));
  approve();
  const a=read('amounts()');table.push({type,...a,delta:a.net-base.net});
  assert.equal(a.annual,annual,type);assert.equal(a.attendance,attendance,type);assert.equal(a.hours,8,type);
  assert.equal(a.unpaid,unpaid,type);assert.equal(a.sick,sick,type);
  const re=await r(`leavePortalApply(claim('${type}'),first)`);assert.equal(re.already,true);
  assert.equal((await r(`leavePortalApply(claim('${type}'),other)`)).ok,false);
  assert.equal(read('nWrites'),1);assert.deepEqual(read('amounts()'),a);
 }
 console.table(table);
 r('setup({workday:6.5})');
 assert.equal((await r("leavePortalApply(claim('annual'),first)")).ok,true);
 assert.equal(read('amounts().annual'),6.5);
 // A verified 6.5-hour full shift is one paid-sick day, not 6.5/8.
 r('setup({workday:6.5});emp("calc-fixture-id").base=35000');
 assert.equal((await r("leavePortalApply(claim('sick'),first)")).ok,true);
 assert.equal(read('raw().days[0].leaveDeskFull'),true);
 assert.deepEqual(read('[amounts().attendance,amounts().sick,calc().leave.sick]'),[967,599,1]);
 assert.match(read('calc().warns.join(" ")'),/普通病假按當日淨排班折算/);
 r('delete raw().days[0].leaveDeskFull'); // Older imports have only the exact shift hours.
 assert.deepEqual(read('[amounts().attendance,amounts().sick,calc().leave.sick]'),[967,599,1]);
 r('raw().overrides["全勤獎金"]=0');
 assert.deepEqual(read('[amounts().attendance,amounts().sick]'),[0,583]);
 r('raw().overrides["全勤獎金"]=1000');
 assert.equal(read('amounts().sick'),600);
 assert.equal(read('leaveBefore(emp("calc-fixture-id"),"2026-12").sick'),1);
 r('raw().confirmed=true;raw().snapshot={net:99999}');
 assert.equal(read('compute(emp("calc-fixture-id"),ym).net'),99999);
 r('setup({workday:6.5});emp("calc-fixture-id").base=35000');
 const sickPart=await r("leaveDeskRegister({id:'calc-fixture-id',date:day,type:'sick',full:false,hours:3.25},leaveDeskInspect('calc-fixture-id',day).token)");
 assert.equal(sickPart.ok,true);
 assert.equal(read('raw().days[0].leaveDeskFull'),false);
 assert.equal(read('calc().leave.sick'),0.5);
 assert.equal(read('amounts().sick'),299);
 assert.equal(r('attSum(calc()).sick'),'0.5 天（3 小時 15 分鐘）');
 async function checkSickSlip(expected,days,hours,deduction){
  approve();
  assert.equal(r('verifiedLeaveClose(ym,{pending:0,needsProof:0,approved:0,unknown:0},Date.now());setConfirm("calc-fixture-id",true)'),true);
  assert.deepEqual(read('[raw().snapshot.leave.sickDayUnits,raw().snapshot.leave.sickHours,amounts().sick]'),[days,hours,deduction]);
  r('var sickDownloads=[];dl=(blob)=>sickDownloads.push(blob);renderSlips();exportWord()');
  assert.ok(get('slips').innerHTML.includes(expected));
  const word=r('sickDownloads[0]');
  assert.ok(word,'confirmed Word output');
  assert.ok((await word.text()).includes('<b>病假</b>：'+expected));
  r('delete raw().snapshot.leave.sickHours');
  const legacy=r('JSON.stringify(raw().snapshot)');
  r('renderSlips();exportWord()');
  assert.ok(!get('slips').innerHTML.includes(expected));
  assert.ok((await r('sickDownloads[1]').text()).includes('<b>病假</b>：'+days+' 天　｜'));
  assert.equal(r('JSON.stringify(raw().snapshot)'),legacy);
  r('raw().confirmed=false;raw().snapshot=null');
 }
 await checkSickSlip('0.5 天（3 小時 15 分鐘）',0.5,3.25,299);

 r('raw().days[0].hours=6.5'); // The entire shift still equals one day.
 assert.equal(read('calc().leave.sick'),1);
 await checkSickSlip('1 天（6 小時 30 分鐘）',1,6.5,599);
 r('delete raw().days[0].leaveDeskFull;raw().days.push({date:day,status:"work",kind:"work",hours:1,in:"13:30",out:"14:30",punches:2})');
 assert.equal(read('calc().leave.sick'),0.81,'a mixed attendance day is not promoted automatically');
 assert.match(read('calc().leavePayrollBlocks.join(" ")'),/病假時數.*不符/);
 r('raw().days.pop();raw().days[0].hours=3.25');
 assert.equal(read('calc().leave.sick'),0.5);
 r(`Object.assign(emp("calc-fixture-id").sched.d1,{wStart:"13:30",wEnd:"21:30"});state.settings.seasons={winterStart:day,winterEnd:day};raw().days[0].hours=3.75;`);
 await checkSickSlip('0.5 天（3 小時 45 分鐘）',0.5,3.75,299);
 r('raw().days.push({...raw().days[0],date:"2026-11-17",wk:"二",hours:3.25})');
 assert.equal(read('calc().leave.sick'),1,'a mixed term and vacation month resolves the divisor per date');
 assert.equal(r('attSum(calc()).sick'),'1 天（7 小時）');
 assert.match(read('calc().warns.join(" ")'),/3.75 ÷ 7.5.*3.25 ÷ 6.5/);
 r('raw().snapshot=calc();raw().confirmed=true;state.settings.seasons={}');
 assert.equal(read('leaveBefore(emp("calc-fixture-id"),"2026-12").sick'),1,'new locked snapshots preserve the exact sick-day total');
 r(`setup();const lr=mrec("calc-fixture-id",ym);lr.lateEvents=[
   {date:"2026-11-18",late:0,early:5},{date:"2026-11-16",late:8,early:4},{date:"2026-11-16",late:2,early:0}];
   lr.days=[{date:"2026-11-16",status:"work",kind:"work",hours:8},{date:"2026-11-18",status:"work",kind:"work",hours:8}];
   emp("calc-fixture-id").lateePolicy="deduct";`);
 approve();
 r('setReview("calc-fixture-id","attend","ok")');
 assert.equal(r('setConfirm("calc-fixture-id",true)'),true,JSON.stringify(read("[calc().leavePayrollBlocks,amounts().pending,leaveCloseBlock(ym)]")));
 const expectedLate=['平日列入計薪規則的遲到／早退合計 19 分鐘（遲到 10 分鐘、早退 9 分鐘）',
   '<td>2026-11-16</td><td>10 分鐘</td><td>4 分鐘</td>','<td>2026-11-18</td><td>—</td><td>5 分鐘</td>'];
 const freeze=r('JSON.stringify(raw().snapshot)');
 r('raw().lateEvents=[];sickDownloads=[];renderSlips();exportWord()');
 const lateWord=await r('sickDownloads[0]').text();
 for(const line of expectedLate){
  assert.ok(get('slips').innerHTML.includes(line));
  assert.ok(lateWord.includes(line));
 }
 assert.equal(r('JSON.stringify(raw().snapshot)'),freeze);
 assert.match(r('slipAttendanceTables({late:{totalMin:20},locked:true})'),/日期未記錄.*未拆分 20 分鐘.*舊薪資單未保存完整逐日資料/);
 r(`setup();const doc=mrec("calc-fixture-id",ym);
 doc.days=[
   {date:"2026-11-16",wk:"一",status:"work",kind:"work",hours:7,in:"09:20",out:"17:00",source:"PRIVATE_TEST"},
   {date:"2026-11-17",wk:"二",status:"protectedSick",kind:"work",hours:1,reason:"PRIVATE_TEST"},
   {date:"2026-11-18",wk:"三",status:"sick",kind:"work",hours:2,leaveDesk:true,photo:"PRIVATE_TEST"}
 ];
 doc.absChoice={"2026-11-16":{type:"annual",min:20,hours:20/60}};
 doc.annualEvents=[{date:"2026-11-19",hours:0.75}];
 doc.att.personal=1;
 doc.lateEvents=[{date:"2026-11-16",late:20,early:0}];`);
 const detailTable=r('slipAttendanceTables(calc())');
 assert.match(detailTable,/<td>2026-11-16<\/td><td>20 分鐘<\/td><td>—<\/td><td>已按特休處理/);
 assert.match(detailTable,/<td>2026-11-16<\/td><td>特休<\/td><td>20 分鐘<\/td><td>缺勤核定/);
 assert.match(detailTable,/<td>2026-11-17<\/td><td>受保護病假<\/td><td>1 小時/);
 assert.match(detailTable,/<td>2026-11-18<\/td><td>病假<\/td><td>2 小時/);
 assert.match(detailTable,/<td>2026-11-19<\/td><td>特休<\/td><td>45 分鐘/);
 assert.match(detailTable,/<td>日期未記錄<\/td><td>事假<\/td><td>1 小時/);
 assert.doesNotMatch(detailTable,/PRIVATE_TEST|安胎|流產/);
 r('raw().snapshot=calc();raw().confirmed=true;raw().days=[];raw().absChoice={};raw().lateEvents=[];raw().annualEvents=[];raw().att.personal=0');
 assert.equal(r('slipAttendanceTables(compute(emp("calc-fixture-id"),ym))'),detailTable,'historical details are frozen in the slip, not reconstructed from edited attendance');

 assert.match(r('lateSlipNotes({late:{totalMin:20}}).join(" ")'),/未拆分 20 分鐘.*逐日明細未記錄/);
 assert.match(r('lateSlipNotes({late:{detail:[{date:"2026-11-16",m:15}],totalMin:15}}).join(" ")'),/2026-11-16 未拆分 15 分鐘/);
 assert.deepEqual(read('lateSlipNotes({late:{totalMin:0},restShort:[]})'),[]);
 r('setup()');
 const p=await r("leavePortalApply(claim('personal',{start:'13:30',end:'17:30',minutes:240}),first)");
 assert.equal(p.ok,false); assert.match(p.error,/部分時段/);assert.equal(read('nWrites'),0);
 const manual=await r("leaveDeskRegister({id:'calc-fixture-id',date:day,type:'personal',full:false,hours:4},leaveDeskInspect('calc-fixture-id',day).token)");
 assert.equal(manual.ok,true);approve();const four=read('amounts()');assert.equal(four.hours,4);assert.equal(four.unpaid,600);
 r('setup()');
 const realBreak=await r("leaveDeskRegister({id:'calc-fixture-id',date:day,type:'personal',full:false,hours:3.5},leaveDeskInspect('calc-fixture-id',day).token)");
 assert.equal(realBreak.ok,true);approve();const threeHalf=read('amounts()');assert.equal(threeHalf.hours,3.5);assert.equal(threeHalf.unpaid,525);
 r('setup()');
 assert.equal((await r("leavePortalApply(claim('annual'),first)")).ok,true);
 assert.equal((await r("leavePortalApply(claim('annual',{date:'2026-11-17'}),other)")).ok,true);
 assert.equal(read('amounts().annual'),16);
 assert.equal((await r("leavePortalApply(claim('annual',{date:'2026-12-01'}),'C'.repeat(20))")).ok,false);
 assert.equal(read('nWrites'),2);
 r('setup({hourly:true})');
 assert.equal((await r("leavePortalApply(claim('annual'),first)")).ok,false);
 assert.equal(read('nWrites'),0);
 r('setup();state.months[ym]={"calc-fixture-id":blankRec()};raw().days=[{date:day,status:"work",kind:"work",in:"13:30",out:"22:00",hours:8,wh:480,punches:2}]');
 assert.equal((await r("leavePortalApply(claim('personal'),first)")).ok,false);assert.equal(read('nWrites'),0);
 r('setup();state.months[ym]={"calc-fixture-id":blankRec()};raw().confirmed=true');
 assert.equal((await r("leavePortalApply(claim('annual'),first)")).ok,false);assert.equal(read('nWrites'),0);
 console.log('BASE',base,'MANUAL_4H',four,'MANUAL_3H30',threeHalf);
 console.log('PASS full pipeline leavePortalApply -> validated payroll attendance -> computeLive; part-time / partial / duplicates / locked months stay safe.');
})().catch(e=>{console.error(e);process.exitCode=1;});
