# 網路流程測試

## v0.1.10／A-fix-D5

本版協定fc-rules-6，先驗證版本，再進入選序承諾／揭露及結果確認，最後才開放第一手。主機身分與白黑分開；聊天沿用已驗證的加密room，綁定gameId、seat與訊息ID。新局清除舊選序、棋步、私密意圖與聊天，重新整理則保留本頁本局狀態。

```sh
npm test
npm run test:online-browser
npm run test:afix-browser -- /tmp/fangcun-v0110/afix-browser
npm run test:v0110-browser -- /tmp/fangcun-v0110/browser
npm run compare:opening -- /tmp/fangcun-v0110/opening-comparison.json
```

瀏覽器命令沿用下文的FANGCUN_TEST_NODE_MODULES／Chromium設定。新增腳本用獨立瀏覽器context、真實加密loopback中繼，透過DOM操作完整局；自動選手可用公開規則搜尋，不直接套用棋步。它不是小點／Codex公開實連、跨裝置或真人驗收。正式傳輸沿用公開中繼；跨網路與不同裝置仍待驗，不能以本地測試冒充。

以下為v0.1.9與v0.1.8歷史驗收。


## v0.1.9／A-fix（發布前受控驗收）

協定為 fc-rules-5，隊列及握手均核對 A-fix。規則修序會改對局語義，因此不恢復舊 fc-rules-4 對局，也不在網路模式建立 S-stack、D5、No75。技能承諾綁定協定、變體、gameId、輪次、玩家及 actionId；新一輪的私密技能不會進入公開快照或診斷。lastSettlement 僅含已揭露並完成的上一輪結算。

本地驗證命令：

```sh
npm test
npm run test:online-browser
npm run test:afix-browser -- /tmp/fangcun-afix-qa
```

在本雲端環境使用既有 Playwright 時，於瀏覽器命令前加：

```sh
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:afix-browser -- /tmp/fangcun-afix-qa
```

兩支瀏覽器腳本都自行啟動本地 HTTP 與 Nostr WebSocket，中繼設定只在測試 context 改為 loopback，不呼叫公開快配或 TURN。第一支保留完整24輪、技能重整及揭露、丟包／重送／錯誤簽章、不同版本及握手逾時等驗收。第二支另驗：

- 兩個獨立 context／身分建立私人邀請局，公開快照 SHA-256 一致。
- 已確認一手而對方尚未確認時，保留摘要並有明確離開入口；取消離開不清局，確認離開才清掉本頁 session 並回網路大廳。
- 關閉一端真實加密 room 後，另一端進入斷線等待；加速30秒計時仍不判負。重新載入後，同 gameId、公開狀態雜湊與未收到的行動均正確恢復。
- 10次「測試終局→由結果按鈕重新快速配對」：每次gameId不同、始終online、舊隊列已釋放、同actionId重送不多確認、舊回呼不能改新局。這些是終局測試棋局，不能說成新打10場真人或完整自然對局。
- 真實中繼先拒絕後接受房間事件：UI明說正在重試、不需操作，健康恢復後清除舊錯誤，最多一個有效隊列。
- 連線身分尚未回傳時雙擊快配並取消：遲到的room會被離開，不能自行開局或切回AI。

匿名診斷只記識別碼、協定、變體、連線階段與耗時，不記技能、目標、salt或承諾內容。搜尋與對局等待都可退出；30秒是等待提示，並非超時判負。

這些是單機多瀏覽器 context、真實本地加密傳輸驗收。不同實體裝置、不同外網、公開中繼目前可用性、真人換色5＋5及三位新手測試均待驗。不能用這裡的通過結果宣稱外網連線或真人平衡已通過。

以下保留 v0.1.8 的歷史測試說明，不能當成新版的跨外網驗收。

## v0.1.8 歷史說明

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
