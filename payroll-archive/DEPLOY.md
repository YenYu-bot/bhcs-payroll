# Firebase 月結封存｜發布與管理員查核

正式設定使用薪資專案 `bhcs-payroll` 的預設私有 bucket `gs://bhcs-payroll.firebasestorage.app`。只使用 `payroll-month-archives/v1/YYYY-MM/<SHA-256>.json`。其他專案（教室日誌、請假）以及正式的 Firestore 規則、計費與資料不屬於本次修改。

「立即同步」先跑原有 Firestore 工作帳冊同步，成功後才獨立檢查並封存全員已確認的當月薪資。背景同步、唯讀查驗、版本衝突或未全員確認不會新增封存。封存不會改寫工作帳冊。薪資紀錄裡的本機下載只寫入當前裝置，不會上傳。月結檔包含該月確認的薪資與考勤快照及相關異動紀錄；不含原始打卡 XLSX、請假證明與原因、員工主檔設定或其他月份。原始考勤檔需另存。

同瀏覽器協調同月封存；不同裝置同時封存仍可能出現重複版本，不會覆寫既有檔。同份資料在目前密碼可解密的情況下會去重。舊封存不隨密碼更新重加密，須用當時的密碼解密驗證。請把下載檔及其密碼分開妥善保管。

## 隔離驗收

先安裝 Node.js、Java、Firebase CLI、`firebase` 和 `@firebase/rules-unit-testing`。從 repo 根目錄用一行執行（只用本機 demo 專案及合成帳號，不需登入 Firebase）：

```sh
firebase emulators:exec --only storage --project demo-bhcs-payroll-archive --config firebase.archive.test.json 'node tests/payroll-archive/rules.cjs'
```

另跑 `node tests/month-archive-cloud.test.cjs`、`node tests/month-archive-preflight.test.cjs`、`node tests/month-archive-smoke.test.cjs`。Storage Emulator 只能驗證隔離環境的規則、SDK 與加密往返，不能驗證正式 IAM、正式規則發布狀態、正式保留設定或正式下載權杖。參考 [Firebase Storage Emulator](https://firebase.google.com/docs/emulator-suite/connect_storage)。

## 正式環境唯讀查核（只由獲授權的主管操作，不在草稿 PR 內執行）

1. 在 Firebase Console 確認是 **bhcs-payroll** 的 Storage、方案、bucket、使用量與位置，不要選教室日誌或請假專案。在 Storage → Rules 核對有效版本、發布時間、實際 bucket、僅兩個核准且已驗證的 Google 帳號、有效年月及檔名、限定 `list/get/create`，且沒有其他重疊的廣放行規則。私人白名單不入 repo、不貼到報告。Rules 的重疊允許會取聯集，底部寫拒絕不會抵銷另一條允許。
2. 在 Google Cloud Console → Cloud Storage → Buckets 核對 Public Access Prevention、Uniform bucket-level access、儲存空間及繼承的 IAM、CORS（GET 只允許 `https://yenyu-bot.github.io`），並讀取當下的 BillingInfo、bucket resource、bucket IAM policy 的 JSON。將它們和 Firebase Console 上顯示已發布的規則保存到權限受限的目錄，不提交原檔或私人資料。執行：
   ```sh
   node payroll-archive/preflight.cjs <billing.json> <bucket.json> <iam.json> <active-storage.rules>
   ```
   預檢不連雲、不改設定，保守地將規則快照與包含 bucket 限制和全域拒絕的模板比對，只容許替換白名單及排版差異（空行、行首尾空白與獨立註解）；規則中有額外允許（包含限期 smoke 例外）或不同寫法時會拒絕，須另行檢閱該差異，不能以刪掉檢查來放行。PASS 也不代表檔案確實取自已發布的正式版本。不能從一般 Firebase 規則推論管理者 IAM 不可刪除。
3. 使用 [Firebase Rules Playground](https://firebase.google.com/docs/rules/simulator) 做唯讀、合成路徑的規則試算（不是實際存取），或在**已核准的專用測試路徑**按下述方法，用授權、登出、非名單及未驗證的測試身分核對；正式帳冊不使用假資料。非名單測試身分不可臨時加進正式白名單。
4. 確認 GitHub Pages 的部署記錄所指 commit；從正式網址以不使用快取的方式抓 `index.html` 和 `payroll-archive/config.mjs`、`storage.mjs`，與該 commit 同路徑的原檔逐位元組或 SHA-256 比對。部署網址沒變，不表示前端已換版。依 [GitHub Pages 部署文件](https://docs.github.com/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) 核對實際發布來源。

## 下載權杖與合成驗收頁

封存程式只用登入後的 SDK `getBytes`，不呼叫 `getDownloadURL`，不產生或顯示分享連結。這不表示 Storage 物件沒有權杖：本地 Storage Emulator 的 Web SDK 合成上傳可看到系統自動提供的權杖；正式服務的行為須由主管以隔離合成物件另驗。Firebase 的權杖下載網址長期有效、可撤銷；取得該完整網址的人可能不需要同一組登入權限就能取得加密檔，仍需要原密碼才能解密。禁止分享、記錄、截圖或匯出 token 本身。參考 [Firebase 下載方式](https://firebase.google.com/docs/storage/web/download-files)及 [Firebase 可撤銷下載權杖說明](https://firebase.google.com/docs/reference/cpp/class/firebase/storage/storage-reference)。

`archive-test/` 保留 `noindex,nofollow`。它只讀寫 `payroll-archive-smoke/v1/<自己 UID>/example-v{1,2}.json` 合成物件，不讀正式封存、Firestore 或帳冊。前提是主管仍有另外核准的限期 smoke 路徑權限；過期時不要為了草稿 PR 延長正式權限。新檢查只顯示「有／未檢出／未能查核」，不顯示權杖值或網址。若須複核，在 Firebase Console → Storage → Files 選合成物件，查下載權杖是否存在；若出現外流風險，由已授權管理員在同一物件的 Access token / Download URL 區使用「撤銷」功能使舊連結失效，之後重新確認。介面缺少撤銷選項時，停止操作，請管理員依官方支援核對；勿對正式檔移除整組 metadata。撤銷不能收回已下載的複本。

## 六年以上保存及誤刪復原

- **保留政策**：在 Google Cloud Console bucket 的 Protection 或 Bucket details 核對 retention period、effective time、lock 狀態。在〔未鎖定〕政策下，可由有權限者縮短或移除，不能宣稱不可變更。以本系統的六年目標核對從物件建立起至少 2,192 日（189,388,800 秒，涵蓋閏日），並另外檢查任何 Delete lifecycle 規則是否提早刪除。只有管理員作獨立決策，且評估成本、設定影響與復原演練後，才可調整政策。**不要啟用不可逆 Bucket Lock。** 參考 [Bucket retention policy](https://cloud.google.com/storage/docs/using-bucket-lock)。
- **虛刪除（Soft delete）**：在 Protection 查看是否啟用及天數。它是誤刪後短期復原的窗口，不是六年保留。另查 **物件版本控管（Object Versioning）** 是否啟用、舊 generation 是否受 lifecycle 刪除規則管理。版本控管不取代跨帳戶／位置的備份，且不保護整個 bucket 被刪。可用下列唯讀指令看 Protection 欄位，以 Console 或原始 bucket JSON 確認值：
  ```sh
  gcloud storage buckets describe gs://bhcs-payroll.firebasestorage.app --format=json
  ```
- **演練復原**：在隔離 bucket 以合成檔測。管理員於 Google Cloud Console 的 Storage → bucket Objects 顯示 soft-deleted objects，依路徑、generation、時間找對版本，確認同名 live object 不會被誤覆蓋後使用 Restore；有同名檔時先保留現有檔，改用隔離位置演練。若是 Object Versioning 的 noncurrent generation，顯示所有版本、核對 generation，先複製到不同的隔離路徑。恢復後檢查 SHA-256、用原密碼解密並對照原本確認快照，不覆蓋薪資帳冊。整個 bucket 誤刪的復原流程和權限不同，依 Google 官方步驟先復原 bucket，再確認物件是否已恢復。參考 [虛刪除物件復原](https://cloud.google.com/storage/docs/use-soft-deleted-objects)及[物件版本與復原](https://cloud.google.com/storage/docs/using-versioned-objects)。
- 無法確認上述政策、未經復原演練或遺失當時密碼，就不能承諾六年後讀得回。每月另留加密封存及原始考勤憑證，密碼另存，並定期拿合成資料演練取回。

## 前端載入與待決項目

- 薪資頁固定使用 Firebase Web SDK 10.12.2 的 CDN 來源；移除執行時的 SDK 測試來源覆寫。瀏覽器測試在 Playwright 攔截這些固定 URL，正式碼沒有測試開關。CSP 限制腳本來源及 Firebase 連線目的地，保留 [Firebase Auth 彈窗所需的 Google API loader](https://firebase.google.com/docs/web/environments-js-sdk#content_security_policy_and_trusted_types)。既有頁面有內嵌腳本及事件屬性，目前仍允許 inline；這不是完整的 XSS 防護，也不等於 SDK 檔案完整性驗證。將 SDK 隨版發布並導入鎖版、完整性檢查及更新程序另行評估，本次不混入 SDK 升級。Google 正式登入與正式同步須由主管在部署後確認。
- 不改先前版本的 SHA-256 命名。跨裝置同時寫入的去重若要做到原子，需要兩端共享但不外洩薪資內容的識別及更新策略；以金鑰產生內容指紋也無法讓不同密碼版本自然去重，且不直接替代下載檔案的免解密校驗。本次保留已確認版本與現有讀回檢查。
- 雲端檔仍逐份讀取、校驗後下載；若瀏覽器擋連續下載，請等前一份完成後單獨點下一份。這輪不引入批次下載或暫存明文。
