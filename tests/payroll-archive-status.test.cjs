const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const section=(begin,end)=>html.slice(html.indexOf(begin),html.indexOf(end,html.indexOf(begin)));
const elements={workbenchArchiveStatus:{},monthCloudSummary:{},monthCloudMonth:{value:'2026-11'}};
const cache=new Map(),user={uid:'syntheticA',emailVerified:true};
const ctx=vm.createContext({
  $:id=>elements[id],cloud:{user,auth:{currentUser:user}},sec:{key:{},locked:false},
  connectedMonthArchive:()=>{},validArchiveMonth:x=>/^2026-(11|12)$/.test(x),
  state:{months:{'2026-11':{synth:{confirmed:true,confirmedAt:'before'}}}},
  curYM:()=>'2026-11',navigator:{onLine:true},
  sessionStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
});
vm.runInContext(section('const archiveObservations=','function monthArchiveDecoder'),ctx);
const evalIn=s=>vm.runInContext(s,ctx);
evalIn('renderArchiveStatus()');
assert.match(elements.workbenchArchiveStatus.textContent,/尚未查詢/);
evalIn(`rememberArchiveStatus('2026-11',{state:'empty'})`);
assert.match(elements.workbenchArchiveStatus.textContent,/尚未封存/);
evalIn(`rememberArchiveStatus('2026-11',{state:'failed',code:'network'});archiveObservations.clear();renderArchiveStatus()`);
assert.match(elements.workbenchArchiveStatus.textContent,/上次封存失敗.*網路/);
elements.monthCloudMonth.value='2026-12';evalIn('renderArchiveStatus()');
assert.match(elements.monthCloudSummary.textContent,/2026-12.*尚未查詢/);
evalIn(`rememberArchiveStatus('2026-11',{state:'sealed',verifiedKey:sec.key,mark:monthChangeMark('2026-11'),count:2,created:'2026-11-30T10:00:00Z',warnings:[{name:'abcdef012345'}]})`);
assert.match(elements.workbenchArchiveStatus.textContent,/已封存.*2 份.*abcdef01/);
assert.equal(cache.size,0);
assert.equal(evalIn("archiveVerifiedHere('2026-11')"),true);
evalIn("state.months['2026-11'].synth.confirmedAt='after'");
assert.equal(evalIn("archiveVerifiedHere('2026-11')"),false);
evalIn('archiveObservations.clear();renderArchiveStatus()');
assert.match(elements.workbenchArchiveStatus.textContent,/尚未查詢/);
evalIn("rememberArchiveStatus('2026-11',{state:'failed',code:'permission'})");
evalIn("cloud.user=cloud.auth.currentUser={uid:'syntheticB',emailVerified:true};renderArchiveStatus()");
assert.match(elements.workbenchArchiveStatus.textContent,/尚未查詢/);
evalIn('sec.locked=true;renderArchiveStatus()');
assert.equal(elements.workbenchArchiveStatus.hidden,true);
assert.equal(elements.workbenchArchiveStatus.textContent,'');
for(const [code,want] of [['storage/unauthorized','permission'],['storage/retry-limit-exceeded','network'],['archive/integrity','prior']]){
  assert.equal(evalIn(`archiveFailureCode({code:${JSON.stringify(code)}})`),want);
}
assert.doesNotMatch(html,/window\.FB_BASE|getDownloadURL\(/);
assert.doesNotMatch(html,/<meta[^>]+Content-Security-Policy/i);
assert.match(html,/const FB_BASE='https:\/\/www\.gstatic\.com\/firebasejs\/10\.12\.2\/'/);
evalIn("cloud.user=cloud.auth.currentUser={uid:'syntheticC',emailVerified:true};sec.locked=false;rememberArchiveStatus('2026-11',{state:'incomplete'});");
assert.match(elements.workbenchArchiveStatus.textContent,/本次尚未封存.*未確認/);
assert.doesNotMatch(elements.workbenchArchiveStatus.textContent,/失敗/);
assert.match(html,/act==='archive'[\s\S]{0,340}syncNowWithMonthArchive\(\)/);
assert.match(html,/id="cloudSyncNow" onclick="syncNowWithMonthArchive\(\)"/);
assert.match(html,/下載本機加密封存（不上傳）/);
assert.match(html,/舊封存仍需舊密碼/);
console.log('PASS Archive status: conservative reload, month/account isolation, failure text, workbench routing and fixed SDK source');
