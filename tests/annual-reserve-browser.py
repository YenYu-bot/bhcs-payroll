"""Exercise real local reserve settings, approval controls and employee-scheduled leave."""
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
          for(let k=1;k<=5;k++)sched['d'+k]={type:'work',start:'09:00',end:'17:00'};
          state.employees=[{id:'syn',name:'測試甲',payType:'monthly',base:36000,hire:'2025-01-01',leaveSystem:'anniv',lateGrace:0,lateePolicy:'annualOffset',lateFallback:'deduct',sched}];
          mrec('syn','2026-11').lateEvents=[{date:'2026-11-04',late:30,early:0}];
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        nav=page.locator('#stepNav')
        nav.locator('[data-v=emp]').click()
        settings=page.get_by_role('button',name='自排特休保留（鎖血）')
        settings.click()
        page.locator('#reserveRows').fill('找不到,10')
        page.locator('#annualReserveDialog').get_by_role('button',name='核對並儲存').click()
        expect(page.locator('#reserveSummary')).to_contain_text('未儲存')
        assert not page.evaluate("emp('syn').annualReserve")
        page.locator('#reserveRows').fill('測試甲,7')
        page.locator('#annualReserveDialog').get_by_role('button',name='核對並儲存').click()
        expect(page.locator('#annualReserveDialog')).to_be_hidden()
        page.reload();page.evaluate('async()=>{await storageReady}')
        # 重新載入後計薪月份會回到今天所在月份；固定回測試月份，結果才不隨執行日期改變。
        page.evaluate("()=>{$('pYear').value='2026';$('pMonth').value='11';renderActive();}")
        assert page.evaluate("annualReserveDays(emp('syn'),'2026-11')")==7
        nav.locator('[data-v=att]').click()
        page.locator('#absAnnualBtn').click()
        row=page.locator('#absBody tr').filter(has_text='測試甲')
        expect(row).to_contain_text('保留 7 天')
        expect(row.get_by_role('button',name='核定特休',exact=True)).to_have_count(0)
        row.get_by_role('button',name='主管核定不扣薪').click()
        expect(row).to_contain_text('不扣薪、不抵特休（非請假）')
        page.wait_for_function('!persistence.pending && !persistence.error')
        page.reload();page.evaluate('async()=>{await storageReady}')
        # 重新載入後計薪月份會回到今天所在月份；固定回測試月份，結果才不隨執行日期改變。
        page.evaluate("()=>{$('pYear').value='2026';$('pMonth').value='11';renderActive();}")
        assert page.evaluate("compute(emp('syn'),'2026-11').late.waivedMin")==30
        assert page.evaluate("compute(emp('syn'),'2026-11').late.deduct")==0
        assert page.evaluate("compute(emp('syn'),'2026-11').leave.annualH")==0
        assert page.evaluate("lateSlipNotes(compute(emp('syn'),'2026-11')).join(' ').includes('2026-11-04 遲到 30 分鐘')")
        nav.locator('[data-v=att]').click()
        page.locator('#absAnnualBtn').click()
        row.get_by_role('button',name='撤回',exact=True).click()
        row.get_by_role('button',name='維持遲到早退').click()
        page.locator('#absModal').get_by_role('button',name='完成').click()
        assert page.evaluate("compute(emp('syn'),'2026-11').annualLeft")==7
        assert page.evaluate("compute(emp('syn'),'2026-11').late.offsetDays")==0
        nav.locator('[data-v=leaveDesk]').click()
        page.locator('#ldEmployee').select_option('syn')
        page.locator('#ldDate').fill('2026-11-05')
        page.locator('#ldType').select_option('annual')
        page.locator('#ldFull').check()
        page.locator('#ldSave').click()
        expect(page.locator('#ldList')).to_contain_text('2026-11-05')
        assert page.evaluate("compute(emp('syn'),'2026-11').annualLeft")==6
        print(f'PASS {width}px: atomic name setup, reload, reserve blocks quick entry and old offset, formal leave remains available')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [1280,390]: check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally: browser.close();server.shutdown()
