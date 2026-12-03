"""Synthetic offline browser check. Run: python3 tests/absence-approval-browser.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=ROOT)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
        page = browser.new_page()
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        page.goto(url)
        page.evaluate('async () => { await storageReady; }')
        def accept_setup(dialog):
            dialog.accept()
        page.on('dialog', accept_setup)
        page.get_by_role('button', name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()
        page.remove_listener('dialog', accept_setup)
        page.evaluate("""() => {
          const e={id:'SYN',name:'合成員工',payType:'monthly',base:36000,hire:'2024-01-01',sched:defaultSched()};
          for(const d of ['d2','d3'])e.sched[d]={type:'work',start:'09:00',end:'17:00'};
          state.employees=[e];
          $('pYear').value='2026';$('pMonth').value='11';
          const r=mrec(e.id);
          r.lateEvents=[{date:'2026-11-03',late:1,early:0},{date:'2026-11-04',late:120,early:0},{date:'2026-11-05',late:121,early:0}];
        }""")
        page.locator('#stepNav [data-v=att]').click()
        expect(page.locator('#absBtn')).to_contain_text('1 筆待處理')
        expect(page.locator('#absAnnualBtn')).to_contain_text('2 筆待處理')
        page.locator('#absBtn').click()
        expect(page.locator('#absTitle')).to_have_text('缺勤人工審批')
        expect(page.locator('#absBody tr')).to_have_count(1)
        expect(page.locator('#absBody tr')).to_contain_text('共 121 分')
        page.locator('#absModal').get_by_role('button', name='完成').click()
        page.locator('#absAnnualBtn').click()
        expect(page.locator('#absTitle')).to_have_text('120 分鐘內出勤處理')
        expect(page.locator('#absHelp')).to_contain_text('不用逐筆確認或另送假單')
        expect(page.locator('#absBody tr')).to_have_count(2)
        expect(page.locator('#absBody select')).to_have_count(0)
        first=page.locator('#absBody tr').filter(has_text='共 1 分）')
        quick=page.locator('#absBody tr').filter(has_text='共 120 分')
        def confirm_annual(dialog):
            assert '本人已同意' in dialog.message
            assert '不需另送假單' in dialog.message
            dialog.accept()
        page.once('dialog', confirm_annual)
        first.get_by_role('button', name='核定特休', exact=True).click()
        expect(first.locator('td').last).to_have_text('1 分鐘')
        first.get_by_role('button',name='撤回').click()
        page.once('dialog', lambda d: d.dismiss())
        quick.get_by_role('button', name='核定特休', exact=True).click()
        expect(quick.get_by_role('button', name='核定特休', exact=True)).to_be_visible()
        def confirm_batch(dialog):
            assert '最多 2 筆' in dialog.message
            dialog.accept()
        page.once('dialog', confirm_batch)
        page.locator('#absBatchAnnual').click()
        expect(first.locator('td').last).to_have_text('1 分鐘')
        expect(quick.locator('td').last).to_have_text('120 分鐘')
        expect(quick).to_contain_text('已核定特休')
        assert page.evaluate("() => compute(emp('SYN'),'2026-11').settlementBlocked")
        page.locator('#absModal').get_by_role('button', name='完成').click()
        page.locator('#absBtn').click()
        manual=page.locator('#absBody tr').filter(has_text='共 121 分')
        expect(manual).to_contain_text('待人工審批')
        page.once('dialog', lambda d: d.accept())
        manual.locator('select').select_option('personal')
        expect(manual).to_contain_text('已人工審批')
        expect(manual.locator('td').last).to_have_text('121 分鐘')
        assert not page.evaluate("() => compute(emp('SYN'),'2026-11').settlementBlocked")
        browser.close()
    server.shutdown()
print('PASS Chromium: 1–120 direct special-leave approval is separated from 121-minute manual review; manual review blocks payroll until approval.')
