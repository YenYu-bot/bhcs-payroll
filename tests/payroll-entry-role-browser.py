"""Validate newcomer guidance before and after unlocking, with a local empty ledger."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright

def check(browser, url, width):
    with browser.new_context(viewport={'width': width, 'height': 760}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('dialog', lambda dialog: dialog.accept())
        page.goto(url)
        page.evaluate('async()=>await storageReady')
        def guidance(container):
            notice = page.locator(container + ' .payroll-entry-help')
            expect(notice).to_be_visible()
            expect(notice).to_contain_text('主管核薪專用')
            expect(notice).to_contain_text('查詢本人薪資單或更正出勤，請洽主管')
            expect(notice.get_by_role('link', name='教室日誌')).to_have_attribute(
                'href','https://yenyu-bot.github.io/bhcs-system/')
            box = notice.bounding_box()
            assert box and box['x'] >= 0 and box['x'] + box['width'] <= width
        guidance('#storageSetup')
        existing = page.get_by_role('region', name='接回百宏既有帳冊（建議）')
        expect(existing).to_contain_text('若手上沒有備份，請先找主管')
        expect(existing.get_by_role('button', name='匯入已確認的最新備份')).to_be_visible()
        expect(page.get_by_role('region', name='只有從未建過帳冊，才從空白開始')).to_be_visible()
        expect(page.get_by_role('button', name='匯出安全儲存原始紀錄')).to_be_hidden()
        page.get_by_role('button', name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()
        guidance('header.top')
        page.emulate_media(media='print')
        expect(page.locator('header .payroll-entry-help')).to_be_hidden()
        page.emulate_media(media='screen')
        page.evaluate('openSec()')
        page.locator('#secNew').fill('synthetic-payroll-password')
        page.locator('#secNew2').fill('synthetic-payroll-password')
        page.get_by_role('button',name='啟用密碼保護',exact=True).click()
        page.wait_for_function('!!sec.key && !persistence.pending')
        page.evaluate('async()=>await lockNow()')
        guidance('#lockOverlay')
        expect(page.locator('#lockPass')).to_be_visible()
        assert not errors, errors
        print(f'PASS {width}px: supervisor-only guidance on first setup, dashboard and locked screen')

if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=root)) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
        try:
            for width in (390,1280):check(browser, f'http://127.0.0.1:{server.server_port}/', width)
        finally:
            browser.close()
