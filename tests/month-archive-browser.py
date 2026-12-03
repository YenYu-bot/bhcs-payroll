"""Encrypt a frozen synthetic payroll month, inspect it in an independent browser, and never restore over the live ledger."""
import json
import os
from tempfile import TemporaryDirectory
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright,expect

PW='Only for independent synthetic archive'
def open_clean(browser,url,width):
    c=browser.new_context(accept_downloads=True,viewport={'width':width,'height':850})
    p=c.new_page()
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.on('dialog',lambda d:d.accept())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    expect(p.locator('#storageSetup')).to_be_hidden()
    return c,p

def check(browser,url,out,width):
    c,p=open_clean(browser,url,width)
    p.evaluate("""async()=> {
      state.employees=[{id:'a',name:'合成甲',payType:'monthly',base:36000,hire:'2020-01-01',sched:defaultSched()}];
      $('pYear').value='2020';$('pMonth').value='1';
      const r=mrec('a','2020-01');
      r.days=[{date:'2020-01-02',in:'09:17',out:'17:00',hours:7.75,status:'work'}];
      r.lateEvents=[{date:'2020-01-02',late:17,early:0}];
      r.absChoice={'2020-01-02':{type:'annual',min:17}};
      r.reviews={test:{d:'ok'}};
      r.confirmed=true;r.confirmedAt='2020-02-01T12:00:00.000Z';
      r.snapshot={gross:36000,totalDed:100,net:35900,payrollIdentity:{name:'封存合成甲'},earnings:[['底薪',36000]],deducts:[['個人代扣',100]]};
      await save();
    }""")
    nav=p.locator('#stepNav')
    nav.locator('[data-v=history]').click()
    p.locator('#monthArchiveMonth').select_option('2020-01')
    p.locator('#monthArchiveExport').click()
    expect(p.locator('#monthArchiveStatus')).to_contain_text('先啟用密碼保護')
    nav.locator('[data-v=emp]').click()
    p.locator('#secBtn').click()
    p.locator('#secNew').fill(PW);p.locator('#secNew2').fill(PW);p.locator('#secSet').click()
    expect(p.locator('#secStatus')).to_contain_text('已啟用')
    p.locator('#secModal').get_by_role('button',name='關閉',exact=True).click()
    nav.locator('[data-v=history]').click()
    before=p.evaluate('JSON.stringify(state)')
    with p.expect_download() as d:
        p.locator('#monthArchiveExport').click()
    d.value.save_as(out)
    packet=json.loads(out.read_text())
    assert set(packet)=={'format','version','salt','iv','ct'} and '封存合成甲' not in out.read_text()
    assert p.evaluate('JSON.stringify(state)')==before
    c.close()
    c,q=open_clean(browser,url,width)
    q.locator('#stepNav [data-v=history]').click()
    before=q.evaluate('JSON.stringify(state)')
    def inspect(password):
        q.locator('#monthArchiveFile').set_input_files(out)
        expect(q.locator('#askModal')).to_be_visible()
        q.locator('#askPass').fill(password);q.locator('#askOk').click()
    inspect('wrong password')
    expect(q.locator('#monthArchiveStatus')).to_contain_text('密碼錯誤')
    assert q.locator('#monthArchivePreview').inner_text()==''
    inspect(PW)
    expect(q.locator('#monthArchiveStatus')).to_contain_text('已解密並驗證封存')
    expect(q.locator('#monthArchivePreview')).to_contain_text('封存月份 2020-01')
    expect(q.locator('#monthArchivePreview')).to_contain_text('35,900')
    q.locator('#monthArchivePreview summary').click()
    expect(q.locator('#monthArchivePreview')).to_contain_text('09:17')
    expect(q.locator('#monthArchivePreview')).to_contain_text('核對項目')
    assert q.evaluate('JSON.stringify(state)')==before
    q.get_by_role('button',name='清除預覽').click()
    expect(q.locator('#monthArchivePreview')).to_be_empty()
    c.close()
    print(f'PASS Chromium {width}px: encrypted archive download, plaintext export refused, independent read-only verification, wrong password rejected, no state changes')

if __name__=='__main__':
    with TemporaryDirectory() as td, ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for width in [390,1280]:
                check(b,f'http://127.0.0.1:{server.server_port}/',Path(td)/f'archive-{width}.json',width)
        finally: b.close();server.shutdown()
