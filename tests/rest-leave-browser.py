"""Optional real Chromium regression. Run: python3 tests/rest-leave-browser.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LABEL = "休息日請假時段工資（人工核定）"
NOTE = "依合成人工對帳表確認，不重算實到工時"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, tmp):
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.set_default_timeout(7000)
    page.evaluate("async () => { await storageReady; }")
    def accept(dialog):
        assert dialog.type == "confirm"
        dialog.accept()
    page.on("dialog", accept)
    page.get_by_role("button", name="建立全新空白資料").click()
    expect(page.locator("#storageSetup")).to_be_hidden()
    page.remove_listener("dialog", accept)
    page.evaluate("""() => {
      const ym='2026-11', date='2026-11-14';
      state={version:3,settings:DEF_SETTINGS(),employees:[],months:{}};
      const e={id:'SYN',empNo:'SYN-01',name:'合成測試員工',payType:'monthly',
               base:36000,hire:'2024-01-01',sched:defaultSched(),leaveSystem:'anniv'};
      e.sched.d6={type:'rest',start:'09:00',end:'12:00'};
      state.employees.push(e);
      $('pYear').value='2026';$('pMonth').value='11';
      const r=mrec(e.id,ym);
      r.days=[{date,wk:'六',kind:'rest',status:'work',in:'09:00',out:'10:00',
               wh:60,punches:2,hours:null}];
      r.annualEvents=[{date,hours:2}];
      setReview(e.id,'ot','ok');
      verifiedLeaveClose(ym,{pending:0,needsProof:0,approved:0,unknown:0},Date.now());
      window.__formalPrint=0;
      window.print=()=>{
        window.dispatchEvent(new Event('beforeprint'));
        if(document.body.classList.contains('payroll-print-formal'))window.__formalPrint++;
        window.dispatchEvent(new Event('afterprint'));
      };
    }""")
    page.locator('#stepNav [data-v=slip]').click()
    ui = page.locator("#v-slip")
    slip = ui.locator(".slip")
    seen = []
    page.on("download", lambda d: seen.append(d.suggested_filename))
    excel = ui.get_by_role("button", name="正式 Excel 總表")
    word = ui.get_by_role("button", name="正式 Word 薪資單")
    printer = ui.get_by_role("button", name="正式列印 / 存 PDF")
    expect(slip).to_have_class("slip settlement-blocked")
    for button in (excel, word, printer):
        button.click()
    assert not seen and page.evaluate("window.__formalPrint") == 0

    def approve(amount):
        responses = iter([str(amount), NOTE, None])

        def handle(dialog):
            value = next(responses)
            if dialog.type == "prompt":
                dialog.accept(value)
            else:
                assert dialog.type == "confirm"
                dialog.accept()

        page.on("dialog", handle)
        ui.get_by_role("button", name="核對此日").click()
        page.remove_listener("dialog", handle)

    approve(450)
    expect(slip.locator(".col.earn .lb").filter(has_text=LABEL)).to_be_visible()
    expect(slip.get_by_text("已核定 450 元；依據："+NOTE)).to_be_visible()
    expect(slip.locator(".col.earn .sum")).to_contain_text("36,650")
    page.evaluate("""() => {
      const d=mrec('SYN','2026-11').days[0];d.wh=120;d.out='11:00';save();renderSlips();
    }""")
    expect(slip.get_by_text("原核對已失效", exact=False).first).to_be_visible()
    assert page.evaluate("setConfirm('SYN',true)") is False
    page.evaluate("""() => {
      const d=mrec('SYN','2026-11').days[0];d.wh=60;d.out='10:00';save();renderSlips();
    }""")
    expect(ui.get_by_role("button", name="核對此日")).to_be_visible()
    approve(450)
    page.evaluate("recordOtAdvance(emp('SYN'),'2026-11',mrec('SYN','2026-11'),200,'2026-11-10','SYN-PAID');renderSlips()")
    ui.get_by_role("button", name="確認", exact=True).click()
    expect(slip.get_by_text("已確認核算")).to_be_visible()
    with page.expect_download() as x:
        excel.click()
    x.value.save_as(str(tmp / "pay.xlsx"))
    with ZipFile(tmp / "pay.xlsx") as z:
        content = z.read("xl/worksheets/sheet1.xml").decode()
    assert LABEL in content and "\u003cv>450\u003c/v>" in content and "\u003cv>36650\u003c/v>" in content and NOTE not in content
    with page.expect_download() as w:
        word.click()
    w.value.save_as(str(tmp / "pay.doc"))
    doc = (tmp / "pay.doc").read_text()
    assert LABEL in doc and "450 元" in doc and "36,650" in doc and NOTE not in doc
    printer.click()
    assert page.evaluate("window.__formalPrint") == 1
    print("PASS Chromium: individual review, stale/reverted source, locked approval, Excel/Word wages and privacy, print gate with 0 → 1 formal prints.")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p, TemporaryDirectory() as tmp:
                browser = p.chromium.launch(executable_path=environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
                context = browser.new_context(accept_downloads=True)
                context.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).hostname == "127.0.0.1" else route.abort())
                check(context.new_page(), Path(tmp))
                browser.close()
        finally:
            server.shutdown()
