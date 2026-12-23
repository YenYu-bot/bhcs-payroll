"""Validate XSS/apostrophe escaping in slips/overrides and plaintext DOM clearing on lock/save-failure + full unlock rerender."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import expect, sync_playwright


def run_checks(browser, url):
    with browser.new_context(viewport={'width': 1280, 'height': 860}) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('dialog', lambda dialog: dialog.accept())

        page.goto(url)
        page.evaluate('async () => await storageReady')
        page.get_by_role('button', name='建立全新空白資料').click()
        expect(page.locator('#storageSetup')).to_be_hidden()

        tricky_earn = """O'Brien <img src=x onerror="window.__xss='earn'"> 獎金"""
        tricky_ded = """D'Arcy <svg onload="window.__xss='ded'"> 代扣"""
        emp_name = '合成敏感員工甲'

        # Seed synthetic employee with tricky custom items + attendance + log entry
        page.evaluate("""([empName, trickyEarn, trickyDed]) => {
            const ym = curYM();
            const emp = {
                id: 'emp_sec_1', name: empName, role: '測試教師', hire: '2024-01-01', leave: '',
                payType: 'monthly', base: 45678, rate: 0, summer: 0, perfect: 0, fixedItems: [],
                laborGrade: 45800, labor: 1053, healthGrade: 45800, health: 710,
                pensionWage: 45800, pensionSelf: 0, insAuto: true, meal: 0,
                leaveSystem: 'cal', yearEnd: 'pay', sickPolicy: 'prorate',
                wagePerfect: true, wageSummer: true, priorUsed: 0, priorAsOf: '', sched: defaultSched()
            };
            state.employees = [emp];
            const rec = blankRec();
            rec.items = [
                { type: 'add', name: trickyEarn, amount: 1000 },
                { type: 'ded', name: trickyDed, amount: 200 }
            ];
            state.months = { [ym]: { emp_sec_1: rec } };
            addLog('測試異動', empName + ' 45678', ym, 'emp_sec_1');
            renderActive();
        }""", [emp_name, tricky_earn, tricky_ded])

        # (b) Custom item names with single quote and '<': escaped display & exact override write
        page.locator('.step[data-v="slip"]').click()
        expect(page.locator('#slips')).to_contain_text(tricky_earn)
        expect(page.locator('#slips')).to_contain_text(tricky_ded)
        assert page.locator('#slips img, #slips svg').count() == 0, 'injected HTML tags must not exist in #slips'
        assert page.evaluate('window.__xss') is None, 'XSS triggered in #slips'

        page.locator('#slips button[data-pact="openOv"]').first.click()
        expect(page.locator('#ovModal')).to_have_class('overlay on')
        expect(page.locator('#ovWrap')).to_contain_text(tricky_earn)
        expect(page.locator('#ovWrap')).to_contain_text(tricky_ded)
        assert page.locator('#ovWrap img, #ovWrap svg').count() == 0, 'injected HTML tags must not exist in #ovWrap'
        assert page.locator('#ovWrap [onchange]').count() == 0, 'no inline onchange in #ovWrap'

        earn_input = page.locator('#ovWrap input[data-ov-label]').filter(
            has=page.locator('xpath=self::input')
        )
        # Locate exact inputs by matching dataset.ovLabel
        page.evaluate("""([trickyEarn, trickyDed]) => {
            const inputs = [...document.querySelectorAll('#ovWrap input[data-ov-label]')];
            const eIn = inputs.find(el => el.dataset.ovLabel === trickyEarn);
            const dIn = inputs.find(el => el.dataset.ovLabel === trickyDed);
            if (!eIn || !dIn) throw new Error('missing override inputs for tricky labels');
            eIn.value = '2500';
            eIn.dispatchEvent(new Event('change', { bubbles: true }));
            dIn.value = '350';
            dIn.dispatchEvent(new Event('change', { bubbles: true }));
        }""", [tricky_earn, tricky_ded])

        overrides = page.evaluate('state.months[curYM()].emp_sec_1.overrides')
        assert overrides.get(tricky_earn) == 2500, f'expected 2500 override for tricky earn, got {overrides}'
        assert overrides.get(tricky_ded) == 350, f'expected 350 override for tricky ded, got {overrides}'
        assert page.evaluate('window.__xss') is None, 'XSS triggered after override edit'
        page.locator('#ovModal button:has-text("關閉")').click()
        expect(page.locator('#slips input.slip-in.ovon').first).to_have_value('2,500')

        # Populate all major views before testing lock/unlock
        for tab in ('workbench', 'emp', 'att', 'leave', 'history', 'slip'):
            page.locator(f'.step[data-v="{tab}"]').click()
        expect(page.locator('#slips')).to_contain_text(emp_name)
        expect(page.locator('#empList')).to_contain_text(emp_name)
        expect(page.locator('#attBody')).to_contain_text(emp_name)
        expect(page.locator('#histBody')).to_contain_text(emp_name)
        expect(page.locator('#logBody')).to_contain_text(emp_name)
        expect(page.locator('#wbList')).to_contain_text(emp_name)

        # Enable password protection
        page.evaluate('openSec()')
        page.locator('#secNew').fill('synthetic-payroll-pass')
        page.locator('#secNew2').fill('synthetic-payroll-pass')
        page.get_by_role('button', name='啟用密碼保護', exact=True).click()
        page.wait_for_function('!!sec.key && !persistence.pending')
        page.locator('#secModal button.x').click()

        # (c-1) Normal lock clears DOM; unlock re-renders every view completely
        page.evaluate('showLock("已手動鎖定")')
        expect(page.locator('#lockOverlay')).to_be_visible()
        for sel in ('#slips', '#statRow', '#empList', '#attBody', '#leaveBody', '#histBody', '#logBody', '#wbList', '#ovWrap'):
            txt = page.locator(sel).inner_text()
            assert emp_name not in txt and '45,678' not in txt and '45678' not in txt, f'plaintext leaked in {sel}: {txt!r}'

        # Unlock via password form (without reload, testing in-session unlock rerender)
        page.evaluate('sec.key = null;')
        page.locator('#lockPass').fill('synthetic-payroll-pass')
        page.locator('#lockUnlock').click()
        expect(page.locator('#lockOverlay')).to_be_hidden()

        # Verify every section re-renders completely after unlock
        expect(page.locator('#slips')).to_contain_text(emp_name)
        expect(page.locator('#slips input.slip-in.ovon').first).to_have_value('2,500')
        for tab, container in (
            ('workbench', '#wbList'),
            ('emp', '#empList'),
            ('att', '#attBody'),
            ('leave', '#leaveBody'),
            ('history', '#histBody'),
        ):
            page.locator(f'.step[data-v="{tab}"]').click()
            expect(page.locator(container)).to_contain_text(emp_name)
        expect(page.locator('#logBody')).to_contain_text(emp_name)

        # (c-2) Save failure during lockNow() must leave ZERO plaintext in DOM
        page.locator('.step[data-v="slip"]').click()
        expect(page.locator('#slips')).to_contain_text(emp_name)
        page.locator('#slips button[data-pact="openOv"]').first.click()
        expect(page.locator('#ovWrap')).to_contain_text(tricky_earn)

        lock_result = page.evaluate("""async () => {
            const origPersist = persistSnapshot;
            persistSnapshot = async () => { throw new Error('synthetic disk full'); };
            try {
                const res = await lockNow();
                return { res, locked: sec.locked, hasMemoryPacket: !!sec.memoryPacket };
            } finally {
                persistSnapshot = origPersist;
            }
        }""")
        assert lock_result['res'] is False
        assert lock_result['locked'] is True
        assert lock_result['hasMemoryPacket'] is True
        expect(page.locator('#lockOverlay')).to_be_visible()
        expect(page.locator('#lockMsg')).to_contain_text('本機儲存未完成')

        main_html = page.locator('main').inner_html()
        ov_html = page.locator('#ovModal').inner_html()
        det_html = page.locator('#detModal').inner_html()
        emp_html = page.locator('#empModal').inner_html()
        for label, blob in (('main', main_html), ('ovModal', ov_html), ('detModal', det_html), ('empModal', emp_html)):
            assert emp_name not in blob, f'plaintext employee name leaked in {label} after failed-save lock'
            assert '45,678' not in blob and '45678' not in blob, f'plaintext salary leaked in {label} after failed-save lock'
            assert "O'Brien" not in blob and 'O&#39;Brien' not in blob, f'custom item leaked in {label} after failed-save lock'

        # Unlocking from memoryPacket restores data and re-renders cleanly
        page.locator('#lockPass').fill('synthetic-payroll-pass')
        page.locator('#lockUnlock').click()
        expect(page.locator('#lockOverlay')).to_be_hidden()
        expect(page.locator('#slips')).to_contain_text(emp_name)
        expect(page.locator('#slips input.slip-in.ovon').first).to_have_value('2,500')

        # (d) Numeric id, blank id, and injection-string id + v2 backup load cleanly with escaped rendering and zero XSS
        v2_check = page.evaluate("""() => {
            const v2 = {
                version: 2,
                settings: {},
                employees: [
                    { id: 101, name: '合成舊版數字員', role: '教師', payType: 'monthly', base: 31000, hire: '2024-01-01', sched: defaultSched() },
                    { id: '', name: '合成舊版空白員', role: '教師', payType: 'monthly', base: 32000, hire: '2024-01-01', sched: defaultSched() },
                    { id: `e'"><img src=x onerror="window.__xss='eid'">`, name: '合成特殊ID員', role: '教師', payType: 'monthly', base: 33000, hire: '2024-01-01', sched: defaultSched() }
                ],
                monthly: {
                    '101': { att: { sick: 0, personal: 0, restHours: 0, annualUsed: 0 }, otherBonus: 100, otherDeduct: 0, overrides: {} }
                }
            };
            const parsed = readBackupState(v2, curYM());
            state = parsed.next;
            normalizeState(state);
            renderEmp();
            renderAtt();
            renderSlips();
            return {
                legacy: parsed.legacy,
                ids: state.employees.map(e => e.id),
                xss: window.__xss ?? null
            };
        }""")
        assert v2_check['legacy'] is True
        assert v2_check['ids'][0] == 101 and v2_check['ids'][1] == ''
        assert v2_check['xss'] is None
        page.wait_for_timeout(100)
        assert page.evaluate('window.__xss ?? null') is None, 'delayed XSS triggered after v2 render'
        assert page.locator('img[src="x"], #empList img, #attBody img, #adjBody img, #slips img').count() == 0, 'XSS id must render escaped without img elements'
        expect(page.locator('#empList')).to_contain_text('合成舊版數字員')
        expect(page.locator('#empList')).to_contain_text('合成舊版空白員')
        expect(page.locator('#empList')).to_contain_text('合成特殊ID員')

        assert not errors, f'unexpected page errors: {errors}'
        print('PASS payroll security hardening browser checks (tricky item escaping/override, lock/unlock full rerender, failed-save lock DOM wipe, numeric/blank/v2 legacy load)')


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=root)) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
        try:
            run_checks(browser, f'http://127.0.0.1:{server.server_port}/')
        finally:
            browser.close()
