"""Offline supervisor navigation regression. All data and storage are synthetic."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from os import environ
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


@contextmanager
def local_site():
    handler = partial(SimpleHTTPRequestHandler, directory=Path(__file__).resolve().parents[1])
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()


def exercise(browser, url, width):
    ctx = browser.new_context(viewport={"width": width, "height": 850})
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
    page = ctx.new_page()
    page.goto(url)
    page.evaluate("async () => {await storageReady}")
    page.on("dialog", lambda d: d.accept())
    page.get_by_role("button", name="建立全新空白資料").click()
    expect(page.locator("#storageSetup")).to_be_hidden()
    expect(page.locator("#wbNext")).to_have_text("前往員工設定")
    page.evaluate("""() => {
      $('pYear').value='2026'; $('pMonth').value='11';
      for(const [id,name,late] of [['s1','合成甲',20],['s2','合成乙',35],['s3','合成丙',0]]){
        const e={id,name,hire:'2023-01-01',payType:'monthly',base:36000,sched:defaultSched()};
        state.employees.push(e);const r=mrec(id);
        r.att.days=1;
        if(late) r.lateEvents=[{date:'2026-11-03',late,early:0},{date:'2026-11-04',late:121,early:0}];
      }
    }""")
    page.locator('#stepNav [data-v=workbench]').click()
    wb = page.locator("#v-workbench")
    one = wb.locator("article").filter(has=page.get_by_role("heading", name="合成甲"))
    other = wb.locator("article").filter(has=page.get_by_role("heading", name="合成乙"))
    expect(wb).not_to_contain_text("undefined")
    expect(wb.locator("article").filter(has_text="合成丙")).to_contain_text("個人無待辦")
    next_action = page.locator("#wbNext")
    expect(next_action).to_have_text("核定短時間缺勤")
    expect(page.locator("#wbNextTitle")).to_contain_text("合成甲")
    # Detailed links stay accessible but the primary route needs no knowledge of payroll terms.
    shortcuts = wb.locator(".wb-shortcuts").filter(has=page.get_by_text("其他月結工具", exact=True))
    expect(shortcuts.locator("nav")).to_be_hidden()
    shortcuts.locator("summary").click()
    expect(wb).to_contain_text("10 分鐘")
    expect(wb).to_contain_text("2 分鐘")
    expect(wb.get_by_role("button", name="前往主管審核")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "workbench horizontal overflow"
    next_action.click()
    modal = page.locator("#absModal")
    title, rows = modal.locator("#absTitle"), modal.locator("#absBody tr")
    expect(title).to_have_text("合成甲｜120 分鐘內出勤處理")
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("20 分")
    expect(modal.locator("#absBatchAnnual")).to_be_hidden()
    # Neither a stale click nor the visible per-person action can affect the other employee.
    page.evaluate("quickAnnualBatch()")
    rows.get_by_role("button", name="維持遲到早退").click()
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("維持遲到")
    assert page.evaluate("Object.keys(mrec('s2').absChoice||{}).length") == 0
    modal.get_by_role("button", name="完成").click()
    expect(one.get_by_role("heading")).to_be_focused()
    expect(other.get_by_role("button", name="核定此人短缺勤")).to_be_visible()
    one.get_by_role("button", name="審批此人缺勤").click()
    expect(title).to_have_text("合成甲｜缺勤人工審批")
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("121 分")
    expect(modal.locator("#absBatchAnnual")).to_be_hidden()
    rows.locator("select").select_option("personal")
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("已人工審批")
    assert page.evaluate("Object.keys(mrec('s2').absChoice||{}).length") == 0
    modal.get_by_role("button", name="完成").click()
    # Switching to the all-staff entry restores the original scope and batch action.
    wb.get_by_role("button", name="1. 上傳／預覽出勤").click()
    page.locator("#absAnnualBtn").click()
    expect(rows).to_have_count(2)
    expect(modal.locator("#absBatchAnnual")).to_be_visible()
    modal.get_by_role("button", name="完成").click()
    page.locator("#wbReturn button").click()
    link = wb.get_by_role("button", name="前往主管審核")
    link.click()
    expect(page.locator("#v-leaveDesk")).to_be_visible()
    # No formal credentials in this synthetic session: link reaches the correct page,
    # but must not bypass the existing unlock requirement or query real employee data.
    expect(page.get_by_role("button", name="開啟主管審核")).to_be_visible()
    expect(page.locator("#leavePortalManager")).to_be_hidden()
    expect(page.locator("#toast")).to_contain_text("請先啟用薪資資料加密並解鎖")
    page.locator("#wbReturn button").click()
    expect(link).to_be_focused()
    # Walk through each remaining step without overriding any confirmation gate.
    page.evaluate("""() => {
        for (const e of state.employees) {const r=mrec(e.id); r.absChoice={};r.lateEvents=[];}
        renderWorkbench();
    }""")
    expect(next_action).to_have_text("前往核對假單")
    page.evaluate("""() => {
      verifiedLeaveClose(curYM(),{pending:0,needsProof:0,approved:0,unknown:0},Date.now());
      renderWorkbench();
    }""")
    expect(next_action).to_have_text("查看待確認薪資單")
    next_action.click()
    expect(page.locator('#v-slip')).to_be_visible()
    assert page.evaluate("!state.employees.some(e=>mrec(e.id).confirmed)"), "navigation confirmed a draft"
    page.locator("#wbReturn button").click()
    page.evaluate("""() => {
      for(const e of state.employees)if(!setConfirm(e.id,true))throw Error('fixture did not confirm');
      renderWorkbench();
    }""")
    expect(next_action).to_have_text("同步並封存本月")
    expect(page.locator("#wbOutputAction")).to_be_enabled()
    # Leave the page open across the real output deadline; the recommendation must
    # refresh without extending the gate or asking for another approval on each payslip.
    page.evaluate("""() => {leaveCloseCheck.at=Date.now()-LEAVE_OUTPUT_WINDOW_MS+300;renderWorkbench();}""")
    expect(next_action).to_have_text("核對輸出前的假單")
    expect(page.locator("#wbOutputAction")).to_be_disabled()
    expect(page.locator("#wbNextDetail")).to_contain_text("不用重新確認每位員工")
    ctx.close()
    print(f"PASS {width}px: scoped 120-minute/direct and 121-minute/manual review, safe global batch, return focus and month-wide supervisor link.")


with local_site() as site, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    for viewport in (1280, 390):
        exercise(browser, site, viewport)
    browser.close()
