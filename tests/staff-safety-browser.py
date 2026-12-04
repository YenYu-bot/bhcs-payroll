"""New supervisor, real UI interactions, local synthetic data only."""
import os
from pathlib import Path
from threading import Thread
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect

def check(browser,url,width):
    ctx=browser.new_context(viewport={'width':width,'height':850})
    p=ctx.new_page()
    p.set_default_timeout(6500)
    p.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
    errors=[];dialogs=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    def answer(d):
        dialogs.append(d.message);d.accept()
    p.on('dialog',answer)
    p.goto(url)
    p.evaluate('async()=>await storageReady')
    p.get_by_role('button',name='建立全新空白資料').click()
    expect(p.locator('#storageSetup')).to_be_hidden()
    p.evaluate("""()=>{$('pYear').value=2026;$('pMonth').value=11}""")
    p.locator('#stepNav [data-v=emp]').click()
    form=p.locator('#empModal')
    save=form.get_by_role('button',name='儲存',exact=True)
    err=p.locator('#e_staffError')
    def wait_saved():
        expect(form).to_be_hidden()
        p.wait_for_function('!persistence.pending && !persistence.error')
    def new(name,kind,amount=None):
        p.get_by_role('button',name='新增員工').click()
        p.locator('#e_name').fill(name)
        p.locator('#e_payType').select_option(kind)
        if amount is not None:p.locator('#e_base' if kind=='monthly' else '#e_rate').fill(str(amount))
    new('合成月薪','monthly',36000)
    save.click()
    expect(err).to_contain_text('到職日')
    p.locator('#e_hire').fill('2025-12-01')
    save.click();wait_saved()
    e=p.locator('#empList .emp').filter(has_text='合成月薪')
    eid=p.evaluate("state.employees[0].id")
    p.evaluate("""id=>{
      const nov=mrec(id,'2026-11');nov.snapshot=structuredClone(compute(emp(id),'2026-11'));nov.confirmed=true;
      nov.confirmedAt='2026-12-02T00:00:00.000Z';mrec(id,'2026-10');
      renderEmp();
    }""",eid)
    # Cannot delete an employee with historical payroll.
    expect(e.get_by_role('button',name='刪除未使用資料')).to_have_count(0)
    p.evaluate("id=>delEmp(id)",eid)
    assert p.evaluate("id=>!!emp(id)&&mrec(id,'2026-11').confirmed",eid)
    e.get_by_role('button',name='編輯').click()
    p.locator('#e_base').fill('40000')
    save.click();expect(err).to_contain_text('生效月份')
    p.locator('#e_salaryMonth').fill('2027-01')
    save.click();wait_saved()
    assert p.evaluate("""id=>{const e=emp(id);return [e.base,compute(e,'2026-10').gross,compute(e,'2026-11').gross,compute(e,'2027-01').gross];}""",eid)==[36000,36000,36000,40000]
    assert p.evaluate("state.log.some(x=>x.action==='登記調薪生效月份'&&x.ym==='2027-01')")
    e.get_by_role('button',name='登記離職').click()
    p.locator('#staffDepartureDate').fill('2025-11-30')
    p.locator('#staffDepartureSave').click()
    expect(p.locator('#staffDepartureError')).to_contain_text('不早於到職日')
    p.locator('#staffDepartureDate').fill('2027-03-31')
    p.locator('#staffDepartureSave').click()
    expect(p.locator('#staffDepartureDialog')).to_be_hidden()
    assert p.evaluate("id=>emp(id).leave==='2027-03-31' && mrec(id,'2026-11').snapshot.gross===36000",eid)
    p.wait_for_function('!persistence.pending && !persistence.error')
    new('合成計時','hourly')
    p.locator('#e_hire').fill('2026-01-01')
    save.click();expect(err).to_contain_text('不可空白或填 0')
    p.locator('#e_rate').fill('220')
    save.click();wait_saved()
    h=p.locator('#empList .emp').filter(has_text='合成計時')
    h.get_by_role('button',name='編輯').click()
    p.locator('#e_rate').fill('200')
    p.locator('#e_salaryMonth').fill('2027-01')
    save.click();expect(err).to_contain_text('未達')
    p.locator('#e_rate').fill('230')
    save.click();wait_saved()
    assert p.evaluate("""()=>{const e=state.employees.find(x=>x.name==='合成計時');return [hourly(datedSalary(e,'2026-12')),hourly(datedSalary(e,'2027-01'))]}""")==[220,230]
    p.reload()
    p.evaluate('async()=>await storageReady')
    assert p.evaluate("id=>datedSalary(emp(id),'2027-01').base===40000 && mrec(id,'2026-11').snapshot.gross===36000",eid)
    assert not errors,errors
    print(f'PASS {width}px staff setup, month-effective salary, frozen history, departure and guardrails')
    ctx.close()
if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root)) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        try:
            for w in (1280,390):check(browser,f'http://127.0.0.1:{server.server_port}/',w)
        finally:browser.close()
