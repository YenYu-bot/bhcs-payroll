## 發布說明（2026-11-13）

本節適用本次發布；後方舊交接全文保留作歷史。切換與首次同步請以本節為準。

### 候選及驗證
- 基底 main：31412c2bcebf4289e1df741f968f9d1ff1aa6378，準備時再次讀取仍一致。
- index.html SHA-256：b0b9d095842e2e67c366a8c53d3346fbe9c5bbb70250ae3ac93c4e314b16f5d9。
- 測試 head：00131a98ecbe9a039bace6ff3ee47a4dfe2d8183。
- https://github.com/YenYu-bot/bhcs-payroll/actions/runs/43349316208
- 49 項輸入雜湊、407 項計算／文字、97 項 fake-IDB、24 項隔離 Chromium／Firebase 模擬整合通過。既有 27 個原生 UI 情境，加日曆 1 組流程的 8 項檢查通過；8 項不是8個獨立案例。
- 合成資料測試；正式 Firebase 權限、OAuth、真實薪資帳單及實際裝置的正式同步不在合成測試範圍；負責人已完成備份還原驗收。Firefox／WebKit 不在範圍。
- 發布 index 與已測位元組完全相同；組裝並未重新跑完整原生測試。

### 行為與限制
- 本機主儲存為 IndexedDB 交易式版本檢查。舊 localStorage 保留，不自動搬入；初次啟用需明確選最新備份或確認空白。不要用空白覆蓋雲端。
- 已確認月份保留原快照，不自動重算。計時分鐘、加班分段、特休及請假、保費分項取整、人工核帳與審核失效均有驗證。
- 最低工資依薪資月份：2026 為29,500／196；2027 為30,900／205；未知年度不套舊值。
- 2026-12 起百宏規則扣全勤（`schoolCut`）後，全時整月正常工資低於最低工資即列入 `leavePayrollBlocks`，並提示最高可扣金額；曠職取消全勤與未套用百宏規則者不在此檢查內。
- 非2026勞保及有勞退資料者需核帳，不代表2027新級距表全部實作。健保、職災不能由最低工資推算。
- 破月與二月底勞退仍採實際帳單核對，不宣稱全自動日數算法已完成。
- 2027僅支援已核對的固定週班表、完整年度原始16日映射、同年度跨月補假／協議調移、逐日單一出勤來源；必須個別確認在職、班表、補假及同意依據，不套政府機關休假表。
- 特殊適用假日、不規則輪班、跨年度調移、多重重疊、額外無日期總假或手動加班來源仍擋關。已有2027確認薪資後年度映射鎖定。2026/10/9特例不延用至2027。
- 部分月薪、混合無薪假、低薪病假合併加班、半日生理假等未完整支援情境仍可能擋關；擋關不等於完成自動計算。
- 一般／批次審核不能代替個別核帳。來源、班表、覆寫等簽章資料變更需重新核對。

### 正式切換與發布界線
1. 正式發布前核對 main 與已測版本；若基底變更，重新比較，不直接合併測試分支。
2. 在舊版「員工設定 → 匯出備份 (JSON)」保存最新檔案並確認存在；加密密碼自行妥善保管。不要在正式頁用匯入測還原。
3. 隔離、未連正式雲端的位置驗證可解密與還原，核對員工數、月份、既有快照。處理真實資料需另獲允許，不送公開repo或CI。
4. 切換時關閉所有裝置舊版分頁、暫停其他人編輯；取得正式同意後只發布三個正式檔案。
5. 部署後核對正式 index 雜湊、啟動與保存；以確認的最新備份初始化並核歷史快照，先不要自動覆蓋雲端。
6. 首次同步比對本機／雲端版本與內容，再明確選來源；真實權限與跨裝置驗證依授權進行。舊版仍可能寫雲端，不能只依新版警示。
7. 回退HTML不等於回退IndexedDB。失敗時保留資料與原備份、停止同步，不清除儲存或盲目覆蓋雲端。

---

# 百宏薪資試算系統（bhcs-payroll）交接文件

> 交接日期：2026-11-07｜前任開發：Claude｜接手：ChatGPT
> 使用者：百宏文教機構負責人（台中北屯補習班），系統的唯一管理者與審核者。

## 1. 專案概要

| 項目 | 內容 |
|---|---|
| 用途 | 百宏文教機構員工薪資試算：出勤匯入、加班費、請假、特休、勞健保、薪資單、薪資紀錄 |
| 型態 | **零依賴單一 HTML 檔**（`index.html`，約 1,860 行，CSS + HTML + JS 全在同一檔） |
| Repo | https://github.com/YenYu-bot/bhcs-payroll （public，branch `main`） |
| 網址 | https://yenyu-bot.github.io/bhcs-payroll/ （GitHub Pages，由 `main` 根目錄部署） |
| 雲端 | Firebase 專案 `bhcs-payroll`（Spark 免費方案，Firestore 位置 asia-east1），只用 Auth（Google 登入）＋ Firestore |
| 唯一外部依賴 | 雲端同步啟用時才動態載入 Firebase JS SDK `10.12.2`（gstatic CDN）；其餘全部原生 JS |
| 語言 | 介面與文件皆為繁體中文（台灣用語） |

## 2. 目前狀態與待辦（交接時）

**使用者正在進行中：**
1. Firebase 後台 → Authentication → 设置 → 已获授权的网域：加入 `yenyu-bot.github.io`。第一次登入時已出現「網域未授權」，這是唯一卡住的地方。
2. 在新網址第一次登入前，先在舊版系統匯出備份，再到新版匯入，然後設定薪資密碼並上傳雲端。
3. Firestore 規則中的允許 email 由使用者自行填寫。我沒有看到實際 email，若出現「此帳號沒有權限」，就是規則 email 與登入帳號不符。

**尚未經真實環境驗證：**
- 雲端同步只在**模擬 Firebase**（自寫 mock 模組＋測試伺服器）測過完整雙機流程，全部通過；尚未連真 Firebase 跑過。第一次真實登入後請協助確認。
- 真實打卡檔（2026-10，7 位員工）已實測匯入與計算。

**已知限制／可能的下一步：**
- 2026 勞健保級距表、國定假日清單、基本工資（29,500／196）都是 2026 年資料，**每年需更新**（`LABOR`、`HEALTH`、`HOLIDAYS_2026`、`MIN_MONTH`、`MIN_HOUR`）。
- 未實作：二代健保補充保費、薪資所得扣繳、勞保職災費率（雇主負擔）、多人帳號權限分級。
- 密碼為單一薪資密碼，異動紀錄沒有操作者身分（雲端 meta 只記 `updatedBy` email）。
- Firestore 單一文件上限 1 MiB：`core`（員工＋設定＋異動紀錄）的紀錄上限為 3,000 筆，月份資料各自一份文件。
- 曆年制離職結算的算法（以當年已給天數＋補足少於週年制的差額）有解讀空間，已提醒使用者向律師確認。

## 3. 檔案結構

Repo 只有三個檔案：`index.html`（系統本體）、`README.md`、`HANDOFF.md`。**直接編輯 `index.html` 即可**。前任開發時是拆成多段再拼接，但 repo 只保留拼好的成品，沒有建置流程。

`index.html` 內 `<script>` 依序分區（以 `/* ===== … ===== */` 標示）：

| 區段 | 主要內容 |
|---|---|
| 官方級距 | `LABOR`（勞保含就保，勞工自付）、`HEALTH`（健保本人自付）陣列 |
| 常數／設定 | `HOLIDAYS_2026`、`MIN_MONTH`、`MIN_HOUR`、`DEF_SETTINGS`、`state` |
| 日期工具 | 一律用 **UTC 毫秒**處理 `YYYY-MM-DD`：`pd`、`fd`、`addM`、`ymRange`、`curYM` |
| 儲存 | `blankRec`、`mrec(id,ym)`（取／建月份紀錄）、`peekRec`、`migrateV2`、`load`、`normalizeState` |
| 工資基礎 | `isHourly`、`wageBase`、`hourly`、`daily`、`holidaySet` |
| 出勤日曆 | `DST`（日狀態）、`DKIND`（類型）、`schedDay`／`schedFor`（每週七天排班＋寒暑假時間）、`workedH`、`dayAgg`、`monthLeave` |
| 加班費 | `otPayDay(type,h,hr,hourlyMode)`、`otSummary`（**逐日**分段） |
| 破月 | `employment(e,ym)`：在職日數、比例、勞保投保日數、健保月底在保 |
| 特休 | `annivSegs`、`calGrant`、`periodsFor`、`usageItems`、`leaveStatus`（含遞延、年度終結、遲到抵扣） |
| 遲到早退 | `lateRaw`、`processLate` |
| **計算核心** | `compute(e,ym)`（已確認則回傳 snapshot）、`computeLive(e,ym,r)`：產出 `earnings`、`deducts`、`reviews`、各種明細 |
| 畫面 1–6 | 員工設定、出勤上傳、本月核算、薪資單、特休總覽、薪資紀錄 |
| 打卡解析 | 零依賴 XLSX 讀取（`DecompressionStream`）、`parsePunch`、`derivePunch`、`ingestPunch`、`ingestSimple`（CSV） |
| 明細 modal | `openDet(id,kind)`，kind＝`day`／`ot`／`annual`／`late`／`items` |
| 匯出 | 零依賴 XLSX 產生器、`exportExcel`、`exportWord`（HTML-as-.doc）、`exportYear` |
| 密碼保護 | PBKDF2（250,000 次）＋AES-GCM；`save()` 在此定義（加密寫入＋觸發雲端上傳） |
| 異動紀錄／審核 | `addLog`、`empDiff`、`setReview`、`approveAll`、`reviewBlock` |
| 自訂薪資項目 | 員工固定加減項、本月加減項 |
| 雲端同步 | `FB_CONFIG`、`cloudInit`、`cloudSignIn`、`cloudConnect`、`cloudPull`、`cloudPush`、`cloudWatch` |
| boot | `bootUI()`；`load()` 回傳 `'locked'` 時顯示解鎖畫面；最後呼叫 `cloudInit()` |

## 4. 資料模型（`state`）

```js
state = {
  version: 3,
  settings: { hourlyHolidayOff:true,  // 依勞動契約：計時人員國定假日不排班、不給薪
              typhoonDates:'YYYY-MM-DD 說明\n…', typhoonPay:'unpaid'|'paid'（預設不給薪）, typhoonExtra:'0'|'0.5'|'1', absUnit:0|30|60, leaveDefault:'cal', prorateBase:'cal'|'30', calRound, holidays:'YYYY-MM-DD 名稱\n…',
              seasons:{summerStart,summerEnd,winterStart,winterEnd} },
  employees: [{ id, name, role, empNo, payType:'monthly'|'hourly', base, rate, ptRatio,
    hourBasis:'punch'|'sched', hourRound, brkMin, brkAfter, summer, perfect, otFixed,
    wagePerfect, wageSummer, fixedItems:[{name,type:'add'|'ded',amount,wage}],
    laborGrade, labor, healthGrade, healthDeps, health, meal, pensionWage, pensionSelf, insAuto,
    hire, leave, leaveSystem:'anniv'|'cal', yearEnd:'pay'|'defer', priorUsed, priorAsOf,
    sickPolicy:'prorate'|'none', voidPersonal, lateePolicy:'annualOffset'|'both'|'voidPerfect'|'deduct',  // 預設 annualOffset＋lateFallback 'both'
    lateGrace, lateUnit, lateFallback:'both'|'deduct'|'void',
    sched:{ tpl:{type,start,end,sStart,sEnd,wStart,wEnd},   // 快速排班範本
            d0..d6:{ type:'work'|'none'|'rest'|'off', start,end, sStart,sEnd, wStart,wEnd, useTpl } } }],  // useTpl＝套用範本（值已複製進該日）
  months: { 'YYYY-MM': { [empId]: {
    att:{sick,menstrual,personal,family,paidLeave,extraHours},   // 單位：小時（手動額外輸入）
    days:[{date,wk,in,out,wh(分),punches,abnormal,kind,status,hours,manual}],  // 應出勤日曆
    otEvents:[{date,type,hours}], annualEvents:[{date,hours}], lateEvents:[{date,late,early}],
    absChoice:{[date]:{type,hours,min}},   // 單日缺勤逾 60 分的處理（事假/病假/特休…/late＝維持遲到早退）
    items:[{name,type,amount,note}], otherBonus, otherDeduct, overrides:{[項目名]:金額},
    reviews:{[key]:{d:'ok'|'no', v:簽章, t}}, confirmed, confirmedAt, snapshot } } },
  log: [{t, action, detail, ym, emp}]
}
```

- 舊格式相容：舊版 `sched.weekday/sat/sun`（`rest` 布林）會由 `schedDay()` 自動轉換；v2 資料（`bhcs_payroll_v2`）由 `migrateV2()` 轉換。
- localStorage key：`bhcs_payroll_v3`（明文）／`bhcs_payroll_v3_enc`（加密）／`bhcs_payroll_cloud`、`bhcs_payroll_cloudmeta`（雲端旗標與同步版本）。
- 注意：GitHub Pages 的所有專案共用 `yenyu-bot.github.io` 同一個 origin，localStorage 互相讀得到，所以才需要密碼加密。

## 5. 已實作的計算規則（含法源）

- **特休 §38**：週年制／曆年制（按年資期間落在該年的天數比例）、遞延（遞延日數優先扣除）、年度終結與離職未休工資（施行細則 §24-1，日薪＝工資基礎÷30）、部分工時按比例。
- **工資基礎**：底薪＋勾選的全勤、暑期津貼、固定加項（「計入工資」）；時薪＝÷240、日薪＝÷30。計時人員以時薪為基礎。
- **加班 §24／§32／§36／§39／§40**：逐日計算；平日延長 4/3、5/3；休息日 4/3、5/3、8/3；國定假日 8 小時內加發一日工資（計時人員為加發時薪×時數）；例假日出勤加倍並警示；延長工時超過 46 小時警示；定額加班費＝max(定額, 法定)。
- **請假（勞工請假規則 §4、§9；性平法 §14、§21）**：病假年度 30 日內半薪、超過不給薪；生理假每年 3 日不併入病假；全勤不得因婚喪公假、家庭照顧假、生理假而扣；病假只能按比例扣全勤（全勤×病假日數÷30）。
- **特休透支**：特休可為負數；`leaveStatus` 期末餘額為負時記入 `res.negatives`，於年度終結當月產生選擇型審核 `annualNeg`（`opts`：`carry` 抵充隔年 → 下一期 `negIn` 扣減；`waive` 送給員工 → 歸零），未選擇不能確認。遲到抵扣預設不透支（`settings.lateOffsetNegative` 可開）。
- **只有整天可預支**：使用項目帶 `full` 旗標（出勤日曆整天特休、單筆 ≥8h 的 annualEvents、priorUsed 為整天；`absChoice` 不滿一天為 false）。非整天特休超過餘額時只扣到 0，差額記入 `res.partialShort[ym]`，`computeLive` 以審核 `annualShort` 改計事假（取消全勤規則照事假）；遲到抵扣一律不可透支（已移除 `lateOffsetNegative` 設定）。
- **離職結算**：離職當月 `net=剩餘(含當月年度終結的負數)+曆年制少於週年制差額`；>0 發「特休未休工資」，<0 以審核 `annualClawback` 列「特休預支扣回」（日薪×超休日數）。離職當月不再出 `annualNeg` 選擇。超休扣回須勞動契約有約定（勞基法 §22 工資全額直接給付、§26 預扣工資之限制，屬可議點）。
- **特休 12 月結算**：使用者的做法是每年 12 月薪資結算特休，所以新員工預設**曆年制**（施行細則 §24 II ②）；曆年制未休工資在 12 月薪資自動產生（審核 `annualPay`）。週年制年度終結在到職週年日，須 30 日內發給（§24-1），特休總覽會提示並提供「全部改為曆年制」。
- **休息日調移**（使用者已於勞動契約約定）：假日清單中名稱含「休息日調移」的日期（`swapSet()`），對**排班中有休息日的員工**改為休息日（`schedFor` 回傳 `swapped:'toRest'`），同週原休息日改為工作日（`'toWork'`），該日若為國定假日即當天放假照給、不另補假；此日期自 `holidaySet()` 排除。2026 預設 `2026-10-09 休息日調移`（取代原「國慶日補假」，舊設定由 `normalizeState`／`swapV1` 轉換）。沒有休息日的兼職人員不調移：國定假日落在其工作日即當天放假。
  - 適用條件（2026-11 修正）：只對「同週休息日剛好落在國定假日」的員工調移（`schedFor` 內 `swapApplies`）；休息日在其他天的員工（如週三休息的兼職）以及國定假日不排班的計時人員（`hourlyHolidayOff`）一律不調移，10/9 照原排班計，不算休息日加班。
- **颱風假**（勞動部「天然災害發生事業單位勞工出勤管理及工資給付要點」，114-09-19 修正）：`settings.typhoonDates` 的日子，沒打卡＝日狀態 `typhoon`、有打卡＝類型 `typhoonWork`，當天遲到早退不計（`lateRaw` 排除）；不算缺勤、不影響全勤。未出勤工資依 `typhoonPay`（使用者確認：勞動部為「宜不扣發」之建議，預設不給薪，月薪扣日薪並審核 `typhoon`；可改照給）；計時人員照給排班時數（審核 `typhoon`）；出勤加給依 `typhoonExtra`（審核 `typhoonExtra`）。缺勤處理與 CSV 假別也可選颱風假。
- **單日缺勤逾 1 小時**（`core7` 區段：`absenceItems`、`openAbs`、`setAbs`）：單日遲到加早退超過 60 分、或整天未打卡（且該日是工作日），匯入後自動跳出「缺勤處理」，逐筆選擇假別；時數依 `settings.absUnit` 進位。選定後該日的遲到早退由 `lateRaw` 排除，改由 `dayAgg` 計入假別時數。未處理的筆數納入 `attend` 審核簽章。
- **遲到早退**：每月寬限；超過寬限的處理**順序**（使用者指定）：① 單日逾 1 小時者先在「缺勤處理」選假別 → ② 其餘分鐘以特休優先抵扣（`annualOffset`，依抵扣單位進位，需審核 `lateOffset`） → ③ 特休不足或沒有特休的部分取消全勤＋按實際分鐘比例扣薪（`lateFallback:'both'`）。舊資料由 `normalizeState`（`latePolicyV3`）一次性轉換並記錄；扣薪依實際分鐘數；計時人員依打卡實際工時計薪時不另扣；以特休抵扣依 §38 須員工申請，列入審核。
- **百宏薪資規則的遲到早退**：`academic` 與 `standard` 自 `SCHOOL_LATE_WAGE_FROM`（2026-12）起用 `both`＝全勤扣減＋按分鐘扣薪，15 分鐘門檻併計一般事假與已核實的休息日未出勤（`lateThresholdMin`，只算門檻、不算扣薪分鐘）；更早月份仍為 `voidPerfect`，只扣全勤且全勤扣減不另審。兩項各有審核 `perfect`（只管遲到早退／事假的扣減，不含病假比例）、`late`，`no`＝照發；`amt`＝主管改填的金額（`reviews[key].amt`，審核列的 `set`；由 `decideAmount` 以計算金額為上限）。`late` 的 `no`／`amt` 綁遲到明細、含足額全勤的工資基礎與本月規則，不因全勤決定改變時薪而失效；薪資單欄位與 `setOv` 改這兩項時由 `editReviewedAmount` 轉成同一筆審核。測試：`tests/school-late-wage.test.cjs`。
- **破月全勤**：自 `PERFECT_PRORATE_FROM`（2026-12）起，全勤＝整月全勤 × `pr.factor`（與底薪同一比例與基準），審核 `perfectPartial`：通過／不採用（發整月）／改扣。之後的遲到、事假、曠職從折算後金額（`perfectFull`）扣，病假每日仍扣整月全勤的 1/30；時薪、日薪以整月全勤（`perfectMonth`）換算，不因在職日數變少。百宏規則仍不支援破月（擋關不變），薪資單提供撤回按鈕，撤回後照員工設定計薪。整月員工與更早月份不變。測試：`tests/perfect-partial-month.test.cjs`。
- **破月**：底薪、津貼、固定加項依在職日數比例；勞保、勞退依投保日數（每月以 30 日計）；健保看月底在保。
- **打卡機檔案格式**（真實檔已驗證）：欄位為「系統編號、員工編號、中文姓名、英文姓名、上班天數、異常天數、上班時數、序號、日期、星期、打卡時間、備註」。每位員工第一列有姓名；每天有一列只有日期，下一列起才是打卡時間；備註 `WH=08H05` 是當日工時，`*WH=` 表示異常。**列出的日期＝排班日**（含未打卡日），未打卡＝列出天數－上班天數。

## 6. 人工審核機制（使用者明確要求）

使用者要求：**所有系統自動更正或補足的內容都必須人工審核**。`computeLive` 內用 `decide(key,…)` 產生審核項目，薪資單上逐項按「通過」或「不採用」；有待審核項目時無法確認薪資單；金額變動（簽章不同）後自動回到待審核。

審核 key：`ot`（依打卡算的加班費）、`otTopUp`（定額補足差額）、`holPay`（計時人員國定假日照給）、`annualPay`（特休未休工資）、`insProrate`、`partial`（破月）、`perfect`（全勤扣發）、`absent`（曠職）、`late`、`lateOffset`（特休抵扣，須員工同意）、`sickUnpaid`、`attend`（出勤資料確認，只能「確認無誤」）。

**新增任何自動調整金額的邏輯時，務必也加上 `decide()` 審核項目。**

## 7. 安全與雲端

- **密碼**：PBKDF2-SHA256 250k ＋ AES-GCM 256。本機與備份檔都加密；閒置 15 分鐘自動鎖定；忘記密碼無法復原。
- **雲端（Firestore 只存密文）**：
  - collection `payroll`：`meta` 存 `{rev, salt, parts[], updatedBy, updatedAt}`；`core` 與各 `m_YYYY-MM` 存 `{ct, iv}`。
  - 2026-12-10 起分片在加密前先壓縮：明文為 4 位元組 `BHZ1` 加 gzip 內容；舊的未壓縮分片（以 `{` 開頭的 JSON）仍可讀。文件形狀仍是 `{ct, iv}`，本機資料、薪資快照與月結封存格式不變。讀寫請一律走 `encCloudPart`／`decCloudPart`，不要直接用 `encStr`／`decStr` 處理雲端分片。瀏覽器沒有 `CompressionStream` 時照舊格式上傳。回歸測試：`tests/cloud-compress-browser.py`。
  - 上傳用 `runTransaction`：比對 `meta.rev` 與本機 `cloud.rev`，不同就判定為衝突，停止上傳並顯示橘色提示，由使用者選擇「載入雲端版本」或「以本機覆蓋雲端」。
  - `onSnapshot(meta)` 偵測其他電腦更新；修改後 2 秒 debounce 自動上傳；變更密碼時以新 salt 重傳全部資料。
- **Firestore 規則**（使用者已發布，email 由使用者填）：

```
match /payroll/{document=**} { allow read, write: if request.auth != null
  && request.auth.token.email_verified == true && request.auth.token.email in ['…']; }
match /{document=**} { allow read, write: if false; }
```

- `FB_CONFIG` 寫在 `index.html` 裡，這是正常做法（Firebase web config 非機密），安全由規則把關。**不要**加入服務帳戶金鑰。

## 8. 開發與測試慣例

- 每次修改用 headless Chrome（Playwright）實際跑：匯入真實打卡檔、計算金額並手算比對、截圖檢查版面，確認沒有 JS 錯誤後才推送。
- 雲端功能測試時，以 `window.FB_BASE` 指向本機 mock 的 Firebase 模組（同名 API：initializeApp、getAuth、onAuthStateChanged、signInWithPopup、GoogleAuthProvider、signOut、getFirestore、doc、getDoc、runTransaction、onSnapshot、serverTimestamp）。
- commit 訊息用中文，條列改了什麼；直接 push `main`（GitHub Pages 自動部署）。

## 9. 使用者偏好（請遵守）

- 溝通直接、精簡，不要冗長；希望你直接動手做，不要每一步都問。
- **結論必須用真實資料驗證**，不要編造答案或解釋；查不到就說查不到。
- 法律判斷尊重專業（使用者有委任律師處理一件勞動訴訟）：系統提供計算與法條依據，有解讀空間的地方標示出來，交由律師判斷，不要自行下定論。
- 系統自動調整的金額一律交由使用者審核（見第 6 節）。

## 10. 版本歷程（main）

1. 初始版本 v3.1：分月儲存、逐日加班、特休週年／曆年、病假全勤合規、離職與年度終結特休工資、破月勞健保、v2 資料遷移
2. 寒暑假班表與例假日判定
3. 人工審核、薪資紀錄、異動紀錄、密碼加密
4. 每週七天彈性排班、計時工時輸入、特休抵扣遲到、自訂薪資項目（並修正計時員工表單未切換的 bug）
5. 雲端同步（Firebase，端對端加密）
15. 特休允許透支，年底選擇抵充隔年或送給員工
17. 修正：休息日調移不再套用到休息日不在國定假日的員工與計時人員
16. 只有整天請特休可預支；不滿一天超過餘額改事假（審核）；離職當月結算：未休發現金、超休扣回（審核）
14. 計時人員國定假日不排班（依勞動契約，`settings.hourlyHolidayOff`，計算時於 `dayAgg` 排除，可隨時切換；出勤仍依 §39 加倍）
13. 計時人員薪資單列出時數：各項目「時數 × 時薪」（`hourDetail`）、出勤摘要「計時工時」（`hoursTotal`），Word 同步
12. 休息日調移（10/9 休息日、10/10 國慶日放假，依勞動契約）
11. 薪資單「出勤摘要」：出勤、缺勤狀況、事假、病假、特休（本月，含遲到抵扣）、特休剩餘（`attSum`／`attPlain`，Word 與 Excel 同步）
10. 颱風假（天災停止上班）：不算缺勤、不扣全勤、工資照給／不給薪、出勤加給可設定
9. 遲到早退順序：特休優先抵扣 → 不足再取消全勤＋扣薪
8. 遲到早退逾寬限：預設取消全勤＋按分鐘扣薪
7. 特休 12 月結算（預設曆年制）、單日缺勤逾 1 小時跳出假別選擇、休息日／例假日未打卡不列為缺勤
6. 快速排班：排班表最上方「快速」列，勾選的日子套用（`applyTpl()`），未勾選手動輸入

### 學科班休息日遲到／早退
- 以該月已套用的全時學科班方案、非寒暑假、員工排班及有效打卡比對休息日差額。目前限定非假日的固定週六，以及已有行事曆證據、方案明列的調移休息日；不猜測臨時班。已確認鎖定的薪資單不重算。
- 於出勤日曆可看到自動判斷結果。薪資單「核對休息日加班遲到／早退」逐日確認原因，不可用全部通過。核實個人未出勤才比照一般事假處理全勤，不重扣正常工資、不新增一般事假時數、不沖抵特休。同日原手動遲到資料保留供查核，不重複採計。受保護或有給薪的假別與加班費仍需另核對。
- 不變更休息日定額給付公式。實際計薪工時不能以排班取代；打卡缺工時或採排班基礎時須先核實填入。排班、工時或核對依據變更會使當日審核失效。
- 薪資單的「百宏薪資規則」已明列「方式二｜按約定 15 小時比例減發」。這是另行逐員工／薪資月啟用的未預設條款，與全勤分開，不能對未有書面約定的人員套用或回溯。填寫雙方已有的書面約定與生效日後，只以生效日起已核實的個人未出勤分鐘，按該員工本月原定休息日定額加班費 ÷ 5 個週六 ÷ 每次 3 小時比例試算，不納入拆出的津貼，不以 4,000 元替代 0 或無適用定額，分母不因實際有 4 或 5 個週六而變動；分鐘先合計、再一次四捨五入整元，並獨立保留法定正常工資基準計算加班底線。預覽及個別審核完成後只減學期休息日定額，最後以整元核算且不得低於實際法定加班費向上到整元的金額。其他加班、底薪、特休、寒暑期津貼不連動；1、2 月含寒假須拆分津貼的月份停用減發。

### 約定休息日請假（學科班，人工結算）
- 勞動部勞動條 2 字第 1070130381 號函：保留休息日正常工資，實際延長工時與約定出勤未工作的請假區段分開核算。具半薪資格的普通病假不得只忽略該時段；需計該區段適用的半薪。
- 已標示為約定休息日的日期，若發現逐日請假、缺勤所選假別、或有日期的特休紀錄，保留來源，排除於正常工時假別扣薪的草稿計算，且同月不套定額減發；薪資單禁止確認及正式輸出。需另行核算，不可改作平日事假，也不是可忽略警告。沒有日期的月合計無法辨識對應哪個班次，請保留逐日來源。
- 有打卡差額但尚未有假別紀錄時，逐日請選「涉及請假，休息日給薪及全勤須另核」；非請假的調班等情形才可選「不列全勤」。舊版差額審核必須重審。單憑缺卡不推定有請假。
- 驗收案例：時薪 200 元、四個 3 小時班次加第五次工作 2 小時，實做共 14 小時、依級距 4,000 元；第五次第三小時如具普通病假半薪資格，增加 166.67 元（整元向上合計 4,167 元）。本版不自動計入，必須明確阻擋正式結算，而不是以 4,000 元正式出單。

- 薪資單「加班費」註記比較當月同一休息日範圍的定額與法定底線，明列高於、等於（就此加班費足額）或不足須補；其他加班分開。缺少核對依據、休息日請假或出勤資料未核清時，不顯示足額。逐日按前 2 小時 4/3、第 3–8 小時 5/3、第 9–12 小時 8/3 計算，僅是金額核對，不代表工時或其他條件合規。

## 2026-11-25：計時排班制的國定假日逐日核對

- 預設的「2026 計時排班制」不會把全域日期與每週樣板組合成實際有薪義務。在「本月核算 → 應出勤日曆」的候選假日逐筆核對未排班、原班／補假照給、實際國定假日出勤，或非本人適用假日。例外不存在時可新增實際日期，再以原班表／個別補假或出勤依據決定，不可用樣板補打卡。
- 待核對列不列工時或付薪，不可確認或正式輸出；核實的照給與實際出勤按實際時數及法定標準，重複手動加班禁止確認。確認後凍結原快照，匯入不會覆蓋已核對的假日列。
- 本次只修正 2026 入口；2027 的既有固定班表及逐人日曆驗證保留，不可用固定班表標成已支援不規則輪班。合成測試不等於核定真實員工的出勤或薪資。

## 2026-11-25：11/28 地方選舉暨公投日

- 薪資系統預設 2026-11-28 放假，單獨處理，不套全域國定假日清單、不調移或補假。月薪原正常工資保留；時薪逐日核對原班（無原排班且無出勤不另計）。
- 實際出勤需先核對：原工作日有投票權且同意出勤，按實際出勤時段加給且不得妨礙投票；原休息日出勤按 §24 級距；例假日不由一般流程核定。不要把該日的出勤重複填進手動加班。已確認快照不重算。
- 官方依據：https://www.mol.gov.tw/1607/1632/1633/100094/post


請假 Firebase 僅限經授權後使用 [受保護的部署入口](leave-backend/DEPLOY.md) 逐項發布至 bhcs-leave；不要套用到教室日誌或薪資專案，勿繞過防呆。
