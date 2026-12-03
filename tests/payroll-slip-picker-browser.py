"""Twelve synthetic staff: fast access to a single slip, without changing the month scope."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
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
          state.employees=Array.from({length:12},(_,i)=>({id:'syn'+(i+1),name:'測試老師'+String(i+1).padStart(2,'0'),payType:'monthly',base:36000,hire:'2025-01-01',sched}));
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        picker=page.get_by_label('選擇員工')
        visible=page.locator('#slips .slip:visible')
        nav=page.locator('#stepNav')
        nav.locator('[data-v=slip]').click()
        expect(visible).to_have_count(1)
        expect(picker.locator('option')).to_have_count(12)
        expect(page.locator('#slipPickerStatus')).to_have_text('第 1／12 位｜未確認')
        expect(page.locator('#slipPrev')).to_be_disabled()
        picker.select_option('syn12')
        expect(visible).to_contain_text('測試老師12')
        expect(page.locator('#slipNext')).to_be_disabled()
        page.locator('#slipPrev').click()
        expect(visible).to_contain_text('測試老師11')
        page.locator('#slipNext').click()
        expect(visible).to_contain_text('測試老師12')
        page.evaluate("runLeaveCloseCheck('2026-11',async()=>({pending:0,needsProof:0,approved:0,unknown:0}))")
        visible.get_by_role('button',name='確認',exact=True).click()
        expect(page.locator('#slipPickerStatus')).to_have_text('第 12／12 位｜已確認')
        page.locator('#slipPending').click()
        expect(picker).to_have_value('syn1')
        expect(visible).to_contain_text('測試老師01')
        assert not page.evaluate('payrollReadyForOutput(false)')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        nav.locator('[data-v=workbench]').click()
        target=page.locator('#wbList article').filter(has_text='測試老師12').get_by_role('button',name='薪資單',exact=True)
        target.click()
        expect(picker).to_have_value('syn12')
        expect(picker).to_be_focused()
        expect(visible).to_contain_text('測試老師12')
        expect(visible).to_have_count(1)
        page.locator('#pMonth').select_option('10')
        expect(picker).to_have_value('syn1')
        page.locator('#pMonth').select_option('11')
        expect(picker).to_have_value('syn12')
        for mid in range(2,13): assert not page.locator('[data-slip-person=syn'+str(mid)+']').is_visible() or mid==12
        print(f'PASS {width}px: 12 staff; chooses 12th without scrolling; next/previous/pending; returns from workbench; month selection preserved; partial month output blocked')
    finally: page.close()

if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root)) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [1280,390]:check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally: browser.close();server.shutdown()
