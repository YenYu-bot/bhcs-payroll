"""Synthetic month: edit monthly entries and confirm without leaving the slip view."""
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
          state.employees=[{id:'syn',name:'合成教師',payType:'monthly',base:36000,hire:'2025-01-01',sched}];
          $('pYear').value='2026';$('pMonth').value='11';renderActive();
        }""")
        page.get_by_role('button',name='薪資核算與薪資單').click()
        expect(page.locator('#stepNav [data-v=adj]')).to_have_count(0)
        expect(page.locator('#v-slip')).to_be_visible()
        bonus=page.get_by_role('spinbutton',name='合成教師 的其他獎金')
        deduct=page.get_by_role('spinbutton',name='合成教師 的其他代扣')
        net=page.locator('#slips .slip .net')
        expect(bonus).to_be_hidden()
        expect(net).to_have_text('36,000')
        direct=page.get_by_role('button',name='新增獎金／扣除')
        modal=page.locator('#detModal')
        join=modal.get_by_role('button',name='加入',exact=True)
        direct.click()
        expect(modal.get_by_label('項目名稱')).to_be_focused()
        expect(modal).to_contain_text('合成教師')
        modal.get_by_label('項目名稱').fill('測試命名獎金')
        modal.get_by_label('金額（元）').fill('500')
        join.click()
        modal.get_by_label('項目名稱').fill('測試命名扣除')
        modal.get_by_label('類別').select_option('ded')
        modal.get_by_label('金額（元）').fill('-200')
        join.click()
        assert page.evaluate("peekRec('syn','2026-11').items.length")==1
        modal.get_by_label('金額（元）').fill('200')
        join.click()
        modal.get_by_role('button',name='完成').click()
        expect(direct).to_be_focused()
        expect(bonus).to_be_hidden()
        expect(net).to_have_text('36,300')
        page.locator('#payrollAdjustments summary').click()
        bonus.fill('1250')
        expect(net).to_have_text('37,550')
        expect(bonus).to_be_focused()
        deduct.fill('150')
        expect(net).to_have_text('37,400')
        items=page.locator('#adjBody [data-adj-items]')
        items.click()
        page.locator('#d_name').fill('合成加項')
        page.locator('#d_a').fill('100')
        page.get_by_role('button',name='加入',exact=True).click()
        page.locator('#detModal').get_by_role('button',name='完成').click()
        expect(net).to_have_text('37,500')
        expect(items).to_be_focused()
        confirm=page.locator('#slips').get_by_role('button',name='確認',exact=True)
        confirm.click()
        assert not page.evaluate("peekRec('syn','2026-11').confirmed")
        page.evaluate("runLeaveCloseCheck('2026-11',async()=>({pending:0,needsProof:0,approved:0,unknown:0}))")
        confirm.click()
        expect(page.locator('#slips')).to_contain_text('已確認核算')
        expect(direct).to_have_count(0)
        expect(page.locator('#slips')).to_contain_text('獎金及扣除已鎖定')
        expect(bonus).to_be_disabled()
        expect(deduct).to_be_disabled()
        page.evaluate("setAdj('syn','otherBonus',9999)")
        expect(net).to_have_text('37,500')
        page.wait_for_function('!persistence.pending && !persistence.error')
        assert page.evaluate('payrollReadyForOutput(false)')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.reload()
        page.evaluate('async()=>{await storageReady}')
        # 重新載入後計薪月份會回到今天所在月份；固定回測試月份，結果才不隨執行日期改變。
        page.evaluate("()=>{$('pYear').value='2026';$('pMonth').value='11';renderActive();}")
        page.locator('#stepNav [data-v=slip]').click()
        expect(net).to_have_text('37,500')
        print(f'PASS {width}px: direct and bulk entry; bonus, deduction and invalid negative amount; updates draft; formal leave gate, lock and reload preserved')
    finally: page.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [1280,390]: check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally: browser.close();server.shutdown()
