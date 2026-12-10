"""Register whole-day leave through the manager UI and verify the actual slip."""
import os
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width):
    page=browser.new_page(viewport={'width':width,'height':850})
    try:
        page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        page.goto(url)
        page.evaluate('async()=>{await storageReady}')
        page.on('dialog',lambda d:d.accept())
        page.get_by_role('button',name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()
        page.evaluate("""() => {
          const sched=defaultSched();
          for(let k=1;k<=5;k++)sched['d'+k]={type:'work',start:'09:00',end:'16:00'};
          state.employees=[{id:'syn',name:'合成教師',payType:'monthly',base:35000,perfect:0,voidPersonal:false,sickPolicy:'none',brkMin:30,brkAfter:4,hire:'2025-01-01',sched}];
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        page.locator('#stepNav [data-v=leaveDesk]').click()
        page.locator('#ldEmployee').select_option('syn')
        for date,kind in [('2026-11-02','personal'),('2026-11-03','menstrual')]:
            page.locator('#ldDate').fill(date)
            page.locator('#ldType').select_option(kind)
            page.locator('#ldFull').check()
            page.locator('#ldSave').click()
            expect(page.locator('#ldList')).to_contain_text(date)
        page.locator('#ldDate').fill('2026-11-27')
        page.locator('#ldType').select_option('sick')
        page.locator('#ldPartial').check()
        page.locator('#ldHours').fill('213')
        page.locator('#ldSave').click()
        expect(page.locator('#ldList')).to_contain_text('2026-11-27')
        page.locator('#stepNav [data-v=slip]').click()
        slip=page.locator('#slips .slip:visible')
        expect(slip.locator('input[data-lb="事假扣薪"]')).to_have_value('1,166')
        expect(slip.locator('input[data-lb="生理假扣薪"]')).to_have_value('583')
        expect(slip.locator('input[data-lb="病假扣薪"]')).to_have_value('318')
        expect(slip.locator('.slip-att')).to_contain_text('1 天（6 小時 30 分鐘）')
        expect(slip.locator('.slip-att')).to_contain_text('另生理假 1 天（6 小時 30 分鐘）')
        page.reload();page.evaluate('async()=>{await storageReady}')
        # 重新載入後計薪月份會回到今天所在月份；固定回測試月份，結果才不隨執行日期改變。
        page.evaluate("()=>{$('pYear').value='2026';$('pMonth').value='11';renderActive();}")
        page.locator('#stepNav [data-v=slip]').click()
        expect(slip.locator('input[data-lb="生理假扣薪"]')).to_have_value('583')
        print(f'PASS {width}px from manager leave registration to real slip: full-shift personal 1166, menstrual 583, partial sick 318, actual 390 minutes, persistence')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [1280,390]: check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally: browser.close();server.shutdown()
