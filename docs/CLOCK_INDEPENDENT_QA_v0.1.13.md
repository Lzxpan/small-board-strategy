# v0.1.13：取消跨設備時鐘門檻

2026-12-05。基準為已發布v0.1.12、ae4ee2c882e5d64ce6ac3e5a9b12a7f138431eb6；工作分支fix/clock-independent-v0.1.13。依使用者常設授權，驗收後提交、合併並部署。既有兩個未提交檔案保持原狀、不納入發布。

## 證據與本次決定

使用者回報房主eb4642ec與加入方f01e899b的同房出席被timestamp-window拒絕，相對差約140秒，且兩端均記錄synchronized。clockOffsetMs只是相對該端設備鐘，不能判定哪端UTC正確。原始HTTP Date／Age沒有保存在舊診斷，新採樣也不能冒充當時回應。

使用者提供的Windows證據路徑無法從本雲端讀取；以上為使用者提供的摘要，不宣稱已獨立核對該JSON。歷史10局及本批0／10公開完整局的紀錄不變。

使用者隨後明確決定：這是回合制，不要再驗跨設備時間。本版據此移除UTC門檻，沒有新增或部署時間服務，也沒有把HTTP Date換成另一個未驗證的日期來源。

## 修改

1. `network-clock.mjs`不再發HEAD或其他校時請求。只以一次本機時間加performance.now提供傳輸時間戳；後續調整系統鐘不影響本頁的經過時間。
2. `relay-room.mjs`移除收件±30秒判斷及訂閱since篩選；created_at仍須符合Nostr整數格式，但本遊戲不以其UTC值接受或拒絕玩家。公開中繼自行施行的發布政策不受遊戲端控制，仍需實連確認。
3. 初次入房、重新上線或換連線nonce時，使用新的隨機挑戰。對方必須用自己的簽章及房間證明回覆，且指向目前這次連線，才加入公開在線名單。錄下的歷史出席無法回答新的挑戰；回覆漏收可重試，不因兩端UTC差拒絕。
4. 保留訊息序號、目標連線nonce、邏輯ID、gameId／round／actionId、規則／變體及技能承諾揭露檢查。舊連線的DATA、leave與已退休nonce不能回滾目前連線。挑戰與ACK的限流／清理均用本機單調時間，不比較兩台設備的時鐘。
5. 快配不再用queuedAt判斷對方過期或決定配對先後。接收的名單已經過在線證明；離線由本機心跳觀測移除，120秒搜尋限制仍由本頁計時器處理。候選排序使用共同的身分字串順序，雙方互相確認機制不變。
6. 房間協定升為2，快配大廳隔離舊版；邀請房收到有房間證明的舊版出席時顯示重新載入提示。遊戲規則仍fc-rules-6／A-fix-D5，兵種、技能、AI與數值不變。新診斷clock事件為not-required、timestampFilter=false，不再聲稱synchronized或回報可能被誤讀的校時offset。

## 修正前後

保留v0.1.12原始來源於驗收包baseline，不切回或覆蓋工作區。

- 舊程式新增兩項回歸皆失敗：仍發HTTP取時；快配在兩端差140秒時把仍在線的對手誤當過期。
- 舊版實際雙Chromium測試：兩端收到相差140秒的HEAD標頭，均標記synchronized，未能握手；加入方記錄timestamp-window，房主的since篩選則可能讓對方出席根本未送入回呼。這是受控重現，不能當成使用者當時的原始標頭證據。v0.1.12已是提醒而非硬關房，因此該測試在50秒觀測期限結束，並非宣稱遊戲自動判敗。
- 修正後+140秒與−140秒邀請房，以及+140秒快速配對：兩端同gameId、雙向聊天、互補選序、空盤後部署白槍D4／黑盾D5、首輪白8／黑11 HP、兩個actionId、雙端公開狀態雜湊一致；重新整理恢復同局。
- 三組差時測試都沒有發HTTP校時請求。另用雙Chromium確認舊房間協定顯示明確重載提示，沒有入局。

## 實際命令與結果

```sh
npm test
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules FANGCUN_INVITE_CASE=clock-independent npm run test:invite-browser -- /tmp/clock-plus-140
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules FANGCUN_INVITE_CASE=clock-independent FANGCUN_INVITE_CLOCK_SKEW_MS=-140000 npm run test:invite-browser -- /tmp/clock-minus-140
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules FANGCUN_INVITE_CASE=quick-clock-independent npm run test:invite-browser -- /tmp/quick-clock-140
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules FANGCUN_INVITE_CASE=old-room-protocol npm run test:invite-browser -- /tmp/old-room
```

`npm test`：107／107通過，無略過。新增覆蓋不取HTTP時間、設備鐘跳動、差時快配、歷史出席不能占位、在線證明漏收後重試、舊DATA／leave重播及舊房間協定分類。保留原有31.2秒真實阻斷、重送去重、暗選、終局與引擎回歸。

`test:online-browser`：7組通過，含24輪完整受控對局、快速配對、暗選重整、防重、找房／握手提醒後恢復、規則版本不相容；pageErrors及warnings均空。90／60秒提醒測試定向縮短測試計時器，不宣稱實際等待90秒。

定向4組瀏覽器驗收通過。使用真實Chromium、兩個獨立瀏覽器身分及私人loopback加密中繼，桌機1366×768及手機375×844；不是兩台實體裝置或小點真人。保存雙端診斷、公開狀態雜湊、首輪數值及遮蔽邀請碼的截圖。

測試過程另外修正兩個驗收腳本問題：重播測試須等雙向入席，而非單端已入席就送資料；快配的routing password本來就是公開gameId，秘密檢查保留真正邀請密碼／私鑰／nonce，不把已公開的gameId誤判為秘密洩露。保留中間失敗紀錄，不計為通過樣本。

## 發布與待驗

執行環境政策仍未允許官網及公開Nostr中繼，沒有更改允許清單或繞過限制。公開雙端同房、聊天室、首輪結算：**NOT VERIFIED**；本批公開完整對戰仍0／10。部署成功與真人實連成功是不同結果。

依使用者授權完成發布後，雙方需關閉舊版頁面、載入v0.1.13，再建立新邀請房或重新快配。舊房間協定不熱換，遊戲規則不變。實際部署SHA及Pages結果以GitHub合併與Actions紀錄為準。
