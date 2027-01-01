'use strict';
// 遲到提醒、獎懲紀錄與補休帳：補休改變加班費、抵遲到早退、到期折發；沒有使用時薪資完全不變。只用合成資料。
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0];
const els=new Map(),node=()=>({value:'',options:[],appendChild(x){this.options.push(x);},addEventListener(){},style:{}});
const get=id=>els.get(id)??(els.set(id,node()),els.get(id));
const ctx=vm.createContext({document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll:()=>[]},window:{addEventListener(){}},Intl,console,setTimeout,clearTimeout,structuredClone});
const r=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(r('JSON.stringify('+s+')'));
r(source.slice(0,source.indexOf('function bootUI()')));
get('pYear').value=2026;get('pMonth').value=12;
r(`
 const w={id:'w',name:'合成月薪',payType:'monthly',base:36000,hire:'2020-01-01',sched:defaultSched(),lateePolicy:'both',leaveSystem:'anniv'};
 state.employees=[w];
 const rec=(x={})=>normRec({...blankRec(),otEvents:[{date:'2026-12-02',type:'weekday',hours:3},{date:'2026-12-05',type:'rest',hours:4}],...x});
 const live=x=>computeLive(w,'2026-12',rec(x));
 const book=b=>{state.settings.hrBook=b;validateState(state);};
`);
const plain=j('live()'),hr=plain.hr;
assert.equal(plain.compOt,undefined);
// 到期日：次月起 6 個月內、最遲當年 12/31、離職日
assert.equal(r("compExpiry('2027-01-15')"),'2027-07-31');
assert.equal(r("compExpiry('2027-05-31')"),'2027-11-30');
assert.equal(r("compExpiry('2027-06-01')"),'2027-12-31');
assert.equal(r("compExpiry('2027-12-20')"),'2027-12-31');
assert.equal(r("compExpiry('2027-01-15','2027-03-10')"),'2027-03-10');
// 只填申請單號，不影響薪資
r("book({ot:{w:{'2026-12-02|weekday':{no:'A-1'}}}})");
assert.deepEqual(j('live()'),plain);
// 平日 3 小時中 1 小時改補休：少發第 3 小時（加給三分之二）
r("book({ot:{w:{'2026-12-02|weekday':{comp:60},'2026-12-05|rest':{comp:240}}}})");
let c=j('live()');
const item=c.reviews.find(x=>x.key==='compOt');
assert.equal(item.st,'pending');assert.equal(item.amt,Math.round(hr*(5/3)+hr*(2*4/3+2*5/3)));
const ot=x=>x.earnings.find(([l])=>l==='加班費')[1];
assert.equal(ot(plain)-ot(c),item.amt);assert.equal(c.compOt.length,2);assert.match(c.otNote,/改給補休/);
c=j(`live({reviews:{compOt:{d:'ok',v:${JSON.stringify(item.sig)}}}})`);
assert.equal(c.reviews.find(x=>x.key==='compOt').st,'ok');
c=j(`live({reviews:{compOt:{d:'no',v:${JSON.stringify(item.sig)}}}})`);
assert.equal(c.reviews.find(x=>x.key==='compOt').st,'pending','only an explicit confirmation is accepted');
// 補休多於實際加班時，不會扣超過實際加班費
r("book({ot:{w:{'2026-12-02|weekday':{comp:6000}}}})");
assert.equal(ot(plain)-ot(j('live()')),Math.round(hr*(2*4/3+5/3)));
// 定額加班費或計時人員：擋下，不自動扣
assert.match(JSON.stringify(j("computeLive({...w,otFixed:5000},'2026-12',rec()).leavePayrollBlocks")),/人工核對/);
// 帳：先扣最早到期、過期不能用、不夠會回報
r("book({ot:{w:{'2027-01-10|weekday':{comp:60},'2027-06-05|rest':{comp:120}}},uses:[{id:'1',emp:'w',date:'2027-06-10',min:90,kind:'leave'}]})");
assert.deepEqual(j('compLedger(w).rows.map(x=>[x.date,x.left,x.expires])'),[['2027-01-10',0,'2027-07-31'],['2027-06-05',90,'2027-12-31']]);
assert.equal(r('compLedger(w).short'),0);
r("state.settings.hrBook.uses.push({id:'2',emp:'w',date:'2027-06-01',min:90,kind:'leave'})");
assert.equal(r('compLedger(w).short'),30,'leave earned later cannot cover an earlier day');
r("state.settings.hrBook.uses=[{id:'3',emp:'w',date:'2027-08-01',min:60,kind:'leave'}]");
assert.deepEqual(j('compLedger(w).rows.map(x=>x.left)'),[60,60],'expired balance stays for payout');
// 抵遲到早退：20 分鐘抵 5 分鐘後剩 15 分鐘，不扣薪、不列入提醒
const late="lateEvents:[{date:'2026-12-03',late:20,early:0}]";
r('book({})');
assert.equal(r(`live({${late}}).late.totalMin`),20);assert.equal(r(`hrLateMinutes(live({${late}}))`),20);
r("book({ot:{w:{'2026-12-02|weekday':{comp:60}}},uses:[{id:'4',emp:'w',date:'2026-12-03',min:5,kind:'late'}]})");
c=j(`live({${late}})`);
assert.equal(c.late.totalMin,15);assert.equal(c.late.over,false);assert.equal(r(`hrLateMinutes(live({${late}}))`),15);
r("state.settings.hrBook.uses[0].min=20");
assert.equal(r(`live({${late}}).late.totalMin`),0);
assert.equal(r(`live({${late},absChoice:{}}).late.detail.length`),0);
// 折發：按加班當月算出的金額與剩餘比例；已確認的月份用快照
r("book({ot:{w:{'2026-12-05|rest':{comp:240}}},uses:[{id:'5',emp:'w',date:'2026-12-20',min:60,kind:'leave'}]});state.months['2026-12']={w:rec()}");
const value=hr*(2*4/3+2*5/3);
assert.equal(r('compPayout(w,compLedger(w).rows[0])'),Math.ceil(value*180/240-1e-9));
r("state.months['2026-12'].w.snapshot=JSON.parse(JSON.stringify(live()));state.months['2026-12'].w.confirmed=true;w.base=50000");
assert.equal(r('compPayout(w,compLedger(w).rows[0])'),Math.ceil(value*180/240-1e-9),'a later raise does not change the value of earlier overtime');
r("delete state.months['2026-12'].w.snapshot.compOt");
assert.equal(r('compPayout(w,compLedger(w).rows[0])'),null);
// 提醒文字與資料檢查
assert.equal(r("hrPrevMonth('2027-01')"),'2026-12');
r("w.base=36000;state.months={}");
assert.match(r(`hrReminderText(w,'2026-12',live({${late}})).join('|')`),/2026-12-03：遲到 20 分.*第 21 條/);
const ok=b=>r('validHrBook('+JSON.stringify(b)+')');
assert.equal(ok({reminders:{w:{'2026-12':{date:'2027-01-05',method:'當面簽收',min:20}}},records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',clause:'x',fact:'y'}]}),true);
for(const bad of [{records:{}},{records:[{id:'a',emp:'w',date:'2027-02-30',level:'申誡'}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'開除'}]},{ot:{w:{'2026-12-02|holiday':{comp:60}}}},{ot:{w:{'2026-12-02|rest':{comp:-1}}}},{uses:[{id:'1',emp:'w',date:'2026-12-02',min:1.5,kind:'leave'}]},{uses:[{id:'1',emp:'w',date:'2026-12-02',min:1,kind:'gift'}]}])assert.equal(ok(bad),false,JSON.stringify(bad));
assert.throws(()=>r("state.settings.hrBook={uses:{}};validateState(state)"),/提醒、獎懲與補休/);
console.log('PASS: reminders, discipline records and compensatory leave; payroll is unchanged when unused.');
