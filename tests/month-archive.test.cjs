const {readFileSync}=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const nodes=new Map();
const get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',style:{},appendChild(){},querySelector(){return null;},classList:{add(){},remove(){}},addEventListener(){}});return nodes.get(id);};
const x={document:{getElementById:get,createElement:()=>get('created'),addEventListener(){},querySelector(){return null;},querySelectorAll(){return []}},window:{addEventListener(){}},localStorage:{getItem:()=>null},location:{origin:'http://127.0.0.1'},
  Intl,Date,TextEncoder,TextDecoder,Blob,btoa,atob,structuredClone,crypto:require('node:crypto').webcrypto,console,
  setTimeout,clearTimeout};
vm.createContext(x);
vm.runInContext(source.slice(0,source.indexOf('function bootUI()')),x);
const ev=s=>vm.runInContext(s,x), obj=s=>JSON.parse(ev('JSON.stringify('+s+')'));
ev(`
  const synthetic={version:3,settings:{},employees:[{id:'a',name:'已改名'}],months:{'2020-01':{
    a:{confirmed:true,snapshot:{gross:36000,totalDed:100,net:35900,payrollIdentity:{name:'月結姓名'}},
       days:[{date:'2020-01-02',in:'09:17',out:'17:00',status:'work'}],lateEvents:[{date:'2020-01-02',late:17}],
       absChoice:{'2020-01-02':{type:'annual',min:17}},reviews:{private_review:{d:'ok'}}},
    orphan:{confirmed:true,snapshot:{gross:100,totalDed:0,net:100,payrollIdentity:{name:'離職合成'}},days:[]},
    blank:blankRec()},'2020-02':{}},log:[{ym:'2020-01',action:'確認'},{ym:'2020-02',action:'不應入檔'}]};
  const stamp='2026-12-03T09:00:00.000Z',ym='2020-01';
  const validation=monthArchivePayload(synthetic,ym,stamp,['a']);
`);
assert.equal(ev('monthArchiveHold("2030-02","2026-12-03T09:00:00.000Z")'),'2036-02-28');
assert.equal(ev('validation.retainThrough'),'2032-12-03');
const a=obj('validation');
assert.deepEqual(a.people.map(r=>[r.id,r.name,r.record.snapshot.net]),[['a','月結姓名',35900],['orphan','離職合成',100]]);
assert.deepEqual(a.log,[{ym:'2020-01',action:'確認'}]);
assert.equal(a.people[0].record.lateEvents[0].late,17);
assert.equal(a.people[0].record.absChoice['2020-01-02'].min,17);
assert.equal(a.people[0].record.reviews.private_review.d,'ok');
assert.throws(()=>ev('monthArchivePayload(synthetic,ym,stamp,["unconfirmed"])'),/未確認/);
assert.throws(()=>ev('monthArchivePayload(synthetic,"2021-01",stamp,[])'),/沒有可封存/);
ev('validation.people[0].record.days[0].in="09:00";');
assert.equal(ev('synthetic.months[ym].a.days[0].in'),'09:17');
assert.throws(()=>ev('validateMonthArchive({...validation,retainThrough:"2026-12-04"})'),/不支援/);
assert.throws(()=>ev('validateMonthArchive({...validation,people:[...validation.people,validation.people[0]]})'),/格式不完整/);
(async()=>{
 const r=await ev(`(async()=>{const pw='Only synthetic archive pass',salt=crypto.getRandomValues(new Uint8Array(16));
    const {iv,ct}=await encStr(JSON.stringify(validation),await deriveKey(pw,salt),salt);
    return {pw,json:JSON.stringify({format:MONTH_ARCHIVE_KIND,version:1,salt:b64(salt),iv,ct})};})()`);
 x.r=r;
 assert(!r.json.includes('月結姓名'));
 assert.equal((await ev('decodeMonthArchive(r.json,r.pw)')).people[0].record.snapshot.net,35900);
 await assert.rejects(ev('decodeMonthArchive(r.json,"wrong")'));
 await assert.rejects(ev('decodeMonthArchive(JSON.stringify({...JSON.parse(r.json),bhcsEnc:1}),r.pw)'),/不是|請選擇/);
 assert.throws(()=>ev('readBackupState(JSON.parse(r.json),"2020-01")'),/格式/);
 console.log('PASS month archive: freeze one month, dates/approvals, former employees, six years, encrypted round trip, wrong password and live restore refused');
})().catch(e=>{console.error(e);process.exitCode=1;});
