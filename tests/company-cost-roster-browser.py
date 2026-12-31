"""Verify roster coverage from the actual payroll history UI, isolated synthetic records."""
import os
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect

def test(browser,url,width):
    c=browser.new_context(viewport={'width':width,'height':850})
    p=c.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:d.accept())
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    p.wait_for_function('payrollOutputSessionReady()')
    p.evaluate("""()=>{
      const employee=(id,name,extra={})=>({id,name,payType:'monthly',base:36000,hire:'2026-01-01',sched:defaultSched(),...extra});
      state.employees=[employee('a','合成甲'),employee('b','合成乙'),employee('retired','名冊前離職',{leave:'2026-10-31'})];
      const row=(gross,pension,labor)=>({confirmed:true,snapshot:{gross,totalDed:1000,net:gross-1000,pensionEr:pension},employerPremium:{kind:'actual',labor,employment:0,accident:0,health:0}});
      state.months={'2026-11':{a:row(36000,2160,4574)},'2027-01':{a:{confirmed:false}}};
      historyAnnualArchives.set('2026-11',BhcsPayrollHistory.archivedSummary({people:[{id:'c',name:'合成封存丙',record:row(10000,600,4000)}]}));
      historyAnnualArchives.set('2026-10',BhcsPayrollHistory.archivedSummary({people:[{id:'c',name:'合成封存丙',record:row(10000,600,4000)}]}));
    }""")
    p.locator('#stepNav [data-v=history]').click()
    p.locator('[data-history-tab=annual]').click()
    p.locator('#payCostYear').select_option('2026')
    p.locator('#payCompanyMonth').select_option('2026-11')
    host=p.locator('#payCompanySummary')
    expect(host).to_contain_text('已確認 1／2 人')
    expect(host).to_contain_text('名單外 1 筆')
    expect(host).to_contain_text('57,334 元')
    expect(host).to_contain_text('已知人事成本小計')
    expect(host).to_contain_text('1 筆尚未建立')
    assert p.evaluate("JSON.stringify(Object.keys(state.months['2026-11']))")=='["a"]'
    host.locator('[data-company-payroll]').click()
    assert p.evaluate("activeView()==='workbench' && curYM()==='2026-11'")
    assert p.evaluate("state.months['2026-11'].b===undefined")
    # A genuinely loaded approved archive can satisfy a roster member but not add to denominator.
    p.locator('#stepNav [data-v=history]').click()
    p.locator('[data-history-tab=annual]').click()
    p.evaluate("""()=>{
      const row={confirmed:true,snapshot:{gross:34000,totalDed:1000,net:33000,pensionEr:2040},employerPremium:{kind:'actual',labor:2000,employment:0,accident:0,health:0}};
      const c={confirmed:true,snapshot:{gross:10000,totalDed:1000,net:9000,pensionEr:600},employerPremium:{kind:'actual',labor:4000,employment:0,accident:0,health:0}};
      historyAnnualArchives.set('2026-11',BhcsPayrollHistory.archivedSummary({people:[{id:'b',name:'合成乙',record:row},{id:'c',name:'合成封存丙',record:c}]}));
      historyAnnualArchives.set('2026-10',BhcsPayrollHistory.archivedSummary({people:[{id:'c',name:'合成封存丙',record:c}]}));
      renderHistoryLookup();
    }""")
    p.locator('#payCostYear').select_option('2026')
    p.locator('#payCompanyMonth').select_option('2026-11')
    expect(host).to_contain_text('已確認 2／2 人')
    expect(host).to_contain_text('名單外 1 筆')
    expect(host).to_contain_text('95,374 元')
    expect(host.locator('[data-company-payroll]')).to_have_count(0)
    # Inclusive employment boundary: B leaves November 1, then move only that
    # departure to October 31. Historical costs and approved snapshots must stay.
    p.evaluate("()=>{emp('b').leave='2026-11-01';renderHistoryLookup();}")
    expect(host).to_contain_text('已確認 2／2 人')
    expect(host).to_contain_text('名單外 1 筆')
    expect(host).to_contain_text('95,374 元')
    before=p.evaluate("()=>JSON.stringify([state.months,[...historyAnnualArchives]])")
    p.evaluate("()=>{emp('b').leave='2026-10-31';renderHistoryLookup();}")
    expect(host).to_contain_text('已確認 1／1 人')
    expect(host).to_contain_text('名單外 2 筆')
    expect(host).to_contain_text('95,374 元')
    expect(host.locator('[data-company-payroll]')).to_have_count(0)
    assert p.evaluate("()=>JSON.stringify([state.months,[...historyAnnualArchives]])")==before
    assert p.evaluate("state.months['2026-11'].b===undefined")
    # Restore the original synthetic roster for the existing annual checks.
    p.evaluate("()=>{delete emp('b').leave;renderHistoryLookup();}")
    expect(host).to_contain_text('已確認 2／2 人')
    p.locator('#payCompanyMonth').select_option('2026-10')
    expect(host).to_contain_text('名單完整性未核對')
    expect(host).to_contain_text('已載入人事成本')
    assert '／' not in host.inner_text()
    p.locator('#payCompanyMonth').select_option('')
    expect(host).to_contain_text('已確認 2／2 筆應計薪資')
    expect(host).to_contain_text('部分月份名單完整性未核對')
    p.locator('#payCostYear').select_option('2027')
    p.locator('#payCompanyMonth').select_option('2027-01')
    expect(host).to_contain_text('已確認 0／2 人')
    expect(host).to_contain_text('尚未有金額')
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not errors,errors
    c.close()
    print(f'PASS {width}px: uncreated monthly roster, separate archive-only costs, same scoped workbench, expected archive, inclusive departure boundary, annual partial coverage, draft-only year; no real data')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for width in [390,1280]:test(browser,f'http://127.0.0.1:{server.server_port}/',width)
        finally:
            browser.close();server.shutdown()
