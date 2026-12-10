"""Mobile annual-leave table, staff search and collapsed details, footer build text, archive-ready months. Synthetic data only."""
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
          const person=(id,name,role)=>({id,name,role,payType:'monthly',base:36000,hire:'2024-01-01',leaveSystem:'cal',sched});
          state.employees=[person('a','合成甲','安親'),person('b','合成乙','行政'),{...person('c','合成丙','安親'),hire:''}];
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        mobile=width<=640
        # 特休總覽
        page.locator('#stepNav [data-v=leave]').click()
        heads=lambda: page.evaluate("[...document.querySelectorAll('#leaveTable th')].filter(t=>t.offsetParent).map(t=>t.innerText.replace(/\\s/g,''))")
        toggle=page.locator('#leaveColsToggle')
        if mobile:
            assert heads()==['員工','本期特休','已休','剩餘(日)','年底結算預估'],heads()
            assert page.evaluate("(()=>{const w=document.querySelector('#leaveTable').closest('.tbl-wrap');return w.scrollWidth<=w.clientWidth})()")
            expect(page.locator('#leaveBody')).to_contain_text('未填到職日')
            expect(page.locator('#leaveBody .leave-msg')).to_be_visible()
            toggle.click()
            expect(toggle).to_have_attribute('aria-pressed','true')
            assert len(heads())==10
        else:
            expect(toggle).to_be_hidden()
            assert len(heads())==10
        assert page.evaluate("document.querySelector('#leaveBody td').getBoundingClientRect().height")<70 or mobile
        # 員工設定
        page.locator('#stepNav [data-v=emp]').click()
        cards=page.locator('#empList .emp')
        expect(cards).to_have_count(3)
        first=cards.first
        if mobile:
            expect(first.locator('dl')).to_be_hidden()
            expect(first.locator('summary')).to_contain_text('月薪 36,000')
            first.locator('summary').click()
            expect(first.locator('dl')).to_be_visible()
        else:
            expect(first.locator('dl')).to_be_visible()
            expect(first.locator('summary')).to_be_hidden()
        page.fill('#empSearch','行政')
        expect(cards).to_have_count(1)
        expect(page.locator('#empSearchCount')).to_have_text('符合 1／3 人')
        page.fill('#empSearch','不存在')
        expect(page.locator('#empList')).to_contain_text('找不到符合「不存在」的員工')
        page.fill('#empSearch','')
        expect(cards).to_have_count(3)
        # 頁尾與封存月份判斷
        assert page.evaluate("appBuildText('',Date.now())")==''
        assert page.evaluate("appBuildText(new Date().toString(),Date.now())")=='',"沒有伺服器時間時不顯示猜測的時間"
        assert page.evaluate("appBuildText('2026-12-10T03:17:40Z',Date.parse('2026-12-10T12:00:00Z'))")=='系統更新時間：2026-12-10 11:17（台灣時間）。'
        assert page.evaluate("archiveReadyMonths(state)")==[]
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errs,errs
        print(f'PASS {width}px: annual-leave columns, staff search/details, footer build text, archive-ready months')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for width in (1280,390):check(browser,f'http://127.0.0.1:{server.server_port}/',width)
        finally: browser.close();server.shutdown()
