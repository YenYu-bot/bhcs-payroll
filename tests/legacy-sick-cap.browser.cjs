// With Playwright installed: PAYROLL_CHROMIUM=/path/to/chromium node tests/legacy-sick-cap.browser.cjs
// The fixture replaces only app boot and persistence to prevent any payroll or cloud access.
const assert=require('node:assert/strict'); const {chromium}=require('playwright'); const fs=require('node:fs'),path=require('node:path');
const raw=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const html=raw.replace(/<script\s+[^>]*src=[^>]*>\s*<\/script>/gi,'').replace('const storageReady=startStorage();','const storageReady=Promise.resolve(false);');
const init=`
const ym='2026-12',id='fixture';
state={version:3,settings:DEF_SETTINGS(),employees:[],months:{},log:[]};
const e={id,name:'合成測試',payType:'monthly',base:36000,perfect:0,summer:0,otFixed:0,labor:0,health:0,fixedItems:[],hire:'2024-01-01',leaveSystem:'cal',yearEnd:'pay',sched:defaultSched()};
e.sched.d1={type:'work',start:'09:00',end:'15:30'};
const sickDay=date=>({date,status:'sick',kind:'work',hours:3.25});
const r=blankRec(),prior=blankRec(),old=blankRec();
r.days=[sickDay('2026-12-07')];prior.att.sick=236;old.confirmed=true;old.snapshot={leave:{sick:0.41}};
old.days=[sickDay('2026-11-02')];state.months['2026-10']={[id]:prior};state.months['2026-11']={[id]:old};state.months[ym]={[id]:r};state.employees.push(e);
const initial=JSON.stringify(old);
save=()=>Promise.resolve(true); addLog=()=>{}; localDB.ready=true;hideLock();document.getElementById('storageSetup').style.display='none';gotoMonth(ym);
window.fixture=()=>({sameOld:JSON.stringify(old)===initial,official:r.confirmed,review:r.reviews.legacySickCap,ded:r.reviews.sickUnpaid,amount:computeLive(e,ym,r).deducts.find(x=>x[0]==='病假扣薪')[1]});
`;
(async()=>{
const b=await chromium.launch({executablePath:process.env.PAYROLL_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking']});
try{
for(const w of [1280,390]){
 const page=await b.newPage({viewport:{width:w,height:844},isMobile:w===390,hasTouch:w===390});page.setDefaultTimeout(3500);
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));await page.route('**/*',r=>r.abort());
 await page.setContent(html,{waitUntil:'domcontentloaded'});await page.addScriptTag({content:init});
 const hist=()=>page.locator('.rv-tbl tr').filter({hasText:'逐項核對歷史病假半薪額度'}), over=()=>page.locator('.rv-tbl tr').filter({hasText:'病假逾年度 30 日改不給薪'});
 async function assertFits(){
  const bounds=await page.locator(".slip").evaluate(el=>{
    const slip=el.getBoundingClientRect();
    return { viewport:[innerWidth,document.documentElement.scrollWidth],
      buttons:[...el.querySelectorAll(".rv-tbl button")].map(b=>{const x=b.getBoundingClientRect();return [b.textContent.trim(),x.left>=slip.left-1&&x.right<=slip.right+1];})};
  });
  assert.equal(bounds.viewport[0],bounds.viewport[1],"page should not overflow horizontally");
  assert(bounds.buttons.length>=3,"the approval controls should be rendered");
  for(const [label,inside] of bounds.buttons)assert(inside,`${w}px: "${label}" must fit entirely within the slip`);
  const table=page.getByRole("table").filter({hasText:"逐項核對歷史病假半薪額度"});
  assert(await table.isVisible(),"the review stays accessible as a table");
  assert.equal(await table.evaluate(el=>getComputedStyle(el).display),w===390?"block":"table");
 }
 await assertFits();
 assert(await hist().isVisible());const detail=await hist().innerText();assert.match(detail,/2026-11/);assert.match(detail,/0.41 日/);assert.match(detail,/換算 0.5 日/);assert.match(detail,/比對原始假單/);
 await page.getByRole('button',{name:'全部通過',exact:true}).click();assert.match(await hist().innerText(),/待審核/);assert.match(await over().innerText(),/待審核/);
 await page.getByRole('button',{name:/^確認（待審核/}).click();let a=await page.evaluate(()=>window.fixture());assert.equal(a.official,false);assert.equal(a.sameOld,true);
 await over().getByRole('button',{name:'不採用逾額扣薪',exact:true}).click();a=await page.evaluate(()=>window.fixture());assert.equal(a.amount,300);assert.equal(a.review,undefined);assert.equal(a.sameOld,true);
 page.once('dialog',async d=>{assert.match(d.message(),/原始假單、當時班表/);await d.dismiss();});await hist().getByRole('button',{name:'已核對原始資料，與本次試算一致',exact:true}).click();
 assert.equal((await page.evaluate(()=>window.fixture())).review,undefined);
 page.once('dialog',async d=>{assert.match(d.message(),/原始假單、當時班表/);await d.accept();});const hbutton=hist().getByRole('button',{name:'已核對原始資料，與本次試算一致',exact:true});
 await hbutton.focus();assert.equal(await hbutton.evaluate(el=>document.activeElement===el),true);await page.keyboard.press('Enter');
 assert.equal((await page.evaluate(()=>window.fixture())).review.d,'ok');await over().getByRole('button',{name:'核對後採用本月扣薪',exact:true}).click();a=await page.evaluate(()=>window.fixture());
 assert.equal(a.amount,600);assert.equal(a.review.d,'ok');assert.equal(a.ded.d,'ok');assert.equal(a.sameOld,true);assert.equal(a.official,false);
 await assertFits();
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 const dims=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.querySelector('.rv-tbl').scrollWidth,document.querySelector('.slip-review').clientWidth]);console.log(JSON.stringify({viewport:w,dims,passed:true,requestCount:requests.length,errors}));
 await page.close();
}
}finally{await b.close();}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});