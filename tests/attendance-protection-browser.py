"""Synthetic partial-file import and day-correction regressions, with network disconnected."""
import csv,io,os
from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect,sync_playwright

ROOT=Path(__file__).resolve().parents[1]
D=[f'2026-11-{i:02}' for i in range(1,31) if date(2026,11,i).weekday()<5]
def file(dates,first='09:20'):
    s=io.StringIO();w=csv.writer(s);w.writerow(['中文姓名','日期','打卡','備註'])
    for dt in dates:
        w.writerow(['測試甲',dt,first if dt==D[0] else '09:00','WH=7H40' if dt==D[0] else 'WH=8H00'])
        w.writerow(['','','17:00',''])
    return {'name':'synthetic.csv','mimeType':'text/csv','buffer':s.getvalue().encode()}

def check(browser,url,width):
    p=browser.new_page(viewport={'width':width,'height':860});p.on('dialog',lambda d:d.accept())
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    expect(p.locator('#storageSetup')).to_be_hidden()
    p.evaluate("""()=>{
      const sched=defaultSched();for(let k=1;k<=5;k++)sched['d'+k]={type:'work',start:'09:00',end:'17:00'};
      state.employees=[{id:'a',name:'測試甲',payType:'monthly',base:36000,hire:'2024-01-01',lateePolicy:'deduct',sched}];
      $('pYear').value='2026';$('pMonth').value='11';
      renderActive();
    }""")
    nav=p.locator('#stepNav');nav.locator('[data-v=att]').click();p.locator('#encoding').select_option('utf-8')
    preview=p.locator('#parseMsg')
    active_step=p.locator('#attendanceImportSteps [aria-current=step]')
    expect(active_step).to_contain_text('讀取教室日誌名冊')
    expect(p.locator('#attChoose')).to_be_disabled()
    p.locator('#attFile').set_input_files(file(D))
    expect(preview).to_contain_text('由主管確認傳送後再選檔')
    # Deliver the same synthetic two-window receipt as the real button, without Firebase.
    p.context.route('**/bhcs-system/',lambda r:r.fulfill(status=200,content_type='text/html',body='<title>合成教室日誌</title>'))
    with p.expect_popup() as opening:
        p.locator('#attendanceRosterBtn').click()
    journal=opening.value
    expect(p.locator('#attendanceJournalStatus')).to_contain_text('用主管帳號確認傳送名冊')
    journal.wait_for_load_state()
    p.evaluate("""()=>{const start=window.setTimeout;window.setTimeout=(f,ms,...args)=>{
      if(ms===ATTENDANCE_JOURNAL_TTL)window.expireSyntheticRoster=f;
      return start(f,ms,...args);
    };}""")
    journal.evaluate("""()=>window.opener.postMessage({type:'bhcs-journal-roster-v1',
      nonce:new URLSearchParams(location.hash.slice(1)).get('payroll-roster'),
      rows:[{name:'測試甲',account:'synthetic'}]},location.origin)""")
    expect(p.locator('#attendanceJournalStatus')).to_contain_text('已讀取教室日誌名冊 1 人')
    expect(active_step).to_contain_text('選擇出勤檔案')
    expect(p.locator('#attChoose')).to_be_enabled()
    def upload(ds,first='09:20'):
        p.locator('#attFile').set_input_files(file(ds,first))
        expect(preview).to_contain_text('出勤匯入預覽')
        expect(active_step).to_contain_text('預覽並確認寫入')
    upload(D)
    preview.get_by_role('button',name='取消，不變更').click()
    expect(active_step).to_contain_text('選擇出勤檔案')
    def close_if():
        if p.locator('#absModal').is_visible():p.locator('#absModal').get_by_role('button',name='完成').click()
    upload(D);preview.get_by_role('button',name='確認寫入 2026-11').click();close_if()
    p.locator('#absAnnualBtn').click();p.locator('#absBody').get_by_role('button',name='核定特休',exact=True).click()
    p.locator('#absModal').get_by_role('button',name='完成').click()
    upload(D);expect(preview).to_contain_text('資料相同，保留核定');assert p.evaluate("!commitAttendanceImport()")
    upload(D[:10],'09:21');expect(preview).to_contain_text(D[-1])
    expect(preview).to_contain_text('不在檔內的原日期保留')
    assert p.evaluate("!commitAttendanceImport()")
    preview.get_by_role('button',name='只更新檔案列出的日期').click();close_if()
    assert p.evaluate("(d)=>mrec('a').days.length===d.length&&mrec('a').days.some(x=>x.date===d.at(-1))",D)
    assert p.evaluate("(d)=>!mrec('a').absChoice[d]&&mrec('a').lateEvents.find(x=>x.date===d).late===21",D[0])
    p.evaluate("openDet('a','day')")
    row=p.locator('#detWrap tr').filter(has_text=D[0][5:]).first
    i=row.locator('input[type=time]').first
    i.fill('11:01');i.press('Tab')
    assert p.evaluate("(d)=>mrec('a').lateEvents.find(x=>x.date===d).late===121",D[0])
    assert p.evaluate("compute(emp('a')).settlementBlocked")
    i.fill('09:00');i.press('Tab')
    assert p.evaluate("(d)=>!mrec('a').lateEvents.some(x=>x.date===d)",D[0])
    i.fill('');i.press('Tab');expect(row.get_by_role('button',name='核對補卡')).to_be_visible()
    assert p.evaluate("compute(emp('a')).settlementBlocked")
    p.locator('#detModal').get_by_role('button',name='完成').click()
    upload(D)
    p.evaluate('expireSyntheticRoster()')
    expect(p.locator('#attendanceJournalStatus')).to_contain_text('名冊已過期')
    expect(active_step).to_contain_text('讀取教室日誌名冊')
    expect(preview).to_contain_text('預覽未寫入')
    expect(preview.get_by_role('button',name='確認寫入 2026-11')).to_have_count(0)
    assert p.evaluate("!commitAttendanceImport()")
    p.close();print('PASS',width,'px: identical import, selective update, later dates protected, 121-minute gate, restored punctuality and missing punch blocked')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=ROOT)) as s,sync_playwright() as w:
        Thread(target=s.serve_forever,daemon=True).start()
        b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        for width in (1280,390):check(b,f'http://127.0.0.1:{s.server_port}/',width)
        b.close();s.shutdown()
