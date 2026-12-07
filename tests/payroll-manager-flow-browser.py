"""Synthetic supervisor flow. Network is blocked except for this local instance."""
import io, csv, os, zipfile
from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from tempfile import TemporaryDirectory
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

ROOT=Path(os.environ.get('PAYROLL_ROOT',Path(__file__).resolve().parents[1]))
N=15
def fixture_rows():
    rows=[['中文姓名','日期','打卡','備註']]
    for i in range(1,N+1):
        name=f'合成老師{i:02}'
        for day in [d for d in range(1,31) if date(2026,11,d).weekday()<5 or (i==7 and d==21)]:
            start='09:00';end='17:00';minutes=480
            if i==7 and day==21: end='12:00';minutes=180
            if i==1 and day==16: start='09:20';end='16:40';minutes=440
            if i==2 and day==17: start='11:01';minutes=359
            if i==3 and day==18: start='09:20';minutes=460
            if i==4 and day==19: start='09:11';end='16:52';minutes=461
            if i==5 and day==20: rows.append([name,f'2026-11-{day}', '', '']);continue
            if i==6:
                start='09:00';end='13:00';minutes=240
                if day==20: end='12:30';minutes=210
            rows.extend([[name,f'2026-11-{day}',start,f'WH={minutes//60:02}H{minutes%60:02}'],['','',end,'']])
    out=io.StringIO();csv.writer(out).writerows(rows)
    return out.getvalue().encode()

def check(page,tmp,url):
    page.set_default_timeout(6000)
    page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    page.goto(url)
    page.evaluate('async () => {await storageReady;}')
    page.on('dialog',lambda d:d.accept())
    page.get_by_role('button',name='建立全新空白資料').click()
    expect(page.locator('#storageSetup')).to_be_hidden()
    page.evaluate("""(n) => {
      state.employees=Array.from({length:n},(_,j)=>{
       const i=j+1,sched=defaultSched();
       for(let k=1;k<=5;k++)sched['d'+k]={type:'work',start:'09:00',end:i===6?'13:00':'17:00'};
       return {id:'syn'+i,name:'合成老師'+String(i).padStart(2,'0'),role:i===6?'計時老師':'月薪老師',payType:i===6?'hourly':'monthly',
         base:i===6?0:36000,rate:i===6?220:0,hire:'2024-01-01',sched,leaveSystem:'cal',lateePolicy:'deduct'};
      });
      $('pYear').value='2026';$('pMonth').value='11';renderActive();
      attendanceJournalRoster={rows:state.employees.map(e=>({name:e.name,account:'account_'+e.id})),expires:Date.now()+600000,epoch:dataEpoch};
      window.print=()=>{window.dispatchEvent(new Event('beforeprint'));window.formalPrintPassed=document.body.classList.contains('payroll-print-formal');window.dispatchEvent(new Event('afterprint'));};
    }""",N)
    def nav(dest): page.locator('#stepNav [data-v='+dest+']').click()
    next_step=page.locator('#wbNext')
    expect(next_step).to_have_text('前往匯入出勤')
    next_step.click()
    page.locator('#encoding').select_option('utf-8')
    page.locator('#attFile').set_input_files({'name':'合成考勤.csv','mimeType':'text/csv','buffer':fixture_rows()})
    expect(page.locator('#parseMsg')).to_contain_text('新增 15 人')
    assert page.evaluate("payrollMonthRoster('2026-11').filter(x=>x.attendance).length")==0
    page.locator('#parseMsg').get_by_role('button',name='確認寫入 2026-11').click()
    expect(page.locator('#attBody tr')).to_have_count(15)
    if page.locator('#absModal').is_visible(): page.locator('#absModal').get_by_role('button',name='完成').click()
    page.locator('#absAnnualBtn').click()
    a=page.locator('#absBody tr').filter(has_text='合成老師01')
    expect(a).to_contain_text('共 40 分')
    a.get_by_role('button',name='核定特休',exact=True).click()
    expect(a).to_contain_text('已核定特休')
    for name in ('合成老師03','合成老師04'):
        page.locator('#absBody tr').filter(has_text=name).get_by_role('button',name='維持遲到早退').click()
    page.locator('#absModal').get_by_role('button',name='完成').click()
    page.locator('#absBtn').click()
    manual=page.locator('#absBody tr').filter(has_text='合成老師02')
    expect(manual).to_contain_text('共 121 分')
    manual.locator('select').select_option('personal')
    expect(manual).to_contain_text('已人工審批')
    page.locator('#absModal').get_by_role('button',name='完成').click()

    # The fifth employee's unpunched day has an approved sick day; register it via the manager's local leave form.
    nav('leaveDesk')
    page.locator('#ldEmployee').select_option('syn5')
    page.locator('#ldDate').fill('2026-11-20')
    page.locator('#ldType').select_option('sick')
    page.locator('#ldSave').click()
    expect(page.locator('#ldList')).to_contain_text('2026-11-20')

    nav('slip')
    def slip(name): return page.locator('.slip').filter(has=page.locator('.who .nm').get_by_text(name,exact=True))
    word=page.get_by_role('button',name='正式 Word 薪資單')
    # Synthetic responses go through the real validation, not Firebase or any account.
    page.evaluate("runLeaveCloseCheck('2026-11',async()=>({pending:0,needsProof:0,approved:1,unknown:0}))")
    assert not page.evaluate("setConfirm('syn7',true)")
    assert not page.evaluate('payrollReadyForOutput(false)')
    # A regular single-shift correction recalculates minutes and revokes the old disposition.
    nav('workbench')
    employee=page.locator('#wbList article').filter(has_text='合成老師03')
    employee.get_by_role('button',name='出勤日曆',exact=True).click()
    row=page.locator('#detWrap tr').filter(has_text='11-18')
    corrected=row.locator('input[type=time]').first
    corrected.fill('09:00')
    corrected.press('Tab')
    assert page.evaluate("compute(emp('syn3'),'2026-11').late.totalMin")==0
    corrected.fill('09:20')
    corrected.press('Tab')
    assert page.evaluate("!mrec('syn3','2026-11').absChoice['2026-11-18']")
    assert page.evaluate("compute(emp('syn3'),'2026-11').settlementBlocked")
    page.locator('#detModal').get_by_role('button',name='完成').click()
    employee.locator('button[data-wb-act=absenceAnnual]').first.click()
    page.locator('#absBody tr').filter(has_text='合成老師03').get_by_role('button',name='維持遲到早退').click()
    page.locator('#absModal').get_by_role('button',name='完成').click()
    nav('slip')
    page.evaluate("runLeaveCloseCheck('2026-11',async()=>({pending:0,needsProof:0,approved:0,unknown:0}))")
    for i in range(1,N+1):
        page.locator('#slipEmployee').select_option(f'syn{i}')
        expect(page.locator('#slips .slip:visible')).to_have_count(1)
        card=slip(f'合成老師{i:02}')
        assert card.count()==1,f'missing card {i}'
        for _ in range(12):
            ordinary=card.get_by_role('button',name='✓ 通過',exact=True).first
            individual=card.get_by_role('button',name='確認無誤',exact=True).first
            if ordinary.count(): ordinary.click()
            elif individual.count(): individual.click()
            else: break
        card.get_by_role('button',name='確認',exact=True).click()
        expect(card).to_contain_text('已確認核算')
    for idx,day,amount,kind in [(1,'2026-11-16','40 分鐘','特休'),(2,'2026-11-17','2 小時 1 分鐘','事假'),(5,'2026-11-20','1 天','病假')]:
        page.locator('#slipEmployee').select_option(f'syn{idx}')
        card=slip(f'合成老師{idx:02}')
        table=card.get_by_role('table',name='請假逐日明細')
        row=table.get_by_role('row').filter(has_text=day)
        expect(row).to_be_visible()
        expect(row).to_contain_text(amount)
        expect(row).to_contain_text(kind)
        assert all(table.evaluate("""t=>{const b=t.getBoundingClientRect();return [b.left>=0,b.right<=innerWidth+1,t.scrollWidth<=t.clientWidth+1]}"""))
    page.locator('#slipEmployee').select_option('syn1')
    late=slip('合成老師01').get_by_role('table',name='遲到／早退逐日明細').get_by_role('row').filter(has_text='2026-11-16')
    expect(late).to_contain_text('已按特休處理')
    expect(late.get_by_role('cell',name='20 分鐘',exact=True)).to_have_count(2)
    totals=page.evaluate("""()=>payrollMonthRoster('2026-11').map(({e})=>{
      const c=compute(e,'2026-11');
      return [c.net,c.late.totalMin,c.leave.sickHours,c.deducts.find(d=>d[0]==='遲到/早退扣薪')[1]];
    })""")
    assert totals[0]==[36000,0,0,0],totals
    assert totals[1]==[35698,0,0,0],totals
    assert totals[2]==[35950,20,0,50],totals
    assert totals[3]==[35953,19,0,47],totals
    assert totals[4]==[35400,0,8,0],totals
    assert totals[5]==[18370,30,0,0],totals
    assert totals[6]==[36650,0,0,0],totals
    assert totals[7:]==[[36000,0,0,0]]*8,totals
    page.evaluate("verifiedLeaveClose('2026-11',{pending:0,needsProof:0,approved:0,unknown:0},Date.now()-121000)")
    assert not page.evaluate('payrollReadyForOutput(false)')
    page.evaluate("runLeaveCloseCheck('2026-11',async()=>({pending:0,needsProof:0,approved:0,unknown:0}))")
    nav('workbench')
    expect(next_step).to_have_text('同步並封存本月')
    page.wait_for_function('!persistence.pending && !persistence.error')
    expect(page.locator('#wbConfirmState')).to_contain_text('15／15 人已確認')
    expect(page.locator('#wbOutputState')).to_contain_text('不必等待雲端封存')
    page.locator('#wbOutputAction').click()
    with page.expect_download() as w: word.click()
    path=tmp/'synthetic.doc'
    w.value.save_as(path)
    doc=path.read_text()
    assert '<caption>請假逐日明細</caption>' in doc and '<td>2026-11-20</td><td>病假</td><td>1 天</td>' in doc
    assert '<caption>遲到／早退逐日明細</caption>' in doc and '已按特休處理' in doc
    assert doc.count('class="slip"')==N and '早退 8 分鐘' in doc and '病假</b>：1 天（8 小時）' in doc
    with page.expect_download() as x: page.get_by_role('button',name='正式 Excel 總表').click()
    path=tmp/'synthetic.xlsx';x.value.save_as(path)
    with zipfile.ZipFile(path) as book:
        xml=book.read('xl/worksheets/sheet1.xml').decode()
        assert all(f'合成老師{i:02}' in xml for i in range(1,N+1))
    page.get_by_role('button',name='正式列印 / 存 PDF').click()
    assert page.evaluate('window.formalPrintPassed')
    # Print mode must reveal all slips despite the selected employee on screen.
    page.evaluate("window.print=()=>window.dispatchEvent(new Event('beforeprint'))")
    assert page.evaluate('printPayroll()')
    page.emulate_media(media='print')
    expect(page.locator('#slips .slip:visible')).to_have_count(N)
    expect(page.locator('#slipPicker')).to_be_hidden()
    expect(slip('合成老師05').get_by_role('table',name='請假逐日明細')).to_be_visible()
    expect(slip('合成老師01').get_by_role('table',name='遲到／早退逐日明細')).to_be_visible()
    page.pdf(path=tmp/'synthetic.pdf',format='A4')
    assert (tmp/'synthetic.pdf').stat().st_size>10000
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    expect(page.locator('#slips .slip:visible')).to_have_count(0)
    page.emulate_media(media='screen')
    expect(page.locator('#slips .slip:visible')).to_have_count(1)
    page.reload()
    page.evaluate('async () => {await storageReady;}')
    expect(page.locator('#storageSetup')).to_be_hidden()
    assert page.evaluate("payrollMonthRoster('2026-11').filter(x=>x.locked).length")==N
    assert page.evaluate("payrollMonthRoster('2026-11').reduce((n,x)=>n+x.r.snapshot.net,0)")==sum(row[0] for row in totals)
    print('PASS',len(totals),'synthetic employees; actual full-month CSV import & preview; 40-min annual; 121-min manual; paid sick; hourly by punch; rest-day overtime; 15 confirmed; pending/expired controls; actual Word & Excel plus formal print gate.')
    print('Synthetic net',sum(x[0] for x in totals),totals[:6])

if __name__=='__main__':
  with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=ROOT)) as server, sync_playwright() as p, TemporaryDirectory() as tmp:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
    try: check(browser.new_page(accept_downloads=True,viewport={'width':int(os.environ.get('PAYROLL_VIEWPORT','1280')),'height':850}),Path(tmp),f'http://127.0.0.1:{server.server_port}/')
    finally: browser.close();server.shutdown()
