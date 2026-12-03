# Firebase 月結封存｜測試候選，預設關閉

按「立即同步」先完成既有 Firestore 帳冊同步，再獨立檢查目前選定計薪月份是否全員核薪確認。只有正式按鈕會進行封存，背景同步、只核對版本、處理衝突不會上傳封存。兩項結果分別顯示；手動下載仍保留。雲端封存以既有加密格式保存，下載沿用「查驗封存檔」，不發分享連結、不覆寫帳冊。原始打卡檔不包含在內。
同一薪資密碼下，以解密後的完整月份證據比對既有檔案，忽略匯出時間與 JSON 鍵順序；資料一樣不重複存。同一瀏覽器會協調同月操作。換密碼後，舊檔仍可保存但不能用新密碼比對，可能新增一份；不同裝置同時操作不保證無重複，均不覆蓋原檔。

## 正式啟用前
- 用 Firebase Console 唯讀核對 **bhcs-payroll** 的 Blaze、實際 Storage bucket、地區、成本與現行規則，不要動 bhcs-system / bhcs-leave。使用專供薪資封存的私有 bucket；確認無 public IAM、未設定早於六年的自動刪除、不發公開下載連結，並檢查 Firebase 物件下載權杖與管理者存取。不能把「一般使用者不可覆寫」當作不可刪除的六年保留；如需要服務端強制留存，先評估治理、復原、成本及鎖定影響，再單獨取得核准。
- 以實際核准帳號產出規則，不提交私人帳號清單。模板只能用於驗收後指定的私有封存 bucket，不要拿它覆蓋其他正式服務規則。維持郵件驗證與白名單。配置 browser GET 的 CORS 僅允許現有站的 origin（不含 path）。用隔離 bucket 先測真實瀏覽器的登入、上傳、列出、下載和跨帳號拒絕。
- 正式配置、規則、計費、bucket ACL/CORS 及上線都不在本候選的核准內。確認上述事項後才填寫 config.mjs 的 bucket 並將 enabled 改成 true；保留原下載、立即同步及還原操作。保護匯出時的薪資密碼，與檔案分開保管；原始打卡檔仍另存。

## 測試
`node tests/month-archive-cloud.test.cjs` 測試讀回、校驗、重送、中斷和同月不同版本。Storage Emulator 只能用 demo 專案與合成 email。將 emulator config 的 `storage.rules` 指向本目錄的模板，`firebase emulators:exec --only storage --project demo-bhcs-payroll-archive --config <測試設定> 'node tests/payroll-archive/rules.cjs'`（需要 firebase 與 @firebase/rules-unit-testing）。

## 上線前查核（唯讀）
從 Google Cloud 管理介面／CLI 讀取既有的 `BillingInfo`、Cloud Storage bucket resource 與 bucket IAM policy JSON，放在受限工作目錄，不提交 repo。執行 `node payroll-archive/preflight.cjs <專用 bucket 名稱> <billing.json> <bucket.json> <iam.json>`。任何擋關都不啟用。此工具不連雲、不會變更設定，也不代表已承諾服務端強制留存或驗證 Firebase rules。之後用合成檔在正式瀏覽器 origin 做一次登入、上傳、同檔重送、查驗下載、其他帳號拒絕測試；不使用正式員工資料、不按覆蓋或重新載入帳冊。Firebase 雲端封存如有問題，只關閉封存功能，原網址、日常同步與本機封存下載維持不變。
