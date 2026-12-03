"""Exercise export → cloud upload → list/download without production network."""
import os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[2]
sdk="""
const files=new Map();
const missing=()=>Object.assign(Error('missing'),{code:'storage/object-not-found'});
export const getStorage=()=>({});
export const ref=(_,path)=>({path,name:path.split('/').at(-1)});
export async function getMetadata(r){if(!files.has(r.path))throw missing();return {timeCreated:'2026-12-03T10:00:00Z'};}
export async function uploadBytes(r,b){if(!window.testConnected)throw Object.assign(Error('offline'),{code:'storage/retry-limit-exceeded'});files.set(r.path,b.slice(0));}
export async function getBytes(r){if(!files.has(r.path))throw missing();return files.get(r.path);}
export async function list(r){return {items:[...files.keys()].filter(x=>x.startsWith(r.path+'/')).map(x=>ref(null,x))};}
"""
PW='Synthetic cloud archive only'
with TemporaryDirectory() as td, ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root)) as server,sync_playwright() as p:
    Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
    c=b.new_context(accept_downloads=True,viewport={'width':390,'height':850})
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    page=c.new_page()
    page.on("dialog", lambda d:d.accept())
    page.add_init_script(f'window.FB_BASE={url+"sdk/"!r}')
    page.route('**/payroll-archive/config.mjs',lambda r:r.fulfill(content_type='text/javascript',body="export const enabled=true,bucket='demo-archive';"))
    page.route('**/sdk/firebase-storage.js',lambda r:r.fulfill(content_type='text/javascript',body=sdk))
    page.goto(url);page.evaluate('async()=>{await storageReady}')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    page.evaluate("""async()=>{
      state.employees=[{id:'a',name:'合成甲',payType:'monthly',base:36000,hire:'2020-01-01',sched:defaultSched()}];
      const r=mrec('a','2026-11');r.confirmed=true;r.confirmedAt='2026-12-01T12:00:00.000Z';
      r.days=[{date:'2026-11-02',in:'09:17',out:'17:00',hours:7.75,status:'work'}];
      r.snapshot={gross:36000,totalDed:100,net:35900,payrollIdentity:{name:'合成甲'},earnings:[['底薪',36000]],deducts:[['個人代扣',100]]};
      await save();
    }""")
    nav=page.locator('#stepNav')
    nav.locator('[data-v=emp]').click();page.locator('#secBtn').click()
    page.locator('#secNew').fill(PW);page.locator('#secNew2').fill(PW);page.locator('#secSet').click()
    expect(page.locator('#secStatus')).to_contain_text('已啟用')
    page.locator('#secModal').get_by_role('button',name='關閉',exact=True).click()
    nav.locator('[data-v=history]').click()
    page.locator('#monthArchiveMonth').select_option('2026-11')
    with page.expect_download() as d:page.locator('#monthArchiveExport').click()
    fp=Path(td)/'synthetic.json';d.value.save_as(fp)
    page.evaluate("""()=>{
      cloud.uncertain=false;cloud.conflict=false;
      cloud.user={uid:'syn-owner',email:'synthetic@example.test'};
      cloud.auth={currentUser:{uid:'syn-owner',emailVerified:true}};
      localDirty=()=>false;
      cloudConnect=async()=>{setStatus('雲端：已同步');return window.testSync!==false;};
      window.testConnected=false;
    }""")
    page.evaluate("async()=>{await commitValues({[CLOUD_WRITE]:null});}")
    page.locator('#pYear').fill('2026')
    page.locator('#pMonth').select_option('11')
    page.evaluate('openCloud()')
    st=page.locator('#cloudMonthArchiveStatus')
    def click():page.locator('#cloudSyncNow').click()
    page.evaluate('window.testSync=false')
    click();expect(st).to_contain_text('帳冊尚未完成同步')
    page.evaluate('window.testSync=true')
    click();expect(st).to_contain_text('未確認封存成功')
    expect(page.locator('#cloudInfo')).to_contain_text('已同步')
    page.evaluate('window.testConnected=true')
    before=page.evaluate('JSON.stringify(state)')
    click();expect(st).to_contain_text('已核對雲端檔案')
    click();expect(st).to_contain_text('沒有重複上傳')
    page.locator('#cloudSyncNow').evaluate("()=>{cloud.uncertain=true;renderCloud();}")
    expect(page.locator('#cloudSyncNow')).to_have_text('只核對雲端版本')
    click();expect(st).to_contain_text('沒有上傳')
    page.evaluate('cloud.uncertain=false;renderCloud();closeCloud();')
    page.locator('#monthArchiveCloud summary').click()
    page.locator('#monthCloudMonth').fill('2026-11')
    page.locator('#monthCloudList').click()
    expect(page.locator('#monthCloudFiles li')).to_have_count(1)
    with page.expect_download() as d:page.locator('#monthCloudFiles button').click()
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
    b.close()
    print('PASS single action: independent outcomes, recovery guard, draft withheld, dedup, corrected version, encrypted download')
