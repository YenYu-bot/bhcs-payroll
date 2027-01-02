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
assert.deepEqual(j("[hrAddMonths('2027-01',-1),hrAddMonths('2027-01',-11),hrAddMonths('2026-12',1)]"),['2026-12','2026-02','2027-01']);
assert.deepEqual(j("[hrYearBefore('2027-01-10'),hrYearBefore('2028-02-29')]"),['2026-01-10','2027-02-28']);
// 遲到：一年內（含當月共 12 個月）已給本人的提醒才算，用過的不重複
const rem=(date,min=20)=>({date,method:'當面簽收',min});
const basis=(reminders,records,ym)=>{r('book('+JSON.stringify({reminders:{w:reminders},records})+')');const x=j(`hrLateBasis(hrBook(),'w','${ym}')`);return [x.month,x.ready,x.used,!!x.recorded];};
const rec1=(id,event,x={})=>({id,emp:'w',date:event,event,level:'申誡',clause:'c',fact:'f',...x});
assert.deepEqual(basis({'2026-12':rem('2027-01-05')},[],'2027-01'),['2026-12',true,false,false],'across the new year');
assert.deepEqual(basis({'2026-03':rem('2026-04-05')},[],'2027-02'),['2026-03',true,false,false],'12th month still counts, months in between do not matter');
assert.deepEqual(basis({'2026-03':rem('2026-04-05')},[],'2027-03'),['',false,false,false],'13th month does not');
assert.deepEqual(basis({'2026-12':rem('2027-02-03')},[],'2027-01'),['2026-12',false,false,false],'given to the employee only after the month ended');
assert.deepEqual(basis({'2026-12':rem('2027-01-05',15)},[],'2027-01'),['',false,false,false]);
const first=rec1('a','2027-01-20',{basis:{late:'2027-01',reminder:'2026-12'}});
assert.deepEqual(basis({'2026-12':rem('2027-01-05')},[first],'2027-01'),['2026-12',false,true,true],'one month is punished once');
assert.deepEqual(basis({'2026-12':rem('2027-01-05')},[first],'2027-02'),['2026-12',false,true,false],'a used reminder is not counted again');
assert.deepEqual(basis({'2026-12':rem('2027-01-05'),'2027-01':rem('2027-02-05')},[first],'2027-02'),['2027-01',true,false,false],'the next reminder is');
assert.deepEqual(basis({'2026-12':rem('2027-01-05')},[{...first,voided:{reason:'x'}}],'2027-01'),['2026-12',true,false,false],'a voided record frees its reminder');
// 申誡一年內滿三次：跨月、跨年、滿 12 個月的邊界、折合過的不再計
const three=(records,cutoff,level='申誡')=>{r('book('+JSON.stringify({records})+')');return j(`(hrThree(hrBook(),'w','${level}','${cutoff}')||[]).map(x=>x.id)`);};
const A=rec1('a','2026-03-10'),B=rec1('b','2026-09-01'),C=rec1('c','2027-03-09');
assert.deepEqual(three([C,A,B],'2027-03-31'),['a','b','c'],'across months and years');
assert.deepEqual(three([A,B,{...C,event:'2027-03-10'}],'2027-03-31'),[],'a full 12 months later is outside');
assert.deepEqual(three([A,B],'2027-03-31'),[]);
assert.deepEqual(three([A,{...B,level:'小過'},C],'2027-03-31'),[]);
assert.deepEqual(three([A,{...B,emp:'other'},C],'2027-03-31'),[]);
assert.deepEqual(three([A,{...B,voided:{reason:'x'}},C],'2027-03-31'),[]);
const D=rec1('d','2027-04-01'),minor={...rec1('m','2027-03-20'),level:'小過',basis:{records:['a','b','c']}};
assert.deepEqual(three([A,B,C,minor,D],'2027-04-30'),[],'converted warnings are not counted again');
assert.deepEqual(three([A,B,C,{...minor,voided:{reason:'x'}}],'2027-04-30'),['a','b','c']);
assert.deepEqual(three([A,B,C],'2028-03-09'),[],'an old group stops showing after a year');
assert.deepEqual(three([{...A,event:undefined},B,C],'2027-03-31'),['a','b','c'],'records without an event day use the decision day');
// 因遲到記的申誡以月份計，含當月共 12 個月
const L=rec1('a','2026-04-02',{basis:{late:'2026-04',reminder:'2026-03'}});
assert.deepEqual(three([L,B,rec1('c','2027-03-31')],'2027-03-31'),['a','b','c']);
assert.deepEqual(three([L,B,rec1('c','2027-04-01')],'2027-04-30'),[]);
// 小過一年內滿三次：同樣的一年內與不重複規則，和申誡分開算
const M=(id,event,x={})=>rec1(id,event,{level:'小過',...x}),m1=M('m1','2026-03-10',{basis:{records:['a','b','c']}}),m2=M('m2','2026-12-31'),m3=M('m3','2027-03-09');
assert.deepEqual(three([m1,m2,m3],'2027-03-31','小過'),['m1','m2','m3'],'across the new year');
assert.deepEqual(three([m1,m2,m3],'2027-03-31'),[],'minor demerits are not warnings');
assert.deepEqual(three([m1,m2,{...m3,event:'2027-03-10'}],'2027-03-31','小過'),[],'a full 12 months later is outside');
assert.deepEqual(three([m1,m2,A],'2027-03-31','小過'),[]);
const major=rec1('M','2027-03-09',{level:'大過',basis:{records:['m1','m2','m3']}});
assert.deepEqual(three([m1,m2,m3,major,M('m4','2027-03-20')],'2027-03-31','小過'),[],'converted ones are not counted again');
assert.deepEqual(three([m1,m2,m3,{...major,voided:{reason:'x'}}],'2027-03-31','小過'),['m1','m2','m3']);
// 書面提醒一年內滿三次：遲到提醒和其他提醒合計，不論是否同類，以給本人的日期計
const W=(id,date,x={})=>({id,emp:'w',date,fact:'合成缺失'+id,action:'改善',method:'signed',...x});
const warn=(warnings,cutoff,reminders={},records=[])=>{r('book('+JSON.stringify({warnings,reminders:{w:reminders},records})+')');return j(`(hrThreeWarnings(hrBook(),'w','${cutoff}')||[]).map(x=>x.key)`);};
const w1=W('w1','2026-03-10'),w2=W('w2','2026-12-31'),w3=W('w3','2027-03-09');
assert.deepEqual(warn([w3,w1,w2],'2027-03-31'),['w1','w2','w3'],'across the new year, any kind');
assert.deepEqual(warn([w1,w2,{...w3,date:'2027-03-10'}],'2027-03-31'),[],'a full 12 months later is outside');
assert.deepEqual(warn([w1,w2],'2027-03-31'),[]);
assert.deepEqual(warn([w1,w2,{...w3,emp:'other'}],'2027-03-31'),[]);
assert.deepEqual(warn([w1,w2,{...w3,voided:{reason:'x'}}],'2027-03-31'),[]);
assert.deepEqual(warn([w1,w2,w3],'2028-03-09'),[],'an old group stops showing after a year');
const lateRem={'2026-12':rem('2027-01-05')};
assert.deepEqual(warn([w1,w2],'2027-03-31',lateRem),['w1','w2','late:2026-12'],'monthly lateness reminders count too');
assert.deepEqual(warn([w1,w2],'2027-03-31',{'2026-12':rem('2027-01-05',15)}),[],'only above 15 minutes');
const byLate=rec1('p','2027-01-20',{basis:{late:'2027-01',reminder:'2026-12'}});
assert.deepEqual(warn([w1,w2],'2027-03-31',lateRem,[byLate]),[],'a reminder already punished is not counted');
assert.deepEqual(warn([w1,w2],'2027-03-31',{'2027-01':rem('2027-02-05')},[byLate]),[],'nor is the month that was punished');
assert.deepEqual(warn([w1,w2],'2027-03-31',lateRem,[{...byLate,voided:{reason:'x'}}]),['w1','w2','late:2026-12']);
const byThree=rec1('q','2027-03-20',{basis:{warnings:['w1','w2','late:2026-12']}});
assert.deepEqual(warn([w1,w2,w3],'2027-03-31',lateRem,[byThree]),[],'only the one left is counted');
assert.deepEqual(basis(lateRem,[byThree],'2027-01'),['2026-12',false,true,false],'and the lateness rule cannot reuse it');
assert.deepEqual(basis({'2026-11':rem('2026-12-05'),...lateRem},[byThree],'2026-12'),['2026-11',false,false,true],'nor punish that month again');
// 獎懲與提醒只是紀錄，薪資不變
r('book({})');const before=j('live()');
r(`book(${JSON.stringify({reminders:{w:{'2026-11':rem('2026-12-05')}},records:[A,B,C,minor],warnings:[w1,w2,w3]})})`);assert.deepEqual(j('live()'),before);
r('book({})');
r("w.base=36000;state.months={}");
assert.match(r(`hrReminderText(w,'2026-12',live({${late}})).join('|')`),/2026-12-03：遲到 20 分.*第 21 條.*一年內（含這個月共 12 個月）/);
const ok=b=>r('validHrBook('+JSON.stringify(b)+')');
assert.equal(ok({reminders:{w:{'2026-12':{date:'2027-01-05',method:'當面簽收',min:20}}},records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',clause:'x',fact:'y'}]}),true);
// 舊資料沒有 warnings：照常通過檢查，讀取時不改動；有資料時經過雲端分片還原後一致
r("book({records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',clause:'x',fact:'y'}]})");
assert.deepEqual(j('hrBook().warnings'),[]);assert.equal(r('Object.hasOwn(state.settings.hrBook,"warnings")'),false);
r(`book(${JSON.stringify({warnings:[w1,{...w2,history:[w2]},{...w3,voided:{reason:'x',at:'t'}}]})})`);
assert.deepEqual(j('JSON.parse(cloudParts().core).settings.hrBook.warnings.map(x=>x.id)'),['w1','w2','w3']);
for(const bad of [{warnings:{}},{warnings:[{...w1,date:'2027-02-30'}]},{warnings:[{...w1,method:'gift'}]},{warnings:[{...w1,fact:5}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',basis:{warnings:'w1'}}]}])assert.equal(ok(bad),false,JSON.stringify(bad));
for(const bad of [{records:{}},{records:[{id:'a',emp:'w',date:'2027-02-30',level:'申誡'}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'開除'}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',event:'2027-13-01'}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'申誡',basis:{late:'2027-1',reminder:'2026-12'}}]},{records:[{id:'a',emp:'w',date:'2027-01-05',level:'小過',basis:{records:'a'}}]},{ot:{w:{'2026-12-02|holiday':{comp:60}}}},{ot:{w:{'2026-12-02|rest':{comp:-1}}}},{uses:[{id:'1',emp:'w',date:'2026-12-02',min:1.5,kind:'leave'}]},{uses:[{id:'1',emp:'w',date:'2026-12-02',min:1,kind:'gift'}]}])assert.equal(ok(bad),false,JSON.stringify(bad));
assert.throws(()=>r("state.settings.hrBook={uses:{}};validateState(state)"),/提醒、獎懲與補休/);
console.log('PASS: reminders, discipline records and compensatory leave; payroll is unchanged when unused.');
