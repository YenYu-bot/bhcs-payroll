'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
const src = html.split('<script>')[1].split('</script>')[0];

const nodes = new Map();
const get = id => nodes.get(id) ?? (nodes.set(id, {
  value: '', appendChild() {}, addEventListener() {}, textContent: '', innerHTML: '',
  checked: false, open: false, showModal() { this.open = true; }, close() { this.open = false; },
  style: {}, classList: { add() {}, remove() {}, contains: () => false }, replaceChildren() {}
}), nodes.get(id));

let lastBlobHtml = '';
const ctx = {
  document: { createElement() { return {}; }, getElementById: get, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
  window: { addEventListener() {} },
  localStorage: { getItem: () => null },
  Blob: class FakeBlob { constructor(parts) { lastBlobHtml = parts.join(''); } },
  console, Intl, TextEncoder, TextDecoder, setTimeout, clearTimeout
};
vm.createContext(ctx);
vm.runInContext(src.slice(0, src.indexOf('function bootUI()')), ctx);
const run = s => vm.runInContext(s, ctx);

(async () => {
  // 1. validateState & readBackupState preserve pre-PR compatibility for numeric/blank id and v2 legacy backups (no automatic id rewrite)
  const compat = run(`(() => {
    const v3 = {
      version: 3, settings: {}, months: {},
      employees: [
        { id: 101, name: '合成數字ID員' },
        { id: '', name: '合成空白ID員' },
        { name: '合成缺ID員' }
      ]
    };
    validateState(v3);
    const v2Backup = {
      version: 2,
      settings: {},
      employees: [
        { id: 202, name: '合成舊版數字ID員', payType: 'monthly', base: 30000, hire: '2024-01-01' },
        { id: '', name: '合成舊版空白ID員', payType: 'monthly', base: 30000, hire: '2024-01-01' }
      ],
      monthly: {
        '202': { att: { sick: 1, personal: 0, restHours: 2, annualUsed: 0 }, otherBonus: 500, otherDeduct: 0, overrides: {} }
      }
    };
    const parsed = readBackupState(v2Backup, '2026-11');
    return {
      v3Ids: v3.employees.map(e => e.id),
      legacy: parsed.legacy,
      v2Ids: parsed.next.employees.map(e => e.id),
      v2Bonus: parsed.next.months['2026-11']['202'].otherBonus
    };
  })()`);
  assert.deepEqual([...compat.v3Ids], [101, '', undefined], 'validateState must not reject or rewrite numeric/blank/missing employee ids');
  assert.equal(compat.legacy, true, 'v2 backup must load as legacy');
  assert.deepEqual([...compat.v2Ids], [202, ''], 'migrateV2/readBackupState must load numeric/blank ids without rewriting');
  assert.equal(compat.v2Bonus, 500, 'v2 monthly data must survive migration');

  // 2. fbLoad enforces inMemoryPersistence in source
  assert.match(src, /async function fbLoad\(\)[\s\S]*?await au\.setPersistence\(auth,au\.inMemoryPersistence\);/);

  // 3. extraBudgetPayroll review signature includes e.pensionWage and laborParts
  assert.doesNotMatch(src, /e\.pensionGrade|r\.laborParts/);
  run(`
    localDB.ready = true;
    dataOp = async fn => fn(dataEpoch);
    replaceLocalState = async next => { state = next; return true; };
    savedOK = () => {}; schedulePush = () => {}; toast = () => {}; renderSlips = () => {};
    const ym = '2026-11';
    $('pYear').value = '2026'; $('pMonth').value = '11';
    const sched = Array.from({ length: 7 }, (_, i) => ({
      type: i === 0 ? 'reg' : i === 6 ? 'rest' : 'work',
      s1: i > 0 && i < 6 ? '09:00' : '', e1: i > 0 && i < 6 ? '18:00' : '', s2: '', e2: '', brk: 60
    }));
    globalThis.__ebEmp = {
      id: 'eb1', name: '合成勞退測試員', role: '教師', hire: '2025-01-01', leave: '', payType: 'monthly',
      base: 36000, rate: 0, summer: 0, perfect: 0, fixedItems: [],
      laborGrade: 36300, labor: 835, healthGrade: 36300, health: 563,
      pensionWage: 36300, pensionSelf: 0, insAuto: true, meal: 0,
      leaveSystem: 'cal', yearEnd: 'pay', sickPolicy: 'prorate',
      wagePerfect: true, wageSummer: true, priorUsed: 0, priorAsOf: '', sched
    };
    state.employees = [__ebEmp];
    const r = mrec('eb1', ym);
    r.days = [{ date: '2026-11-02', wk: '一', kind: 'work', status: 'work', hours: 8 }];
    r.otEvents = [{ date: '2026-11-07', type: 'rest', hours: 2 }];
    openExtraBudget('eb1');
  `);
  get('extraBudgetAck').checked = true;
  get('extraBudgetRate').value = '150';
  get('extraBudgetDivisor').value = '240';
  get('extraBudgetAmount').value = '4000';
  run('runExtraBudget({ preventDefault() {} })');
  await run(`commitExtraBudgetDraft('eb1', '2026-11', extraBudgetDialog.preview)`);
  const sigChanged = run(`(() => {
    const ym = '2026-11', r = mrec('eb1', ym);
    const c1 = computeLive(__ebEmp, ym, r);
    const rev1 = c1.reviews.find(x => x.key === 'extraBudgetPayroll');
    if (!rev1) throw new Error('missing extraBudgetPayroll review');
    r.reviews = { extraBudgetPayroll: { d: 'ok', v: rev1.sig, t: new Date().toISOString() } };
    const revApproved = computeLive(__ebEmp, ym, r).reviews.find(x => x.key === 'extraBudgetPayroll');
    if (revApproved.st !== 'ok') throw new Error('expected ok before pensionWage change');
    __ebEmp.pensionWage = 40100;
    const revAfter = computeLive(__ebEmp, ym, r).reviews.find(x => x.key === 'extraBudgetPayroll');
    return revAfter.st === 'pending' && revAfter.sig !== rev1.sig;
  })()`);
  assert.equal(sigChanged, true, 'changing e.pensionWage must invalidate extraBudgetPayroll review');

  // 4. exportWord escapes custom item names containing single quote and <
  run(`(() => {
    const ym = '2026-11';
    $('pYear').value = '2026';
    $('pMonth').value = '11';
    leaveCloseCheck = { ym, at: Date.now(), pending: 0, ok: true };
    payrollReadyForOutput = () => true;
    dl = () => {};
    const r = mrec('eb1', ym);
    r.extraBudgetDraft = null;
    r.items = [
      { type: 'add', name: "O'Brien <img src=x onerror=alert(1)> 獎金", amount: 1000 },
      { type: 'ded', name: "D'Arcy <svg onload=alert(2)> 代扣", amount: 200 }
    ];
    exportWord();
  })()`);
  assert.ok(lastBlobHtml.includes('O&#39;Brien &lt;img src=x onerror=alert(1)&gt; 獎金'), 'exportWord must escape custom earning label');
  assert.ok(lastBlobHtml.includes('D&#39;Arcy &lt;svg onload=alert(2)&gt; 代扣'), 'exportWord must escape custom deduction label');
  assert.ok(!lastBlobHtml.includes('<img src=x'), 'no raw injected img tag in Word export');
  assert.ok(!lastBlobHtml.includes('<svg onload='), 'no raw injected svg tag in Word export');

  console.log('PASS payroll security hardening unit checks (validateState, inMemoryPersistence, extraBudgetPayroll pensionWage sig, exportWord escaping)');
})().catch(e => { console.error(e); process.exit(1); });
