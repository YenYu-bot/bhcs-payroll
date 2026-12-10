"""Rarely used leave columns stay collapsed until someone has data; cloud size estimate is shown from synthetic data."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

def check(browser, url, width):
    page=browser.new_page(viewport={'width':width,'height':900})
    try:
        errs=[]
        page.on('pageerror',lambda e:errs.append(str(e)))
        page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
        page.goto(url)
        page.evaluate('async()=>{await storageReady}')
        page.on('dialog',lambda d:d.accept())
        page.get_by_role('button',name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()
        page.evaluate("""() => {
          const sched=defaultSched();
          for(let k=1;k<=5;k++)sched['d'+k]={type:'work',start:'09:00',end:'17:00'};
          state.employees=[{id:'syn',name:'合成教師',payType:'monthly',base:36000,hire:'2025-01-01',sched}];
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        page.locator('#stepNav [data-v=att]').click()
        toggle=page.locator('#attRareToggle')
        shown=lambda: page.evaluate("[...document.querySelectorAll('#attTable th')].filter(t=>!t.hidden).length")
        cells=lambda: page.evaluate("document.querySelector('#attBody tr').children.length")
        expect(toggle).to_contain_text('4 欄')
        assert shown()==10 and cells()==10
        # 有人登記的少用假別必須自動顯示，不能被收合藏住
        page.evaluate("()=>{setAtt('syn','family',4);renderAtt();}")
        expect(toggle).to_contain_text('3 欄')
        assert shown()==11 and cells()==11
        expect(page.locator('#attTable th[data-att-col=family]')).to_be_visible()
        expect(page.get_by_role('spinbutton',name='家庭照顧假手動補登時數')).to_have_value('4')
        toggle.click()
        expect(toggle).to_have_attribute('aria-pressed','true')
        assert shown()==14 and cells()==14
        toggle.click()
        assert shown()==11 and cells()==11
        # 容量提示：壓縮後的估計值，由大到小；目前月份沒有資料時仍顯示最大月份
        loads=page.evaluate("""async() => {
          let noise='';for(let i=0;i<7;i++)noise+=Array.from(crypto.getRandomValues(new Uint8Array(60000)),b=>b.toString(36)).join('');
          return cloudMonthLoads({months:{'2026-01':{a:{x:noise}},'2026-02':{a:{x:'一'.repeat(3000)}}}});
        }""")
        assert [x['ym'] for x in loads]==['2026-01','2026-02']
        assert loads[0]['bytes']>300000 and loads[1]['bytes']<1000,loads
        assert page.evaluate('CLOUD_PART_LIMIT')==900000
        text=page.evaluate("""async() => {
          let noise='';for(let i=0;i<15;i++)noise+=Array.from(crypto.getRandomValues(new Uint8Array(60000)),b=>b.toString(36)).join('');
          state.months['2026-10']={syn:{x:noise}};
          $('pYear').value='2026';$('pMonth').value='12';
          cloud.user={email:'synthetic@example.test'};cloud.lastSync='2026-12-10T05:17:00.000Z';
          renderCloud();await renderCloudLoad();
          const t=$('cloudInfo').innerText+'\\n'+$('cloudLoad').innerText;cloud.user=null;delete state.months['2026-10'];
          $('pYear').value='2026';$('pMonth').value='11';return t;
        }""")
        assert '2026-12 尚無資料；最大月份 2026-10 約' in text,text
        assert '2026-10 已接近單月同步上限' in text,text
        assert '最後同步：2026-12-10 13:17' in text,text
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errs,errs
        print(f'PASS {width}px: rare leave columns collapse, auto-show with data, toggle; cloud month size estimate')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for width in (1280,390):check(browser,f'http://127.0.0.1:{server.server_port}/',width)
        finally: browser.close();server.shutdown()
