/* Employer insurance costs: ordinary employee rates, verified 2026 schedules only. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BhcsEmployerPremiums = api;
})(globalThis, function () {
  'use strict';

  const sources = Object.freeze({
    labor: 'https://www.bli.gov.tw/0102606.html',
    laborTiers: 'https://www.bli.gov.tw/Files/25661',
    employment: 'https://www.bli.gov.tw/0006443.html',
    accident: 'https://www.bli.gov.tw/0106033.html',
    accidentTiers: 'https://www.bli.gov.tw/Files/25664',
    health: 'https://www.nhi.gov.tw/ch/cp-19418-9eefb-2576-1.html',
    basis: 'https://www.bli.gov.tw/0014162.htm'
  });
  const columns = Object.freeze(['月份','姓名','勞保雇主負擔','就保雇主負擔','職災雇主負擔','健保雇主負擔']);
  const fields = Object.freeze(['labor','employment','accident','health']);
  const normalTiers = [29500,30300,31800,33300,34800,36300,38200,40100,42000,43900,45800];
  const accidentTiers = [0,...normalTiers,48200,50600,53000,55400,57800,60800,63800,66800,69800,72800];
  const laborTiers = [0,11100,12540,13500,15840,16500,17280,17880,19047,20008,21009,22000,23100,24000,25250,26400,27600,28590,...normalTiers];
  const healthTiers = [...accidentTiers,76500,80200,83900,87600,92100,96600,101100,105600,110100,115500,120900,126300,131700,137100,142500,147900,150000,156400,162800,169200,175600,182000,189500,197000,204500,212000,219500,228200,236900,245600,254300,263000,273000,283000,293000,303000,313000];
  const tiers = Object.freeze({
    labor: Object.freeze(laborTiers),
    employment: Object.freeze([...laborTiers]),
    accident: Object.freeze(accidentTiers),
    health: Object.freeze(healthTiers)
  });
  const validMonth = value => typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
  const validAmount = value => Number.isSafeInteger(value) && value >= 0;
  const halfUp = (numerator, denominator) => Math.floor((numerator + denominator / 2) / denominator);
  const total = row => {
    if (!row || !fields.every(k=>validAmount(row[k]))) return null;
    const sum = fields.reduce((n,k)=>n+row[k],0);
    return validAmount(sum) ? sum : null;
  };

  function estimate(ym, basis) {
    if (!validMonth(ym) || !ym.startsWith('2026-') || !basis || basis.multiplePeriods) return null;
    const { labor, employment, accident, days, rate, health } = basis;
    if (!fields.every(k=>tiers[k].includes(basis[k])) || !Number.isInteger(days) || days < 0 || days > 30) return null;
    if (days === 0 && (labor || employment || accident)) return null;
    const parsedRate = typeof rate === 'number' ? rate : typeof rate === 'string' && /^\d+(\.\d{1,4})?$/.test(rate.trim()) ? Number(rate) : NaN;
    const rateUnits = Math.round(parsedRate * 10000);
    if (accident && (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 100 || Math.abs(parsedRate * 10000 - rateUnits) > 1e-7)) return null;
    // Ordinary labor and employment employer share: round each to NT$1 at employee level.
    // days is the actual *premium* day count supplied by the supervisor (not calendar/work attendance days).
    // NHIA employer amount uses average 0.56 dependents, not the employee's linked dependents.
    const row = {
      labor: halfUp(labor * 115 * 7 * days, 10000 * 30),
      employment: halfUp(employment * 7 * days, 1000 * 30),
      accident: accident ? halfUp(accident * rateUnits * days, 1000000 * 30) : 0,
      health: halfUp(health * 517 * 6 * 156, 10000 * 10 * 100)
    };
    return {...row,total:total(row)};
  }

  // Strict comma-delimited UTF-8 records, with standard quoted fields and escaped double quotes.
  function csvRows(input) {
    if (typeof input !== 'string' || input.length > 524288 || input.includes('\0')) throw Error('CSV 檔案過大或格式不正確。');
    const text = input.replace(/^\uFEFF/,'');
    const rows = [];
    let row = [], cell = '', state = 'start';
    const finishCell = () => { row.push(cell.trim()); cell = ''; state = 'start'; };
    const finishRow = () => { finishCell(); if (row.some(Boolean) || row.length > 1) rows.push(row); row = []; };
    for (let i=0; i<text.length; i++) {
      const ch = text[i];
      if (state === 'quoted') {
        if (ch !== '"') cell += ch;
        else if (text[i+1] === '"') { cell += '"'; i++; }
        else state = 'closed';
        continue;
      }
      if (ch === ',') finishCell();
      else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i+1] === '\n') i++;
        finishRow();
      } else if (state === 'closed') {
        if (ch !== ' ' && ch !== '\t') throw Error('CSV 雙引號後有無效字元。');
      } else if (ch === '"') {
        if (state !== 'start') throw Error('CSV 雙引號格式錯誤。');
        state = 'quoted';
      } else {
        state = 'plain'; cell += ch;
      }
    }
    if (state === 'quoted') throw Error('CSV 的雙引號未關閉。');
    if (state !== 'start' || row.length || cell) finishRow();
    return rows;
  }
  const normalizeName = value => typeof value === 'string' ? value.normalize('NFKC').trim() : '';
  function parseCSV(text, ym, people) {
    if (!validMonth(ym)) throw Error('請先選擇核對月份。');
    if (!Array.isArray(people)) throw Error('無法讀取本月員工名單。');
    const candidates = new Map(), ids = new Set();
    for (const p of people) {
      const name = normalizeName(p?.name);
      if (typeof p?.id !== 'string' || !p.id || ids.has(p.id) || !name)
        throw Error('本月員工名單不完整或有重複，請先檢查。');
      ids.add(p.id);
      if (candidates.has(name)) candidates.set(name, null);
      else candidates.set(name,p.id);
    }
    const rows = csvRows(text);
    const header = rows.shift();
    if (!header || header.length !== columns.length || header.some((x,i)=>x!==columns[i]))
      throw Error('CSV 欄位不符，請使用本系統的保費核對範本。');
    if (rows.length < 1) throw Error('沒有可匯入的保費資料。');
    const imported = new Set();
    return rows.map((row, i)=>{
      const err = msg => Error('第 '+(i+1)+' 筆資料：'+msg);
      if (row.length !== columns.length) throw err('欄位數不符。');
      if (row[0] !== ym) throw err('月份與目前選擇不符。');
      const name = normalizeName(row[1]);
      if (!candidates.has(name)) throw err('找不到對應的本月員工。');
      const id = candidates.get(name);
      if (id === null) throw err('本月名單有同名員工，無法自動配對。');
      if (imported.has(id)) throw err('同一位員工重複出現。');
      imported.add(id);
      const result = {id};
      fields.forEach((k,j)=>{
        const cell = row[j+2];
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(cell)) throw err(columns[j+2]+'必須填非負整數；確定沒有費用才填 0。');
        const val = Number(cell.replaceAll(',',''));
        if (!validAmount(val)) throw err(columns[j+2]+'金額超出範圍。');
        result[k] = val;
      });
      if (total(result) === null) throw err('合計金額超出範圍。');
      return result;
    });
  }

  return Object.freeze({columns,fields,sources,tiers,estimate,parseCSV,total,validMonth});
});
