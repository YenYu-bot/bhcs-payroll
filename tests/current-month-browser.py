"""Local payroll entry-point check at Taiwan's year boundary (no real data)."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=ROOT)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
        for width, date, year, month in (
            (1280, '2026-12-31T15:59:59Z', '2026', '12'),
            (390, '2026-12-31T16:00:00Z', '2027', '1'),
        ):
            page = browser.new_page(viewport={'width': width, 'height': 850}, timezone_id='America/Los_Angeles')
            page.clock.set_fixed_time(date)
            page.on('dialog', lambda dialog: dialog.accept())
            page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
            page.goto(url)
            page.evaluate('async()=>await storageReady')
            page.get_by_role('button',name='建立全新空白資料').click()
            expect(page.locator('#storageSetup')).to_be_hidden()
            y, m = page.locator('#pYear'), page.locator('#pMonth')
            expect(y).to_have_value(year)
            expect(m).to_have_value(month)
            m.select_option('11')
            expect(m).to_have_value('11')
            page.reload()
            expect(y).to_have_value(year)
            expect(m).to_have_value(month)
            page.close()
    print('PASS: desktop/mobile use the Taiwan current payroll month; manual choice works and reload resets.')
