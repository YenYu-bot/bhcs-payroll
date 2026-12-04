"""Confirm effective-dated employee tiers feed the historical employer premium form."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect,sync_playwright

def check(b,url,width):
    c=b.new_context(viewport={'width':width,'height':900})
    p=c.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
    p.on('dialog',lambda d:d.accept())
    p.goto(url);p.evaluate('async()=>{await storageReady}')
    p.get_by_role('button',name='建立全新空白資料').click()
    p.wait_for_function('payrollOutputSessionReady()')
    p.set_default_timeout(6500)
    p.evaluate("""async()=>{
      state.employees=[{id:'synthetic',name:'合成甲',laborGrade:'29500',healthGrade:'29500',payType:'monthly',base:36000,hire:'2025-12-01',sched:defaultSched()}];
      for(const ym of ['2026-05','2026-06','2026-07','2026-08']){
        const r=mrec('synthetic',ym);
        r.confirmed=true;r.confirmedAt=ym+'-28T00:00:00.000Z';
        r.snapshot={gross:36000,totalDed:3000,net:33000,pensionEr:2160,payrollIdentity:{name:'合成甲'}};
      }
      sec.salt=crypto.getRandomValues(new Uint8Array(16));sec.key=await deriveKey('synthetic-grade-only',sec.salt);await save();
    }""")
    before=p.evaluate("JSON.stringify(Object.fromEntries(Object.entries(state.months).filter(([_,m])=>m.synthetic?.confirmed).map(([k,m])=>[k,m.synthetic.snapshot])))")
    def edit():
        p.evaluate("openEmp('synthetic')")
        expect(p.locator('#empModal')).to_be_visible()
    def save():
        p.evaluate("saveEmp()")
    edit()
    p.locator('#e_laborEffective').fill('2026-06-01')
    p.locator('#e_healthEffective').fill('2026-06-01')
    save();expect(p.locator('#empModal')).to_be_hidden()
    edit()
    p.locator('#e_laborGrade').select_option('33300')
    save()
    expect(p.locator('#empModal')).to_be_visible()
    assert p.evaluate("emp('synthetic').laborGrade")=='29500'
    p.locator('#e_laborEffective').fill('2026-07-01')
    p.locator('#e_healthGrade').select_option('36300')
    p.locator('#e_healthEffective').fill('2026-07-15')
    save();expect(p.locator('#empModal')).to_be_hidden()
    p.evaluate('async()=>await saveChain')
    assert p.evaluate("JSON.stringify(Object.fromEntries(Object.entries(state.months).filter(([_,m])=>m.synthetic?.confirmed).map(([k,m])=>[k,m.synthetic.snapshot])))")==before
    p.locator('#stepNav [data-v=history]').click()
    p.locator('[data-history-tab=premiums]').click()
    for ym,labor,health in [('2026-05','',''),('2026-06','29500','29500'),('2026-07','33300',''),('2026-08','33300','36300')]:
        p.locator('#premiumMonth').select_option(ym)
        expect(p.locator('#premiumLabor')).to_have_value(labor)
        expect(p.locator('#premiumHealth')).to_have_value(health)
        if ym=='2026-07':
            expect(p.locator('#premiumGradeSource')).to_contain_text('月中異動')
            expect(p.locator('#premiumSaveEstimate')).to_be_disabled()
    p.locator('#premiumCompanyRate').locator('xpath=ancestor::details[1]').locator('summary').click()
    p.locator('#premiumCompanyRate').fill('0.21')
    p.locator('#premiumCompanyApply').click()
    expect(p.locator('#premiumRate')).to_have_value('0.21')
    p.locator('#premiumMonth').select_option('2026-06')
    expect(p.locator('#premiumRate')).to_have_value('0.21')
    assert p.evaluate("state.log.filter(x=>x.action.startsWith('登記')&&x.action.includes('級距')).length")==4
    assert p.evaluate("insuranceMonthEvidence(emp('synthetic'),'2026-06').labor.value")==29500
    assert not errors,errors
    c.close()
    print(f'PASS Chromium {width}: dated edits required, previous tiers preserved, legacy missing, split review, reusable company rate')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=Path(__file__).resolve().parents[1])) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in [390,1280]: check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally: browser.close();server.shutdown()
