"""Real payroll UI; isolated in-browser leave service and synthetic employee only."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://yenyu-bot.github.io/bhcs-payroll/'
FIREBASE = {
    'app': """export const getApps=()=>[];export const initializeApp=(config,name)=>({name});""",
    'auth': """export const getAuth=a=>a;export const setPersistence=async()=>{};export const inMemoryPersistence={};export class GoogleAuthProvider{};export function onAuthStateChanged(a,cb){a.ob=cb;cb(null);return ()=>{};} export async function signInWithPopup(a){a.currentUser={uid:'synth-manager'};await a.ob(a.currentUser);} export async function signOut(a){a.currentUser=null;await a.ob?.(null);}""",
    'firestore': """
export const getFirestore=a=>a,collection=(db,c)=>c,doc=(...args)=>args.at(-1),where=(...args)=>args;
export const orderBy=(...args)=>args,query=(root,...args)=>args,limit=(...x)=>x,startAfter=(...x)=>x;
export const serverTimestamp=()=>Date.now();
const rows=window.testRequests;
const snap=id=>({id,exists:()=>!!rows[id],data:()=>structuredClone(rows[id])});
export async function getDocFromServer(id){return id==='synth-manager'?{exists:()=>true,data:()=>({active:true,role:'manager'})}:snap(id);}
export async function getDocsFromServer(q){
 const docs=Object.keys(rows).map(snap).filter(r=>q.every(([k,op,v])=>op==='=='?r.data()[k]===v:op==='>='?r.data()[k]>=v:op==='<='?r.data()[k]<=v:true));
 return {docs,empty:!docs.length,size:docs.length};
}
export async function updateDoc(id,data){Object.assign(rows[id],data);}
export async function runTransaction(_db,work){
 if(window.failSettlement){window.failSettlement=false;throw new Error('合成：暫時無法回寫狀態');}
 await work({get:async id=>snap(id),update:(id,data)=>Object.assign(rows[id],data)});
}
"""
}
TYPES = {'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}

def route(r):
    u=urlparse(r.request.url)
    if u.hostname=='www.gstatic.com' and u.path.endswith('.js'):
        key=u.path.split('firebase-')[-1].split('.')[0]
        if key in FIREBASE:
            return r.fulfill(body=FIREBASE[key],content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'})
    if u.hostname=='yenyu-bot.github.io' and u.path.startswith('/bhcs-payroll/'):
        p=ROOT/(u.path.removeprefix('/bhcs-payroll/') or 'index.html')
        if p.is_file() and p.suffix in TYPES:
            return r.fulfill(body=p.read_bytes(),content_type=TYPES[p.suffix])
    return r.abort()

SETUP = """async()=>{
  $('pYear').value='2026';$('pMonth').value='12';
  const sched=defaultSched();for(let i=1;i<=5;i++)sched['d'+i]={type:'work',start:'09:00',end:'17:00'};
  state.employees=[{id:'a',name:'合成甲',payType:'monthly',base:36000,hire:'2024-01-01',sched}];
  const owner='leave_'+'A'.repeat(24);
  state.settings.leaveJournalLinks={[owner]:{employeeId:'a'}};
  const base={owner,employeeId:owner,employeeLabel:'合成甲',payrollMatch:'journalName',scope:'production',status:'pending',type:'personal',minutes:0,start:'',end:'',proofRequired:false};
  window.testRequests={
    ['a'.repeat(20)]:{...base,date:'2026-12-08'},
    ['b'.repeat(20)]:{...base,date:'2026-12-09',status:'approved'},
    ['c'.repeat(20)]:{...base,date:'2026-12-10',status:'approved'},
    ['d'.repeat(20)]:{...base,date:'2026-12-11',status:'approved',minutes:60,start:'15:00',end:'16:00'},
    ['e'.repeat(20)]:{...base,date:'2026-12-14',status:'approved'}
  };
  attendanceJournalRoster={rows:[{name:'合成甲',account:'synth_account'}],expires:Date.now()+600000,epoch:dataEpoch};
  $('secNew').value=$('secNew2').value='synthetic-password';return await setPass();
}"""
FILE = """姓名,日期,打卡,備註
合成甲,2026-12-08,,
,2026-12-09,09:00,WH=08H00
,,17:00,
,2026-12-11,,
,2026-12-14,,
""".encode()

def check(browser,width):
    ctx=browser.new_context(viewport={'width':width,'height':850})
    ctx.route('**/*',route);page=ctx.new_page();page.on('dialog',lambda d:d.accept())
    page.goto(URL);page.evaluate('async()=>await storageReady')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    assert page.evaluate(SETUP)
    page.locator('#stepNav [data-v=leaveDesk]').click()
    page.get_by_role('button',name='開啟主管審核').click()
    page.get_by_role('button',name='使用主管 Google 帳號登入').click()
    box=page.locator('#leavePortalManager')
    card=box.locator('.lv-record').filter(has_text='2026-12-08')
    card.get_by_role('button',name='核准（不帶入考勤）').click()
    expect(card).to_contain_text('已核准，待核對考勤')
    assert page.evaluate("!leaveDeskRaw('a','2026-12')")
    page.locator('#stepNav [data-v=att]').click();page.locator('#encoding').select_option('utf-8')
    page.locator('#attFile').set_input_files({'name':'synthetic.csv','mimeType':'text/csv','buffer':FILE})
    page.get_by_role('button',name='確認寫入 2026-12').click()
    page.locator('#parseMsg').get_by_role('button',name='核對已核准的假單').click()
    sign=box.get_by_role('button',name='使用主管 Google 帳號登入')
    if sign.is_visible():
        sign.click()
    expect(box).to_contain_text('2 筆可帶入、3 筆要人工核對')
    expect(box).to_contain_text('同日已有出勤')
    expect(box).to_contain_text('匯入檔沒有可核對的這一天')
    expect(box).to_contain_text('計時或部分時段')
    assert page.evaluate("!leaveDeskRaw('a','2026-12').days.some(x=>x.leaveDesk)")
    page.evaluate('window.failSettlement=true')
    box.get_by_role('button',name='帶入 2 筆已核對假單').click()
    expect(box).to_contain_text('1 筆可帶入、3 筆要人工核對')
    expect(box).to_contain_text('薪資考勤已登記，但假單未能標為已帶入')
    assert page.evaluate("leaveDeskRaw('a','2026-12').days.filter(x=>x.leaveDesk).length===2")
    box.get_by_role('button',name='帶入 1 筆已核對假單').click()
    expect(box).to_contain_text('0 筆可帶入、3 筆要人工核對')
    assert page.evaluate("leaveDeskRaw('a','2026-12').days.filter(x=>x.leaveDesk).length===2")
    assert page.evaluate("Object.values(window.testRequests).filter(x=>x.status==='applied').length===2")
    box.get_by_role('button',name='核對本月薪資').click()
    expect(box).to_contain_text('已核准待入考勤 3')
    assert page.evaluate("leaveCloseBlock('2026-12').length>0")
    assert page.evaluate("clearMonth()===false")
    assert page.evaluate("leaveDeskRaw('a','2026-12').days.filter(x=>x.leavePortalId).length===2")
    # Synthetic damaged backup: cloud still says applied, but the row is gone locally.
    page.evaluate("leaveDeskRaw('a','2026-12').days=leaveDeskRaw('a','2026-12').days.filter(d=>d.leavePortalId!=='a'.repeat(20));")
    assert '有變動' in page.evaluate("leaveCloseBlock('2026-12')")
    box.get_by_role('button',name='重新核對考勤').click()
    expect(box).to_contain_text('這份帳冊沒有一致的請假紀錄')
    box.get_by_role('button',name='核對本月薪資').click()
    expect(box).to_contain_text('紀錄缺漏或不符')
    assert page.evaluate("!payrollReadyForOutput(false)")
    ctx.close()
    print(f'PASS {width}px: approve only → import → 2 enterable/3 exceptions → remote failure and idempotent retry → monthly gate retained.')

if __name__=='__main__':
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        for width in (1280,390):
            check(b,width)
