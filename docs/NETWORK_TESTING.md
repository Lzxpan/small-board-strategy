# 網路流程測試

`npm test` 是規則及連線決策的自動測試；`npm run test:online-browser` 是獨立的瀏覽器操作測試。兩者不能互相代替。

## 瀏覽器測試前置

需要 Playwright、Chromium。一般開發環境可另安裝開發測試工具：

```sh
npm install --no-save --package-lock=false playwright ws
CHROMIUM_PATH=/usr/bin/chromium npm run test:online-browser
```

`CHROMIUM_PATH` 請指向實際 Chromium 執行檔；預設為 `/usr/bin/chromium`。這些依賴僅供測試，公開遊戲仍為靜態檔案。若執行環境已有測試工具，可設定 `FANGCUN_TEST_NODE_MODULES` 指向其 `node_modules`，不需重裝。

本次雲端環境的可重跑命令：

```sh
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
```

預設測試啟動隨機本地埠的 HTTP／WebSocket 測試伺服器。真實 Chrome 會操作正式 HTML、game.js 及 rules.js，但以受控的 room 模擬器取代 Trystero 傳輸，不連公開大廳、不配陌生玩家、不使用公開 TURN。測試入口不加入公開遊戲。

覆蓋：同設定檔雙分頁邀請房、D4 槍／D5 盾的 8／11 HP 回歸、暗選保密、確認後重新整理恢復同一承諾、完整 24 輪及每手雙擊防重、獨立瀏覽器 context 快速配對一輪、390px 手機視窗、沒有資料通道／握手訊息被丟棄時的明確逾時，以及協定不相容提示。逾時案例使用測試時鐘加速。

## 真實本地 WebRTC 模式

```sh
FANGCUN_REAL_RTC=1 FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
```

此模式使用正式 bundled Trystero 和真實 WebRTC，只把 Nostr 訊號交換指向本地受控中繼，並使用本地 host ICE 候選。它仍不驗證公開 Nostr、公開 TURN 或跨網路連線。

本次雲端 Chrome 的受管理政策為 `WebRtcIPHandling: disable_non_proxied_udp`。最小 WebRTC 測試未產生任何候選，本地實連模式未通過；沒有修改此政策，也沒有把 room 模擬結果當成實際 WebRTC 成功。

## 公開版驗收仍待完成

必須使用可連線的 TURN 服務，在兩個實際網路／獨立裝置上：

1. 確認兩邊版本／協定相同。
2. 快速配對進同一盤，記錄雙方顏色與對局 ID。
3. 私人邀請房進同一盤，雙方各確認一手，看到相同棋盤、士氣與戰報。
4. 用只允許 relay 的受控測試證實中繼真的取得 relay candidate，不能只看到設定裡有 TURN 就算成功。
5. 暗選後斷線重連，不提前揭露技能，也不重複落子、扣費或結算。

驗收結論為：**UI／協定模擬已測；未做真人／雙瀏覽器線上驗收。** v0.1.7 發布供公開測試，部署狀態以 GitHub Actions 為準；發布不代表跨網路 WebRTC／TURN 已通過實連驗收。
