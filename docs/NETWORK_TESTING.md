# 網路流程測試（v0.1.8）

正式預設改用加密 WebSocket 中繼，無需 WebRTC／TURN。遊戲仍使用原有 host 規則驗證、動作 ID、技能承諾與雙方揭露；傳輸 API 由 `relay-room.mjs` 接上。

## 自動測試

```sh
npm ci
npm test
npm run replay:tactical
```

`npm test` 包含實際本地 WebSocket／Nostr 封包及密碼學測試，涵蓋大訊息分片、丟包重試、去重與順序、錯誤簽章、錯誤房間證明、接收者限定解密、舊房間重播及 NIP-42 中繼驗證。另測遠端狀態的數字型別，避免網路資料進入棋盤 HTML 範本。遊戲數值界線均讀共用規則設定。

## 真實瀏覽器測試

需要 Playwright 與 Chromium；若環境未安裝 Playwright，可另裝開發測試工具：

```sh
npm install --no-save --package-lock=false playwright
CHROMIUM_PATH=/usr/bin/chromium npm run test:online-browser
```

`CHROMIUM_PATH` 指向實際 Chromium 執行檔，預設為 `/usr/bin/chromium`。本次雲端環境已有測試工具，可使用：

```sh
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
```

預設會啟動受控的本地 Nostr 中繼。Chrome 操作正式 HTML、game.js、rules.js、relay-room.mjs 及加密套件，僅把中繼位址改為 loopback。這不是模擬 room，也不建立 WebRTC；不連公開配對大廳、不使用陌生玩家。

涵蓋：

- 相同 Chrome 設定檔雙分頁邀請房，與兩個獨立 context 快速配對。
- 完整 24 輪／48 手、雙擊防重、逐手公開狀態一致；D4 白槍／D5 黑盾結算 8／11 HP。
- 架盾暗選後重整，恢復同一承諾，再和突刺一起揭露、扣費、結算。
- 實際丟掉第一個加密資料事件，重複廣播資料及插入錯誤簽章；不多落棋、不多結算，公開中繼記錄看不到明文技能或私密 salt。
- 確認 WebRTC 建構次數為 0；390px 窄畫面可操作。
- 無對手、找到對手但封包被擋時的不同逾時，以及協定版本不相容。逾時案例加速測試時鐘。

歷史比較可明確選 `FANGCUN_MOCK_ROOMS=1` 跑舊 room 模擬，或 `FANGCUN_REAL_RTC=1` 跑舊 WebRTC 路徑。這兩者都不是目前正式預設。本次受管理 Chrome 的 `disable_non_proxied_udp` 政策未修改；加密 WebSocket 路徑能在同樣政策下完成測試。

## 建置與第三方授權

```sh
npm run build:relay
```

以 `package-lock.json` 鎖定的 nostr-tools／esbuild 建置 `vendor/nostr-crypto.mjs`；簽章和 NIP-44 使用套件實作，授權附於 `vendor/NOSTR-CRYPTO-LICENSES.txt`。公開遊戲是靜態檔，不需 npm 或自架伺服器。開發測試的 `ws` 只用於本地測試中繼。

## 外網仍待驗收

目前環境的外連代理拒絕公開中繼連線，無法從此處驗證那四個外部服務當下是否接受事件。**受控本地的真實 WebSocket／加密傳輸已測；未做真人／雙瀏覽器跨網路線上驗收。** 不以本地測試保證公開中繼可用性。

發布後，兩端須更新到 v0.1.8／`fc-rules-4`，離開舊房再測快速配對和新邀請房。需要核對雙方對局 ID、顏色、各下一手後棋盤與士氣，以及暗選後重整。此路徑不需 TURN，也不會呼叫 TURN 憑證或付費 API。
