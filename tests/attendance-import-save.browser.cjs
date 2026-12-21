// Run with Playwright and a local Chromium; no live requests or records are used.
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs = require('node:fs'), path = require('node:path');
const raw = fs.readFileSync(process.env.PAYROLL_TEST_HTML || path.join(__dirname,'../index.html'),'utf8');
const html = raw.replace(/<script\s+[^>]*src=[^>]*>\s*<\/script>/gi,'')
  .replace('const storageReady=startStorage();','const storageReady=Promise.resolve(false);');
const init = `
 const fixtureMonth='2027-02', fixtureId='attendance-qa';
 const teacher={id:fixtureId,empNo:'QA01',name:'合成考勤員工',payType:'monthly',base:36000,perfect:0,summer:0,otFixed:0,labor:0,health:0,fixedItems:[],hire:'2024-01-01',leaveSystem:'cal',yearEnd:'pay',sched:defaultSched()};
 state={version:3,settings:DEF_SETTINGS(),employees:[teacher],months:{},log:[]};
 const locked=blankRec();locked.confirmed=true;locked.snapshot={net:999};
 const original=JSON.stringify(locked);
 state.months[fixtureMonth]={'locked-qa':locked};
 localDB.ready=true;localDB.loaded=true;hideLock();$('storageSetup').style.display='none';
 attendanceJournalRoster={rows:[{name:teacher.name,account:'synthetic_qa'}],expires:Date.now()+600000,epoch:dataEpoch};
 $('pYear').value='2027';$('pMonth').value='2';document.querySelector('.step[data-v="att"]').click();
 let saveCalls=0,leaveChecks=0,resolveQA=null;
 const toastTexts=[];
 toast=txt=>toastTexts.push(txt);leavePortalRecheck=()=>leaveChecks++;
 save=()=>{saveCalls++;return new Promise(resolve=>{resolveQA=resolve;});};
 window.resolveSave=ok=>{if(!ok)reportSaveError(Error('synthetic storage failure'));else savedOK();resolveQA(ok)};
 window.attendanceQA=()=>({saveCalls,leaveChecks,toastTexts,logs:state.log.length,
  sameLocked:JSON.stringify(state.months[fixtureMonth]['locked-qa'])===original,
  dates:state.months[fixtureMonth][fixtureId]?.days.map(d=>d.date)||[]});
 `;
(async()=>{
 const b=await chromium.launch({executablePath:process.env.PAYROLL_CHROMIUM,args:['--no-sandbox','--disable-background-networking']});
 try {
  for(const w of [1280,390]){
   const p=await b.newPage({viewport:{width:w,height:844},hasTouch:w===390,isMobile:w===390});p.setDefaultTimeout(4500);
   const errors=[],requests=[];p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>requests.push(r.url()));
   await p.route('**/*',r=>r.abort());await p.setContent(html,{waitUntil:'domcontentloaded'});await p.addScriptTag({content:init});
   const fixture=()=>p.evaluate(()=>window.attendanceQA()), panel=p.locator('#parseMsg');
   const click=loc=>w===390?loc.tap():loc.click();
   const upload=()=>p.locator('#attFile').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',
      buffer:Buffer.from('姓名,日期,假別,時數\n合成考勤員工,2027-02-11,正常,5')});
   await upload();await panel.getByRole('status').filter({hasText:'尚未寫入'}).waitFor();
   assert.equal((await fixture()).saveCalls,0);
   await click(panel.getByRole('button',{name:'確認寫入 2027-02'}));
   assert.match(await panel.innerText(),/正在保存/);assert.doesNotMatch(await panel.innerText(),/匯入成功|核對已核准的假單/);
   await upload();assert.match(await panel.innerText(),/正在保存/);
   let a=await fixture();assert.equal(a.saveCalls,1);assert.equal(a.leaveChecks,0);assert.deepEqual(a.dates,['2027-02-11']);
   assert.equal(a.sameLocked,true);assert.equal(a.toastTexts.includes('出勤已核算'),false);
   await p.evaluate(()=>window.resolveSave(false));
   await panel.getByRole('status').filter({hasText:'尚未安全保存'}).waitFor();
   assert.doesNotMatch(await panel.innerText(),/匯入成功|核對已核准的假單/);
   assert.equal(await p.locator('#attChoose').getAttribute('aria-disabled'),'true');
   assert.equal((await fixture()).leaveChecks,0);
   await click(p.locator('#saveBanner').getByRole('button',{name:'重試儲存',exact:true}));
   await panel.getByRole('status').filter({hasText:'正在保存'}).waitFor();
   assert.equal((await fixture()).saveCalls,2);
   await p.evaluate(()=>window.resolveSave(true));
   await panel.getByRole('status').filter({hasText:'出勤匯入成功'}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'核對已核准的假單'}).count(),1);
   assert.equal(await p.locator('#attChoose').getAttribute('aria-disabled'),'false');
   a=await fixture();assert.deepEqual([a.saveCalls,a.leaveChecks,a.logs,a.sameLocked],[2,1,1,true]);
   assert.deepEqual(a.dates,['2027-02-11']);assert.equal(a.toastTexts.filter(t=>t==='出勤已核算').length,1);
   assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
   console.log('PASS attendance unsafe save / retry / success, '+w+'px');
   await p.close();
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
