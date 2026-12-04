"""Read/write the synthetic employer premium record through the real history UI."""
import os
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright

def check(b,url,width):
    c=b.new_context(viewport={'width':width,'height':880})
    p=c.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:d.accept())
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    p.wait_for_function('payrollOutputSessionReady()')
    p.set_default_timeout(6000)
    p.evaluate("""async()=>{
      state.employees=[{id:'synthetic',name:'合成甲',payType:'monthly',base:36000,hire:'2025-12-01',sched:defaultSched()}];
      const r=mrec('synthetic','2026-06');
      r.confirmed=true;r.confirmedAt='2026-07-02T00:00:00.000Z';
      r.snapshot={gross:36000,totalDed:3000,net:33000,pensionEr:2160,payrollIdentity:{name:'合成甲'}};
      state.months['2026-07']={synthetic:{...structuredClone(r),confirmedAt:'2026-08-02T00:00:00.000Z'}};
      await save();
      sec.salt=crypto.getRandomValues(new Uint8Array(16));sec.key=await deriveKey('synthetic-only',sec.salt);
      await save();
    }""")
    tab=lambda k:p.locator(f'[data-history-tab={k}]')
    p.locator('#stepNav [data-v=history]').click()
    expect(tab('month')).to_have_attribute('aria-pressed','true')
    expect(p.locator('#historyAnnualPanel')).to_be_hidden()
    expect(p.locator('#payHistorySlip')).to_contain_text('33,000')
    snapshot=p.evaluate("JSON.stringify(state.months['2026-06'].synthetic.snapshot)")
    tab('premiums').click()
    expect(p.locator('#historyMonthPanel')).to_be_hidden()
    p.locator('#premiumMonth').select_option('2026-06')
    expect(p.locator('#premiumRoster')).to_contain_text('未記錄')
    for key,value in [('Labor','29500'),('Employment','29500'),('Accident','29500'),('Days','30'),('Rate','0.21'),('Health','29500')]:
        p.locator('#premium'+key).fill(value)
    expect(p.locator('#premiumEstimate')).to_contain_text('4,072')
    expect(p.locator('#premiumSaveEstimate')).to_be_disabled()
    p.locator('#premiumBasisChecked').check()
    p.locator('#premiumSaveEstimate').click()
    expect(p.locator('#premiumRoster')).to_contain_text('試算')
    tab('annual').click()
    expect(p.locator('#payCostSummary')).to_contain_text('80,392')
    expect(p.locator('#payCostSummary')).to_contain_text('資料未齊')
    tab('premiums').click()
    p.locator('#premiumMonth').select_option('2026-07')
    expect(p.locator('#premiumManual')).not_to_have_attribute('open','')
    expect(p.locator('#premiumCarryStatus')).to_contain_text('可沿用 2026-06')
    p.locator('#premiumCarryApply').click()
    expect(p.locator('#premiumMessage')).to_contain_text('已沿用')
    assert p.evaluate("state.months['2026-07'].synthetic.employerPremium.basisFrom")=='2026-06'
    p.locator('#premiumMonth').select_option('2026-06')
    def upload(data):
        p.locator('#premiumFile').set_input_files({'name':'test.csv','mimeType':'text/csv','buffer':('月份,姓名,勞保雇主負擔,就保雇主負擔,職災雇主負擔,健保雇主負擔\n'+data).encode()})
    upload('2026-07,合成甲,2375,207,62,1499')
    expect(p.locator('#premiumApply')).to_be_hidden()
    expect(p.locator('#premiumMessage')).not_to_be_empty()
    upload('2026-06,合成甲,2375,207,62,1499')
    expect(p.locator('#premiumPreview')).to_contain_text('尚未寫入')
    assert p.evaluate("state.months['2026-06'].synthetic.employerPremium.kind")=='estimate'
    p.locator('#premiumApply').click()
    expect(p.locator('#premiumRoster')).to_contain_text('帳單核對')
    expect(p.locator('#premiumSaveEstimate')).to_be_disabled()
    tab('annual').click()
    expect(p.locator('#payCostSummary')).to_contain_text('84,535')
    expect(p.locator('#payCostSummary')).to_contain_text('部分金額仍為試算')
    p.locator('#payCostSummary summary').click()
    expect(p.locator('#payCostSummary')).to_contain_text('沿用 2026-06 試算')
    checks=p.evaluate("""()=>{const r=state.months['2026-06'].synthetic;return [
      JSON.stringify(r.snapshot),!!storeGet(ENCKEY),storeGet(KEY),
      monthArchivePayload(state,'2026-06').people[0].record.employerPremium.kind,
      document.documentElement.scrollWidth<=innerWidth,
      state.log.filter(x=>x.action==='核對雇主保費帳單').length
    ];}""")
    assert checks==[snapshot,True,None,'actual',True,1],checks
    tab('premiums').click()
    p.locator('#premiumMonth').select_option('2026-06')
    p.locator('#premiumEnrollmentSection summary').click()
    official={'kind':'bhcs-enrollment-v1','sourceMonth':'2026-05','month':'2026-06',
              'rows':[{'name':'合成甲','labor':12540,'employment':12540,'accident':29500,'healthCandidate':None}]}
    def upload_roster(month):
        with p.expect_file_chooser() as chooser:
            p.locator('#premiumEnrollmentPick').click()
        chooser.value.set_files({'name':'test.json','mimeType':'application/json',
            'buffer':json.dumps({**official,'month':month}).encode()})
    upload_roster('2026-07')
    expect(p.locator('#premiumEnrollmentApply')).to_be_hidden()
    expect(p.locator('#premiumEnrollmentStatus')).to_contain_text('月份不符')
    with p.expect_file_chooser() as chooser:
        p.locator('#premiumEnrollmentPick').click()
    chooser.value.set_files({'name':'original.xls','mimeType':'application/vnd.ms-excel','buffer':b'not json'})
    expect(p.locator('#premiumEnrollmentStatus')).to_contain_text('不是薪資備份或原始 Excel')
    upload_roster('2026-06')
    expect(p.locator('#premiumEnrollmentStatus')).to_contain_text('可寫入 1 筆')
    expect(p.locator('#premiumEnrollmentPreview')).to_contain_text('待核對')
    expect(p.locator('#premiumEnrollmentPreview')).to_contain_text('可寫入')
    target="state.months['2026-06'].synthetic"
    assert p.evaluate(target+".employerEnrollment===undefined")
    p.locator('#premiumEnrollmentApply').click()
    expect(p.locator('#premiumEnrollmentStatus')).to_contain_text('已登記 1 筆')
    assert p.evaluate(target+".employerEnrollment.healthCandidate") is None
    assert p.evaluate(target+".employerEnrollment.labor")==12540
    assert p.evaluate(target+".employerPremium.kind")=='actual'
    assert p.evaluate("JSON.stringify("+target+".snapshot)")==snapshot
    upload_roster('2026-06')
    expect(p.locator('#premiumEnrollmentPreview')).to_contain_text('不重複寫入')
    expect(p.locator('#premiumEnrollmentStatus')).to_contain_text('已登記，不需再匯入')
    expect(p.locator('#premiumEnrollmentApply')).to_be_hidden()
    p.evaluate("""() => {
      const employee=emp('synthetic'), row=state.months['2026-06'].synthetic;
      row.employerEnrollment.healthCandidate=33300;
      const refresh=()=>{ delete $('premiumLabor').dataset.choice; prefillPremiumBasis(); renderPremiumEstimate(); };
      refresh();
    }""")
    expect(p.locator('#premiumHealth')).to_have_value('33300')
    expect(p.locator('#premiumGradeSource')).to_contain_text('當月匯入名冊')
    expect(p.locator('#premiumBasisChecked')).not_to_be_checked()
    p.evaluate("emp('synthetic').healthGrade='31800'; delete $('premiumLabor').dataset.choice; prefillPremiumBasis()")
    expect(p.locator('#premiumHealth')).to_have_value('')
    expect(p.locator('#premiumGradeSource')).to_contain_text('員工設定與匯入名冊不同')
    p.evaluate("state.months['2026-06'].synthetic.employerEnrollment.healthCandidate=null; delete $('premiumLabor').dataset.choice; prefillPremiumBasis()")
    expect(p.locator('#premiumHealth')).to_have_value('31800')
    expect(p.locator('#premiumGradeSource')).to_contain_text('員工設定')
    expect(p.locator('#premiumBasisChecked')).not_to_be_checked()
    p.evaluate("""() => {
      state.employees.push({id:'second',name:'合成乙',hire:'2025-12-01',leave:'2026-06-30',payType:'monthly',base:10000,sched:defaultSched()});
      state.months['2026-06'].second={confirmed:true,snapshot:{gross:10000,totalDed:200,net:9800,pensionEr:600}};
      renderHistoryLookup();
    }""")
    tab('annual').click()
    expect(p.locator('#payCompanySummary')).to_contain_text('95,135')
    expect(p.locator('#payCompanySummary')).to_contain_text('2 人、3 筆已確認薪資')
    expect(p.locator('#payCompanySummary')).to_contain_text('另有 1 筆保費待核對')
    expect(p.locator('#payCostSummary')).to_contain_text('84,535')
    p.locator('#payCompanySummary summary').click()
    p.locator('[data-company-month="2026-07"]').click()
    expect(p.locator('#payCompanyMonth')).to_have_value('2026-07')
    expect(p.locator('#payCompanySummary')).to_contain_text('42,232')
    expect(p.locator('#payCompanySummary')).to_contain_text('含保費試算')
    p.locator('#payCompanyMonth').select_option('2026-06')
    expect(p.locator('#payCompanySummary')).to_contain_text('52,903')
    expect(p.locator('#payCompanySummary')).to_contain_text('已知人事成本小計')
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.locator('[data-company-review]').click()
    expect(p.locator('#premiumMonth')).to_have_value('2026-06')
    expect(p.locator('#premiumPerson')).to_have_value('second')
    p.evaluate("""() => {
      state.employees.push({id:'uncreated',name:'合成丙',hire:'2026-06-01',payType:'monthly',base:12000,sched:defaultSched()});
      renderHistoryLookup();
    }""")
    tab('annual').click()
    p.locator('#payCompanyMonth').select_option('2026-06')
    expect(p.locator('#payCompanySummary')).to_contain_text('已確認 2／3 人')
    expect(p.locator('#payCompanySummary')).to_contain_text('已知人事成本小計')
    expect(p.locator('#payCompanySummary')).to_contain_text('52,903')
    expect(p.locator('#payCompanySummary')).to_contain_text('1 筆尚未建立')
    p.locator('[data-company-payroll]').click()
    assert p.evaluate("activeView()==='workbench' && curYM()==='2026-06'")
    assert p.evaluate("state.months['2026-06'].uncreated===undefined")
    assert not errors,errors
    c.close()
    print(f'PASS Chromium {width}: panel switch, estimate, import preview, historical actual cost, immutable payslip, encrypted storage')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [390,1280]:
                check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally:
            browser.close();server.shutdown()
