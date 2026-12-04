# v0.1.8 加密資料中繼修正與驗收

以公開提交 `c2ac17a` 為基準，在 `fix/encrypted-relay-v0.1.8` 實作。v0.1.7 已修正身分和握手，但使用者仍重現「找到對手，資料連線失敗」，證明 WebRTC／免費 TURN 這條資料路徑未解決。

## 改動

- 預設改為 Nostr 上的加密 WebSocket 資料傳輸。既有房間、佈陣、host 驗證、動作 ID、技能承諾／揭露及局內結算 API 保留，不要求玩家建立服務帳號。
- 使用 nostr-tools 的 Nostr 簽章及 NIP-44，加上房間 HMAC 證明。中繼看到的是加密事件和路由中繼資料；未揭露技能仍只存在各玩家的分頁中。
- 支援分片、收件確認、重試、訊息順序與去重；舊房間 nonce／舊狀態事件不重播到新房間。提供 NIP-42 中繼驗證、自動重新連線及收件失敗提示。
- 身分私鑰由瀏覽器隨機產生，存於該分頁 sessionStorage 供重整恢復；新分頁有新身分，沒有寫進設定或 GitHub。對手的已確認技能與棋步仍依既有 session 恢復。
- 遠端公開棋盤先驗證數字／兵種／座標型別；數值讀共用規則。士氣上限仍為 100，沒有調整兵種、技能或戰鬥規則。
- 協定更新為 `fc-rules-4`、腳本版本更新至 v0.1.8。保留可明確選擇的舊 WebRTC 模式，正式預設不使用公開測試 TURN，也不開通付費服務。

## 驗收範圍

Node 的本地 Nostr／WebSocket 測試包含：大 payload 實際分片與重排、丟掉封包後重送、重複封包只交付一次、錯誤簽章、合法簽章但錯誤房間證明、第三方無法解密給另一人的訊息、重進房後舊 leave 事件不切斷新連線，以及 NIP-42 challenge 驗證。

瀏覽器使用正式傳輸程式和實際加密事件，僅中繼位址換為受控 loopback。完整局採第一輪接敵、第二輪技能，此後略過佈陣，目的為連線／結算流程驗證，不作兵種平衡結論。24 輪／48 手後，雙方同步為白 42／黑 44，黑方勝；普通戰鬥回歸為 8／11 HP。暗選重整、快速配對、丟包／重複／錯誤簽章、逾時及版本提示均納入；WebRTC 建構次數為 0。

最終完整瀏覽器測試 7 個情境全部通過，頁面錯誤 0；逐項輸出見 `network-browser-v0.1.8.json`。`npm test` 61／61 通過（含不建立 action channel 的大廳退出回歸），`npm run replay:tactical` 三條重播通過，JavaScript 語法與 `git diff --check` 通過。

## 限制

此處能完成真實的本地 WebSocket／Nostr 加密資料傳輸，但外連代理拒絕公開中繼（CONNECT 403），所以**未做真人／雙瀏覽器跨網路線上驗收**。公開免費中繼可能限流、拒絕或中斷，不能保證服務當下可用；不把本地結果冒充網際網路實測。測試沒有修改或繞過 Chrome 的非代理 UDP 政策。

發布後雙方必須更新 v0.1.8，舊 v0.1.7 房間不互通。選取的是新的 WebSocket 路徑，已不再要求使用者排查 TURN 帳號或 NAT 穿透。

修改檔案：`relay-room.mjs`、`online.mjs`、`online-config.js`、`game.js`、`rules.js`、`index.html`、`package.json`／lock、crypto vendor／授權與建置腳本、網路單元及瀏覽器測試、README／CHANGELOG／測試說明。可重跑命令見 [NETWORK_TESTING.md](../docs/NETWORK_TESTING.md)。
