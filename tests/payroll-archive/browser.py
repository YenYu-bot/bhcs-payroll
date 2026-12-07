"""Exercise export → cloud upload → list/download without production network."""
import os, re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[2]
sdk="""
const label='synthetic-browser-storage-only';
const files=new Map(JSON.parse(localStorage.getItem(label)||'[]').map(([path,cipher])=>[path,Uint8Array.from(atob(cipher),c=>c.charCodeAt(0))]));
const persist=()=>localStorage.setItem(label,JSON.stringify([...files].map(([path,bytes])=>[path,btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''))])));
const fail=code=>Object.assign(Error(code),{code});
window.syntheticArchiveFiles=files;
window.syntheticArchivePersist=persist;
const missing=()=>Object.assign(Error('missing'),{code:'storage/object-not-found'});
export const getStorage=()=>({});
export const ref=(_,path)=>({path,name:path.split('/').at(-1)});
export async function getMetadata(r){if(!files.has(r.path))throw missing();return {timeCreated:'2026-12-03T10:00:00Z'};}
export async function uploadBytes(r,b){if(!window.testConnected)throw Object.assign(Error('offline'),{code:'storage/retry-limit-exceeded'});files.set(r.path,new Uint8Array(b).slice(0));persist();}
export async function getBytes(r){if(!files.has(r.path))throw missing();const fault=window.syntheticArchiveFaults?.[r.name];if(fault==='read')throw missing();if(fault==='offline')throw fail('storage/retry-limit-exceeded');if(fault==='checksum')return Uint8Array.of(0,1,2);return files.get(r.path).slice();}
export async function list(r){if(window.syntheticListOffline)throw fail('storage/retry-limit-exceeded');return {items:[...files.keys()].filter(x=>x.startsWith(r.path+'/')).map(x=>ref(null,x))};}
"""
PW='Synthetic cloud archive only'
def synthetic_page(browser, url, width):
    context=browser.new_context(accept_downloads=True, viewport={'width':width,'height':850})
    context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    page=context.new_page()
    page.on("dialog",lambda d:d.accept())
    page.route('**/payroll-archive/config.mjs',lambda r:r.fulfill(content_type='text/javascript',body="export const enabled=true,bucket='demo-archive';"))
    page.route('https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js',lambda r:r.fulfill(content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'},body=sdk))
    return context,page

def synthetic_cloud(page, uid='syn-owner'):
    page.evaluate("""uid=>{
      cloud.uncertain=false;cloud.conflict=false;
      cloud.user={uid,email:'synthetic@example.test'};
      cloud.auth={currentUser:{uid,emailVerified:true}};
      localDirty=()=>false;
      cloudConnect=async()=>{setStatus('雲端：已同步');return window.testSync!==false;};
      window.testConnected=true;
    }""",uid)
    page.evaluate("async()=>{await commitValues({[CLOUD_WRITE]:null});}")

def synthetic_month(page, month, amount=35900):
    page.evaluate("""async([month,amount])=>{
      state.employees=[{id:'a',name:'合成甲',payType:'monthly',base:36000,hire:'2020-01-01',sched:defaultSched()}];
      const r=mrec('a',month);r.confirmed=true;r.confirmedAt='2026-12-01T12:00:00.000Z';
      r.days=[{date:month+'-02',in:'09:17',out:'17:00',hours:7.75,status:'work'}];
      r.snapshot={gross:36000,totalDed:36000-amount,net:amount,payrollIdentity:{name:'合成甲'},earnings:[['底薪',36000]],deducts:[['個人代扣',36000-amount]]};
      await save();
    }""",[month,amount])

def configure_password(page):
    nav=page.locator('#stepNav')
    nav.locator('[data-v=emp]').click();page.locator('#secBtn').click()
    page.locator('#secNew').fill(PW);page.locator('#secNew2').fill(PW);page.locator('#secSet').click()
    expect(page.locator('#secStatus')).to_contain_text('已啟用')
    page.locator('#secModal').get_by_role('button',name='關閉',exact=True).click()

def capture(page, width, suffix):
    directory=os.environ.get('ARCHIVE_BROWSER_EVIDENCE')
    if directory:
        folder=Path(directory);folder.mkdir(parents=True,exist_ok=True)
        expect(page.locator('#toast')).not_to_have_class(re.compile(r'\bshow\b'))
        page.locator('#v-workbench').scroll_into_view_if_needed()
        page.evaluate('window.scrollTo(0,0)')
        page.screenshot(path=folder/f'archive-workbench-{width}-{suffix}.png')

def workbench(browser, url, width):
    context,page=synthetic_page(browser,url,width)
    page.goto(url);page.evaluate('async()=>{await storageReady}')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    synthetic_month(page,'2026-11')
    synthetic_month(page,'2026-12')
    configure_password(page)
    synthetic_cloud(page)
    nav=page.locator('#stepNav');wb=page.locator('#workbenchArchiveStatus');nxt=page.locator('#wbNext')
    hist=page.locator('#monthCloudSummary');cloud_list=page.locator('#monthCloudList')
    def go(view): nav.locator(f'[data-v={view}]').click()
    def select(month): page.locator('#pYear').fill('2026');page.locator('#pMonth').select_option(month)
    def check_leave():
        page.evaluate("""()=>{verifiedLeaveClose(curYM(),{pending:0,needsProof:0,approved:0,unknown:0},Date.now());renderWorkbench();}""")
    def list_month(month):
        go('history')
        box=page.locator('#monthArchiveCloud')
        if box.get_attribute('open') is None: box.locator('summary').click()
        page.locator('#monthCloudMonth').fill(month);cloud_list.click()

    select('11');go('workbench')
    expect(wb).to_contain_text('尚未查詢')
    list_month('2026-11');expect(hist).to_contain_text('尚未封存')
    go('workbench');check_leave()
    expect(wb).to_contain_text('尚未封存')
    expect(nxt).to_have_text('同步並封存本月')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    capture(page,width,'before')
    nxt.click()
    expect(wb).to_contain_text('已封存')
    expect(wb).to_contain_text('1 份')
    expect(nxt).to_have_text('查看正式輸出選項')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    capture(page,width,'success')

    # A distinct corrected version must not be created during whole-network failure.
    page.evaluate("""async()=>{const r=mrec('a','2026-11');r.snapshot.net=35899;r.confirmedAt='2026-12-01T12:01:00.000Z';await save();renderWorkbench();window.syntheticListOffline=true;}""")
    expect(nxt).to_have_text('同步並封存本月')
    nxt.click()
    expect(wb).to_contain_text('上次封存失敗')
    expect(wb).to_contain_text('網路')
    assert page.evaluate('window.syntheticArchiveFiles.size')==1
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    capture(page,width,'failure')
    select('12');expect(wb).to_contain_text('尚未查詢')
    expect(wb).not_to_contain_text('上次封存失敗')
    select('11');expect(wb).to_contain_text('上次封存失敗')
    page.evaluate('openCloud();closeCloud();')
    expect(wb).to_contain_text('上次封存失敗')
    page.reload();page.evaluate('async()=>{await storageReady}')
    page.locator('#lockPass').fill(PW);page.locator('#lockUnlock').click()
    expect(page.locator('#lockOverlay')).not_to_have_class(re.compile(r'\bon\b'))
    synthetic_cloud(page,'a-different-owner');select('11');go('workbench')
    expect(wb).to_contain_text('尚未查詢')
    synthetic_cloud(page);select('11');go('workbench')
    expect(wb).to_contain_text('上次封存失敗')
    # A read-back replaces the stale failure, with no archive write.
    list_month('2026-11');expect(hist).to_contain_text('已封存')
    assert page.evaluate('window.syntheticArchiveFiles.size')==1
    go('workbench');check_leave()
    expect(nxt).to_have_text('同步並封存本月')
    bad_name=page.evaluate("""()=>{
      const name=[...window.syntheticArchiveFiles.keys()][0].split('/').at(-1);
      window.syntheticArchiveFaults={[name]:'checksum'};
      return name.slice(0,8);
    }""")
    nxt.click();expect(wb).to_contain_text('2 份')
    expect(wb).to_contain_text('1 份舊檔異常')
    expect(wb).to_contain_text(bad_name)
    assert page.evaluate('window.syntheticArchiveFiles.size')==2
    list_month('2026-11')
    rows=page.locator('#monthCloudFiles li')
    expect(rows).to_have_count(2)
    expect(rows.filter(has_text=bad_name)).to_contain_text('校驗失敗')
    expect(rows.filter(has_text=bad_name).get_by_role('button',name='下載')).to_have_count(0)
    expect(rows.filter(has_text='目前密碼可開啟').get_by_role('button',name='下載')).to_have_count(1)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    # A persisted success must not be shown after a reload without a fresh query.
    page.reload();page.evaluate('async()=>{await storageReady}')
    page.locator('#lockPass').fill(PW);page.locator('#lockUnlock').click()
    expect(page.locator('#lockOverlay')).not_to_have_class(re.compile(r'\bon\b'))
    synthetic_cloud(page);select('11');go('workbench')
    expect(wb).to_contain_text('尚未查詢')
    list_month('2026-11');expect(hist).to_contain_text('2 份')
    context.close()
    print(f'PASS {width}px workbench: same sync route, month/account scope, reload recheck, independent failure, corrupt prior warning/recovery, no horizontal overflow')

with TemporaryDirectory() as td, ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root)) as server,sync_playwright() as p:
    Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
    c,page=synthetic_page(b,url,390)
    page.goto(url);page.evaluate('async()=>{await storageReady}')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    synthetic_month(page,'2026-11')
    configure_password(page)
    nav=page.locator('#stepNav')
    nav.locator('[data-v=history]').click()
    page.locator('#monthArchiveMonth').select_option('2026-11')
    with page.expect_download() as d:page.locator('#monthArchiveExport').click()
    fp=Path(td)/'synthetic.json';d.value.save_as(fp)
    synthetic_cloud(page)
    page.evaluate('window.testConnected=false')
    page.locator('#pYear').fill('2026')
    page.locator('#pMonth').select_option('11')
    page.evaluate('openCloud()')
    st=page.locator('#cloudMonthArchiveStatus')
    def click():page.locator('#cloudSyncNow').click()
    page.evaluate('window.testSync=false')
    click();expect(st).to_contain_text(re.compile('帳冊尚未完成同步|帳冊未同步'))
    page.evaluate('window.testSync=true')
    click();expect(st).to_contain_text(re.compile('未確認封存成功|網路'))
    expect(page.locator('#cloudInfo')).to_contain_text('已同步')
    page.evaluate('window.testConnected=true')
    before=page.evaluate('JSON.stringify(state)')
    click();expect(st).to_contain_text('已核對雲端檔案')
    click();expect(st).to_contain_text(re.compile('沒有重複上傳|已確認雲端有這一版'))
    page.locator('#cloudSyncNow').evaluate("()=>{cloud.uncertain=true;renderCloud();}")
    expect(page.locator('#cloudSyncNow')).to_have_text('只核對雲端版本')
    click();expect(st).to_contain_text('沒有上傳')
    page.evaluate('cloud.uncertain=false;renderCloud();closeCloud();')
    page.locator('#monthArchiveCloud summary').click()
    page.locator('#monthCloudMonth').fill('2026-11')
    page.locator('#monthCloudList').click()
    expect(page.locator('#monthCloudFiles li')).to_have_count(1)
    with page.expect_download() as d:page.locator('#monthCloudFiles').get_by_role('button',name='下載',exact=True).click()
    out=Path(td)/'download.json';d.value.save_as(out)
    page.locator('#monthArchiveFile').set_input_files(out)
    page.locator('#askPass').fill(PW);page.locator('#askOk').click()
    expect(page.locator('#monthArchivePreview')).to_contain_text('35,900')
    assert page.evaluate('JSON.stringify(state)')==before
    page.evaluate("""async()=>{
      const r=mrec('a','2026-11');r.confirmed=false;await save();
    }""")
    page.evaluate('openCloud()');click();expect(st).to_contain_text('未封存草稿')
    page.evaluate("""async()=>{
      const r=mrec('a','2026-11');r.confirmed=true;r.snapshot.net=35899;await save();
    }""")
    click();expect(st).to_contain_text('已核對雲端檔案')
    page.evaluate('closeCloud()')
    page.locator('#monthCloudList').click()
    expect(page.locator('#monthCloudFiles li')).to_have_count(2)
    assert page.evaluate('!cloudFlag()')

    # Rotate locally, then check the old encrypted objects without writing to the cloud.
    page.evaluate('cloud.user=null;cloud.auth=null')
    nav.locator('[data-v=emp]').click();page.locator('#secBtn').click()
    page.locator('#secCur').fill(PW)
    page.locator('#secNew').fill(PW+' changed');page.locator('#secNew2').fill(PW+' changed')
    page.locator('#secSet').click()
    expect(page.locator('#secMsg')).to_contain_text('舊封存仍需舊密碼')
    page.locator('#secModal').get_by_role('button',name='關閉',exact=True).click()
    synthetic_cloud(page)
    nav.locator('[data-v=history]').click()
    box=page.locator('#monthArchiveCloud')
    if box.get_attribute('open') is None:box.locator('summary').click()
    page.locator('#monthCloudMonth').fill('2026-11');page.locator('#monthCloudList').click()
    rows=page.locator('#monthCloudFiles li')
    expect(rows.filter(has_text='封存當時的密碼')).to_have_count(2)
    expect(rows.get_by_role('button',name='下載')).to_have_count(2)
    page.locator('#monthArchiveFile').set_input_files(out)
    page.locator('#askPass').fill(PW+' changed');page.locator('#askOk').click()
    expect(page.locator('#monthArchiveStatus')).to_contain_text('密碼錯誤')
    page.locator('#monthArchiveFile').set_input_files(out)
    page.locator('#askPass').fill(PW);page.locator('#askOk').click()
    expect(page.locator('#monthArchivePreview')).to_contain_text('35,900')
    assert page.evaluate('window.syntheticArchiveFiles.size')==2
    c.close()
    print('PASS single action: independent outcomes, recovery guard, draft withheld, dedup, corrected version, encrypted download, old password only after rotation')
    for width in (1280,390):workbench(b,url,width)
    b.close()
