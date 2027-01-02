# 百宏請假入口：上線前檢查

這是薪資系統的請假模組，不另存一套薪資。版本庫只含 Firebase Web App 公開設定，不含正式會員、個資、附件、部署憑證或 Functions 的本機環境檔。沒有設定時，正式薪資不應受影響，主管模組會顯示尚未啟用。

## 部署入口（限 bhcs-leave）

本 repo 的規則最後為全部拒絕；若覆蓋其他專案規則，可能使教室日誌無法讀寫。以下命令是經授權後才可執行的發布入口，**不是本次修正的部署指示**。腳本只允許已明定的 `bhcs-leave`，不改動 CLI 本機預設、不建立別名、不隱含發布規則。先核對 Firebase Console 的目標專案與部屬範圍；如前後端須同時發布，須在核准的維護窗口中依版本相容性協調。

```sh
# 只發布 Hosting，完全不發布規則、索引或 Functions
bash leave-backend/deploy.sh hosting bhcs-leave
# 只發布 Firestore 規則與索引，需規則發布明確授權
bash leave-backend/deploy.sh rules bhcs-leave
# 只發布 journal-auth Functions codebase，需明確授權
bash leave-backend/deploy.sh functions bhcs-leave
```

不要使用可任意指定專案的原始 Firebase CLI 發布指令。若腳本拒絕別名或配置檔，停止發布，不要繞過或自行改設定。

## 權限與環境

1. 建立一個**獨立的 Firebase 專案**作為請假服務；絕不能用這套 Firestore 規則覆蓋現行薪資專案的規則。先用測試帳號、合成資料跑一輪。
2. 開設 Firestore、Firebase Hosting、Google Auth，登記主管薪資頁及員工入口網域。員工 Hosting 與薪資 GitHub Pages 必須是不同來源，避免共享瀏覽器端資料。方案不新增 Storage 公開下載網址。
3. `leave-public/config.mjs` 隨 GitHub Pages 與獨立 Firebase Hosting 提供**請假專案的公開 Web App 設定**與兩個正式來源。正式入口使用教室日誌既有公開 Web App 設定；功能部署參數另存本機 `leave-functions/.env.bhcs-leave`，不可加入版本庫。可發布 Web App 公開識別設定，不可加入 service account、私鑰、薪資密碼或個資。主管端 URL 是原薪資頁的「請假登記 → 開啟主管審核」。員工端只發布 `leave-public/` 到獨立 Hosting。
4. 有明確發布授權且已核對 Firebase Console 專案 ID 為 **bhcs-leave** 時，才使用下方受保護腳本；不沿用 CLI 的選定專案，也不手填其他專案。索引就緒後才開放使用。
5. Firebase Auth 中取得已驗證的 Google 帳戶 UID，由授權部署管理者建 `leaveMembers/{uid}`；**自動登入不等於有權限**。主管資料為 `{role:"manager",active:true}`；員工資料與教室身分的雙向核對按 [教室日誌登入橋接](JOURNAL-SSO.md) 設定。不接受員工自行輸入配對值。首次姓名核對只能用由管理者核實的教室日誌姓名。離職或失去角色時由管理者撤銷或停用會員。
6. 上線前由公司確認附件的告知、最少蒐集、留存及調閱程序和負責人。此版用 Firestore 私有資料，並非端到端加密；雲端專案管理員屬受控特權。不要保存診斷內容或身分證影本，不要放入薪資備份或 Git。此版照片由管理人員依公司政策透過有權管道刪除；沒有自動清除。需定義看得見的保留期限和異常處理，再開給真實員工。

## 第一版行為

- 一張單同一天，支援整班或部分時段。從手機直接拍照或選相簿，一張照片，可提交時一起上傳或稍後補；重編碼 JPEG 去除原本中繼資料，大小最多 650 KB。檔案存於獨立權限集合，非公用 URL。員工只能查自己的假單與證明（不能看他人或薪資）；主管核對證明後核准、要求補件或不核准；兩入口不得共用來源。主管在已加密、解鎖的薪資畫面仍需另外用主管 Google 帳號登入。
- 已核准、一般出勤日且無衝突的 **月薪整班**請假，可使用既有登記途徑填入開放月份。核准是假單狀態；即使入帳失敗仍會保留「已核准，待登記」，可重試。保留假單 ID 作為不可重複登記依據，刪除舊考勤紀錄不能使假單自動再登記。
- 兼職、部分時段、已有打卡／請假、已核定月份或其他班表衝突，先比對原班表與打卡，不可讓系統覆蓋或重算。主管人工處理後才標記「已人工處理」。員工不填寫薪資、照片不上薪資帳本。
- 試行只由一位實際負責薪資的主管操作，入帳前核對原薪資雲端是否已同步，待寫入本機薪資與儲存確認後再依原流程同步。兩個不同資料服務不是一個分散式交易；跨裝置同時批次審核未開放，不應以此功能代替薪資備份或對帳。

## 驗證

- `node --test tests/*.test.cjs`
- 開發依賴：在獨立測試目錄安裝相容的 `firebase@10.12.2`、`@firebase/rules-unit-testing@3.0.3`、`firebase-tools@13.35.1`（和 Java）。由 repo 跑 `NODE_PATH=<測試目錄>/node_modules firebase emulators:exec --only firestore --project demo-bhcs-leave 'node tests/leave-backend/permissions.cjs'`。
- 上線前須要在 Android/iPhone 真機用合成證明測登入、拍照、選相簿、文字清晰、補件、撤回；用兩個員工與一個主管帳號重測互相隔離，確認鎖定後擦除畫面。兩個裝置測離職停權、重試和雲端同步衝突。先不使用真實個資。

### 正式串接啟用條件

- 首次姓名核對：管理者先確認正式員工的教室日誌身分和真實姓名。請假會員的 `label` 使用核對過的姓名、`employeeId` 填該會員自己的請假 Auth UID、`payrollMatch` 設 `journalName`、`formalPayroll` 設為布林 `true`。員工不能自填姓名或選工號。主管在薪資核准假單時，若薪資名冊只找到一個相同姓名，且其內部員工 ID 唯一、未綁給別人，系統才顯示姓名及已填的職稱。打卡用員工編號與此無關，可留空。確認後與第一筆考勤一起寫入加密薪資資料。取消、同名、缺失、衝突或帶入失敗都不寫入綁定。已綁定者不再用姓名，內部 ID 不存在、重複或另有綁定才停止，轉人工核對。另保留已核對的直接工號模式 `empNo`。
- 不改標既有試用假單，也不將試用假單帶入正式薪資。正式假單新增時由 `submitFormalLeave` 依已驗證的員工會員資料寫入 `scope=production`；正式薪資再次拒絕無標記、測試工號或無法唯一對應的紀錄。更新正式審核畫面前，先部署並等兩組 scope 索引就緒。
- 正式假單核准後，不等於薪資付款。只自動登記月薪整班、已知班表、無既有紀錄且當月未鎖的資料。部分時段、計時、擋到打卡或未確認班表保留手動核對，不覆蓋原始紀錄。薪資確認前由主管核對差異；不為驗收建立或匯入任何真實扣薪。
- 真實證明照片啟用前，須由百宏確認可查閱人、留存檢視、爭議保留及清除流程；試用照片不移轉。正式員工的 `formalProofOnline` 預設關閉，規則會拒絕照片上傳及線上補件，須從櫃台核對；核准政策後才由管理者針對已核對員工啟用。現有正式薪資和教室日誌不得重設，也不變更其 Firebase 設定。動態同日提醒的後端尚未啟用，未啟用時照櫃台登記冊核對。


### 正式假單防重送（候選版，尚未部署）

- 正式申請以 `submitFormalLeave` 為唯一寫入入口。Firestore 規則拒絕舊版直接新增正式單，試用帳號的直接新增及既有假單的查閱、核准、撤回、補件與結案不變。正式員工以已驗證的請假會員帳號識別，不依使用者自填姓名或工號。各日先查原有正式單，並以伺服器私有的日期文件讓重疊的提交互斥；多日和附件同一交易。不需要遷移、回填或更動既有假單。其他員工同日的名額提醒不變。
- 正式專案必須另外授權部署。先由維運人員檢查既有 owner/date 索引，為新函式核准專用寫入身分 `leave-submit-runtime` 和執行所需 Firestore 權限，不提升登入橋接的讀取身分權限。先在獨立測試環境核對密集重送、跨月、隔離、舊分頁、安全規則與附件；正式發布需協調函式、規則和員工 Hosting 同一維護窗口，避免舊分頁仍走已停用的寫入路徑。不更新其他 Firebase 專案、正式資料或設定。
- 額外測試：在隔離測試目錄安裝上述 Firebase SDK、rules-unit-testing，另安裝與函式一致的 `firebase-admin@13.7.0`。本機 Firestore Emulator 必須只在 loopback，使用 `demo-bhcs-leave`。執行 `NODE_PATH=<測試目錄>/node_modules firebase emulators:exec --only firestore --project demo-bhcs-leave 'node tests/leave-backend/formal-request-emulator.cjs --baseline && node tests/leave-backend/formal-request-emulator.cjs'`。預期基底 4 張假單／實際薪資帶入 2 筆，修正後 2 張／2 筆。基底模式會從 Git 取 `b0625eb` 的規則及薪資原始碼，故本機需含該 commit。

## 事由、代理人、交接與 2027 年產育假別（2027-01-02 已發布函式與 Hosting）

- 正式假單多了三個選填欄位：`reason`（200 字內）、`deputy`（40 字內）、`handover`（400 字內）。生理假不收事由。新增假別 `prenatal`（產檢假）、`paternity`（陪產檢及陪產假）、`maternity`（產假／流產假）、`parentalCare`（育兒假）。
- **發布順序：先 functions，再 hosting。** 舊函式會略過新欄位、拒絕新假別；新函式接受舊頁面，所以先換函式不會中斷。Firestore 規則與索引不必更動。
- 薪資帳：產檢、陪產以「婚喪公假」（照給、不扣全勤）帶入；產假與育兒假要看年資與日曆，由主管人工登記後按「已人工處理」。

## 手機待審假單頁（2027-01）

- `leave-review.html` 放在薪資的 GitHub Pages，LINE 假單通知的連結開到這裡。用主管 Google 帳號登入後，列出所有月份的待審與待補證明假單，可以核准、不核准或要求補證明。不讀也不寫薪資；帶入考勤仍在薪資系統做。
- 網址固定，不帶姓名、假別或假單編號。權限由 Firestore 規則判斷，打開網址不會核准任何假單。
- 查詢只用 `scope`、`status` 兩個等於條件，不需要新增索引。

## 發布函式時的注意事項

- `deploy.sh functions` 會發布整個 codebase，包含還沒啟用的 `checkLeaveDates`。2027-01-02 發布後已移除這支函式；之後發布函式，也要移除它，或先決定啟用。
