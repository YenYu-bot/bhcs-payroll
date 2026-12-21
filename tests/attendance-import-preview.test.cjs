'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2] ?? require('node:path').join(__dirname,'../index.html'),'utf8');
const src=html.split('<script>')[1].split('</script>')[0];
const makeNode=()=>({value:'',html:'',options:[],style:{},classList:{add(){},remove(){}},addEventListener(){},appendChild(o){this.options.push(o);},querySelector(){return null;},set innerHTML(v){this.html=v;this.options=Array.from(v.matchAll(/<option value=/g));},get innerHTML(){return this.html;}});
const nodes=new Map(),get=id=>nodes.get(id)??(nodes.set(id,makeNode()),nodes.get(id));
const context={crypto:{randomUUID:()=>"12345678-1234-4567-8901-123456789abc"},URL,document:{createElement:()=>makeNode(),getElementById:get,addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,body:{appendChild(o){nodes.set(o.id,o);}}},window:{addEventListener(){}},localStorage:{getItem:()=>null},console,TextEncoder,TextDecoder,Blob,setTimeout,clearTimeout,setInterval,clearInterval,Intl,location:{origin:'https://yenyu-bot.github.io'}};
vm.createContext(context);
vm.runInContext(src.slice(0,src.indexOf('function bootUI()')),context);
const t=(q)=>JSON.parse(vm.runInContext('JSON.stringify('+q+')',context));
assert.ok(html.indexOf('data-v="calendar"')<html.indexOf('data-v="att"'));
assert.match(html,/id="v-calendar"/);
const run=s=>vm.runInContext(s,context);
get('pYear').value='2027';get('pMonth').value='1';get('encoding').value='utf-8';
run(`
const types=defaultSched();
const mk=(id,empNo,name)=>({id,empNo,name,sched:types});
state.employees=[mk('x','01','測試甲'),mk('y','02','測試乙'),mk('z','03','測試已確認'),mk('p','04','測試請假'),mk('q','05','測試他人')];
attendanceJournalRoster={rows:state.employees.map(e=>({name:e.name,account:'synthetic_'+e.id})),expires:Date.now()+600000,epoch:dataEpoch};
state.months['2027-02']={x:{days:[{date:'2027-02-01'}]},z:{confirmed:true,snapshot:{net:99},days:[]},p:{days:[{leaveDesk:true}]}};
localDB.ready=true;let writes=0;
save=()=>{writes++;return true;};renderAtt=openAbs=toast=()=>{};
const head=['員工編號','中文姓名','日期','打卡'];
const punch=[head,['99','測試甲','2027/2/1','09:00'],['','','','17:00'],['01','測試乙','2027-02-01','10:00'],['','','','17:00'],['03','測試已確認','2027-02-01','09:00'],['04','測試請假','2027-02-01','09:00'],['99','測試甲','2027-02-02','09:00'],['','','','17:00']];
const original=JSON.stringify(state);
`);
const msg=()=>get('parseMsg').innerHTML;
assert.equal(run(`_decX('&#x59D3;&#21517; &amp;#21517; &#x110000;')`),'姓名 &#21517; �');

run('ingestRows(punch,"<test>.xlsx")');
assert.match(msg(),/尚未寫入.*新增 1 人、更新 1 人、已確認略過 1 人、既有核對／請假保護略過 1 人/);
assert.match(msg(),/&lt;test&gt;/);
assert.deepEqual(t('attendancePreview.entries.map(x=>[x.eid,x.status,x.dates.length])'),[['x','overwrite',2],['y','add',1],['z','locked',1],['p','protected',1]]);
assert.deepEqual(t('[JSON.stringify(state)===original,curYM(),writes]'),[true,'2027-01',0]);
run('cancelAttendanceImport()');
assert.equal(t('commitAttendanceImport()'),false);
assert.deepEqual(t('[JSON.stringify(state)===original,curYM(),writes]'),[true,'2027-01',0]);
for(const [row,pattern] of [
 [['01','找不到的人','2027-02-01','09:00'],/找不到姓名/],
 [['99','測試甲','2027-02-30','09:00'],/日期無效/],
 [['99','測試甲','2027-03-01','09:00'],/檔案含多個月份/]
]){
 run('ingestRows([...punch,'+JSON.stringify(row)+'],"bad.xlsx")');
 assert.match(msg(),pattern);
 assert.deepEqual(t('[JSON.stringify(state)===original,attendancePreview,curYM(),writes]'),[true,null,'2027-01',0]);
}
run('ingestRows(punch,"late.xlsx");state.months["2027-02"].x.confirmed=true');
assert.equal(t('commitAttendanceImport()'),false);assert.match(msg(),/預覽已失效/);
run('delete state.months["2027-02"].x.confirmed;ingestRows(punch,"ok.xlsx")');
assert.equal(t('commitAttendanceImport()'),true);
assert.deepEqual(t('[curYM(),writes,state.months["2027-02"].x.days.length,state.months["2027-02"].y.days.length,state.months["2027-02"].p.days[0].leaveDesk,state.months["2027-02"].z.snapshot.net]'),['2027-02',1,2,1,true,99]);
assert.equal(t('commitAttendanceImport()'),false);
run('state.employees.push(mk("dup","01","測試甲"));ingestRows(punch,"duplicate.xlsx")');
assert.match(msg(),/有同名員工/);assert.equal(t('attendancePreview'),null);
run('state.employees.pop();attendanceJournalRoster.rows.shift();ingestRows(punch,"unbound.xlsx")');
assert.match(msg(),/教室日誌名冊找不到同名帳號/);assert.equal(t('attendancePreview'),null);
run('attendanceJournalRoster.rows.push({name:"測試甲",account:"synthetic_x"},{name:"另一人",account:"synthetic_x"});ingestRows(punch,"conflict.xlsx")');
assert.match(msg(),/教室日誌帳號重複/);assert.equal(t('attendancePreview'),null);
run('attendanceJournalRoster.rows.pop();attendanceJournalRoster.rows.push({name:"測試甲",account:"second_account"});ingestRows(punch,"journal-duplicate.xlsx")');
assert.match(msg(),/教室日誌有同名帳號/);assert.equal(t('attendancePreview'),null);
run('attendanceJournalRoster.rows.pop();ingestRows([["員工編號","日期","假別"],["01","2027-02-05","正常"]],"no-name.csv")');
assert.match(msg(),/須提供姓名欄/);assert.equal(t('attendancePreview'),null);
// Explicit categories cannot fall through to attendance; a valid zero is not missing.
run(`const simpleHead=['姓名','日期','假別','時數'];const simple=(category,hours)=>[simpleHead,['測試他人','2027-02-04',category,hours]];`);
for(const [category,hours] of [['正堂',4],['',4],['病假待核',4],['正常',0],['曠職',0],['休息日',0],['漏打卡',4],['漏打卡',0]]){
 run('ingestRows(simple('+JSON.stringify(category)+','+hours+'),"1.csv")');
 assert.match(msg(),/無法預覽/);assert.equal(t('attendancePreview'),null);
}
for(const [category,hours,expect] of [['曠職',4,['absent','work',4]],['國定假日',0,['holiday','work',0]],['國定假日出勤',4,['work','holidayWork',4]],['正常出勤',4,['work','work',4]],['特休',0,['annual','work',0]]]){
 run('ingestRows(simple('+JSON.stringify(category)+','+hours+'),"1.csv")');
 assert.deepEqual(t('((d)=>[d.status,d.kind,d.hours])(attendancePreview.entries[0].delta.days[0])'),expect);
}
run('cancelAttendanceImport()');
const enc=s=>{const b=Buffer.from(s);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};
(async()=>{
 await context.handleFile({name:'flat.csv',arrayBuffer:async()=>enc('員工編號,姓名,日期,假別,時數\n05,測試他人,2027-02-05,正常,5')});
 assert.match(msg(),/尚未寫入/);
 assert.deepEqual(t('[writes,state.months["2027-02"].q??null]'),[1,null]);
 assert.equal(t('commitAttendanceImport()'),true);
 assert.deepEqual(t('[writes,state.months["2027-02"].q.days[0].hours]'),[2,5]);
 context.DecompressionStream=DecompressionStream;
 const bytes=run('buildXlsx("測試", [["員工編號","姓名","日期","假別","時數"],["05","測試他人",46424,"病假",3]])');
 await context.handleFile({name:'flat.xlsx',arrayBuffer:async()=>bytes});
 assert.match(msg(),/尚未寫入/);
 assert.deepEqual(t('[attendancePreview.ym,attendancePreview.entries[0].delta.days[0].status,writes]'),['2027-02','sick',2]);
 let release;
 const reading=context.handleFile({name:'late.csv',arrayBuffer:()=>new Promise(r=>release=r)});
 await context.handleFile({name:'latest.csv',arrayBuffer:async()=>enc('員工編號,姓名,日期,假別,時數\n05,測試他人,2027-02-05,正常,4')});
 release(enc('員工編號,姓名,日期,假別,時數\n05,測試他人,2027-02-03,事假,3'));
 await reading;
 assert.equal(t('attendancePreview.fname'),'latest.csv');
 run('attendanceJournalRoster.expires=0');
 assert.equal(t('commitAttendanceImport()'),false);
 assert.match(msg(),/預覽已失效/);assert.equal(t('writes'),2);
 run('attendanceJournalRoster.expires=Date.now()+600000;ingestRows(simple("正常",4),"protected.csv");persistence.external=true');

 assert.equal(t('commitAttendanceImport()'),false);
 assert.equal(t('writes'),2);
 run('persistence.external=false;clearAttendanceJournalRoster();ingestRows(punch,"missing-roster.xlsx");');
 assert.match(msg(),/請先按「從教室日誌讀取名冊」/);
 const payload={type:'bhcs-journal-roster-v1',nonce:'12345678-1234-4567-8901-123456789abc',rows:[{name:'測試甲',account:'synthetic_x'}]};
 const acks=[];
 const origin='https://yenyu-bot.github.io',popup={location:{origin,pathname:'/bhcs-system/'},postMessage:(...args)=>acks.push(args)};
 context.window.open=url=>{assert.ok(url.startsWith(origin+'/bhcs-system/#payroll-roster='));return popup;};
 run('requestAttendanceJournalRoster()');
 for(const ev of [
   {origin:'https://untrusted.example',source:popup,data:payload},
   {origin,source:{},data:payload},
   {origin,source:popup,data:{...payload,nonce:'different'}},
   {origin,source:popup,data:{...payload,rows:[{name:'測試甲',account:'synthetic_x',password:'synthetic-no-transfer'}]}}
 ]){
   context.receiveAttendanceJournalRoster(ev);
   assert.equal(t('attendanceJournalRoster'),null);
 }
 context.receiveAttendanceJournalRoster({origin,source:popup,data:payload});
 assert.deepEqual(t('attendanceJournalRoster.rows'),payload.rows);
 assert.equal(acks.length,1);
 context.receiveAttendanceJournalRoster({origin,source:popup,data:payload});
 assert.equal(acks.length,1);
 run('clearAttendanceJournalRoster()');
 assert.equal(t('attendanceJournalRoster'),null);
 assert.equal(t('writes'),2);
 // Deferred persistence must not announce success or re-apply the import when explicitly retried.
 run(`
   attendanceJournalRoster={rows:state.employees.map(e=>({name:e.name,account:'synthetic_'+e.id})),expires:Date.now()+600000,epoch:dataEpoch};
   const pendingSave=[];let nextCalls=0;save=()=>{writes++;return new Promise(resolve=>pendingSave.push(resolve));};
   leavePortalRecheck=()=>{nextCalls++;};
   ingestRows(simple('正常',4),'controlled-save.csv');
 `);
 context.confirm=()=>true;
 const staged=context.commitAttendanceImport(true);
 assert.match(msg(),/正在保存/);assert.doesNotMatch(msg(),/匯入成功|核對已核准的假單/);
 assert.equal(t('nextCalls'),0);assert.equal(context.commitAttendanceImport(true),false);
 const recordCount=t('state.months["2027-02"].q.days.length');
 const noDuplicateLog=t('state.log.length');
 run('pendingSave.shift()(false)');
 assert.equal(await staged,false);
 assert.match(msg(),/尚未安全保存/);assert.match(msg(),/重試儲存/);assert.doesNotMatch(msg(),/匯入成功|核對已核准的假單/);
 assert.equal(t('attendanceCanImport()'),false);
 const retry=context.retryPayrollSave();
 assert.equal(context.retryPayrollSave(),false); // second request does not queue a write
 run('pendingSave.shift()(true)');
 assert.equal(await retry,true);assert.match(msg(),/出勤匯入成功|打卡匯入成功/);
 assert.deepEqual(t('[state.months["2027-02"].q.days.length,state.log.length,nextCalls]'),[recordCount,noDuplicateLog,1]);
 assert.equal(t('attendanceCanImport()'),true);
 // A completed save from a different data view must not flash success or continue to leave review.
 run(`ingestRows(simple('正常',5),'stale-save.csv');`);
 const stale=context.commitAttendanceImport(true);
 assert.match(msg(),/正在保存/);
 run('dataEpoch++;pendingSave.shift()(true)');
 assert.equal(await stale,false);
 assert.doesNotMatch(msg(),/匯入成功/);assert.equal(t('nextCalls'),1);
 console.log('PASS fresh journal roster three-way name-only attendance preview; exact impact and month; fail/cancel/stale atomic; synthetic CSV and XLSX readers; last async read wins');
})().catch(e=>{console.error(e);process.exitCode=1});
