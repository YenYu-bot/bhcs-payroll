"""Exercise the history report on a network-isolated page with synthetic records."""
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect

def check(browser,url,width):
    c=browser.new_context(viewport={'width':width,'height':850})
    page=c.new_page()
    page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    page.on('dialog',lambda d:d.accept())
    page.goto(url);page.evaluate('async()=>{await storageReady}')
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    page.evaluate("""async()=>{
        state.employees=[{id:'a',name:'新姓名不覆蓋歷史',payType:'monthly',base:36000,hire:'2024-01-01',sched:defaultSched()},{id:'b',name:'草稿不列',payType:'monthly',base:36000,hire:'2024-01-01',sched:defaultSched()}];
        const snap=(name,attendance,left)=>({gross:36000,net:36000,totalDed:0,payrollIdentity:{name},slipAttendance:attendance,ot:{hours:2.5},annualLeft:left});
        let m=mrec('a','2026-01');m.confirmed=true;m.snapshot=snap('合成甲',undefined,8);
        m=mrec('a','2026-11');m.confirmed=true;m.snapshot=snap('合成甲',{
          late:[{date:'2026-11-03',late:49,early:5},{date:'2026-11-07',late:21,early:0,mark:'休息日加班出勤差額'}],
          leave:[{date:'2026-11-04',type:'sick',h:6.5,full:true,reason:'不該顯示原因'},
                 {date:'2026-11-05',type:'sick',h:3.25},
                 {date:'2026-11-03',type:'annual',h:49/60,source:'legacyLate'}]
        },7);
        m.days=[{date:'2026-11-03',in:'09:00',out:'17:00',hours:8}];
        m=mrec('old','2026-11');m.confirmed=true;m.snapshot=snap('離職合成', {late:[],leave:[]},0);
        m=mrec('b','2026-11');m.snapshot=snap('草稿不列', {late:[],leave:[]},0);
        m=mrec('a','2025-12');m.confirmed=true;m.snapshot=snap('2025 舊合成',{late:[],leave:[]},9);
        await save();
    }""")
    before=page.evaluate('JSON.stringify(state)')
    page.locator('#stepNav [data-v=history]').click()
    page.locator('[data-history-tab=annual]').click()
    page.locator('#annualAttendanceSection summary').click()
    report=page.locator('#annualAttendanceReport')
    select=report.get_by_role('combobox',name='查看員工')
    expect(select.locator('option')).to_have_count(2)
    select.select_option('a')
    expect(report).to_contain_text('平日遲到 49 分（1 天）、早退 5 分（1 天）')
    expect(report).to_contain_text('休息日加班出勤差額另列：遲到 21 分')
    expect(report).to_contain_text('病假 1 天＋3 小時 15 分')
    expect(report).to_contain_text('特休 49 分')
    expect(report).to_contain_text('1／2 個月')
    expect(report).to_contain_text('2026-11 已確認特休餘額：7 天')
    expect(report).not_to_contain_text('不該顯示原因')
    report.locator('[data-month="2026-01"] summary').click()
    expect(report.locator('[data-month="2026-01"]')).to_contain_text('逐日明細未記錄')
    select.select_option('old')
    expect(report).to_contain_text('特休餘額：0 天')
    page.locator('#histYear').select_option('2025')
    expect(select.locator('option')).to_have_text(['2025 舊合成'])
    assert page.evaluate('JSON.stringify(state)')==before
    assert page.evaluate('document.documentElement.scrollWidth === window.innerWidth')
    page.evaluate('maskData(true)')
    expect(report).to_be_empty()
    c.close()

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        for width in (390,1280):
            check(b,f'http://127.0.0.1:{server.server_port}/',width)
            print(f'PASS annual attendance UI {width}px: month, employee, year, frozen records and locked data cleared')
        b.close()
