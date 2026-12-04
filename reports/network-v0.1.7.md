# v0.1.7 網路流程修正驗收

本次修正與提交前驗收在 `fix/network-handshake-v0.1.7`，基於公開提交 `af3880b`。修改前工作區乾淨，沒有覆蓋他人未提交修改。後續合併／發布狀態以 GitHub PR 及 Actions 為準。

## 重現與根因

- 使用正式 bundled Trystero、受控本地 Nostr 中繼，在同一 Chrome context 開兩個分頁建房／加入：兩端取得完全相同的 userId，都停在第 1 輪、ready=false，與邀請房等待症狀一致。上游 Trystero 文件也明確說明持久身分會合併相同設定檔的分頁。
- 舊快速配對邏輯在一方決定轉私人房時就把自己標為 matched 並離開大廳，而另一方的候選只接受 waiting／pairing。後者可能在下一次 tick 看不到對方，無法轉入私人房。新決策測試覆蓋這個交錯時序。
- 房間加入事件在 getSelf 及訂閱之間可能已發生；舊訂閱沒有 replay，沒有握手重送或連線期限，能一直停留在「正在連接」。現在補收事件、重試握手並明示逾時。

## 已修正

1. 每分頁一個臨時玩家身分；同分頁換房維持同身分，重整後用原本保存的 peerToken 恢復對局。
2. 配對提名必須互相確認；保留大廳到私人房握手完成再釋放，排除已保留給其他人的候選。
3. 補收加入事件、重送 hello；資料連線 45 秒、握手 15 秒逾時，失敗可重試。取消、失敗及成功均清理相應計時器和暫存房間。
4. 協定版本與大廳更新；入口腳本和動態模組加版本參數。正式規則與兵種數值不變。

## 驗收界線

瀏覽器 UI／協定測試以本地 WebSocket room 模擬器傳送訊息；有真實 Chrome 操作、Web Crypto 技能承諾及正式規則結算，但**不是 WebRTC／TURN 實連**。完整局採第一輪接敵、第二輪架盾／突刺，之後略過佈陣、不再施技，用來驗證流程，不作平衡或策略評估。

已完成的模擬局為 24 輪、48 手，黑方以白 42／黑 44 士氣勝出；雙方公開狀態相同，雙擊沒有增加額外手數。D4 白槍／D5 黑盾回歸為 8／11 HP；暗選後重整可恢復 guard，確認前對方看不到施放者／技能。其他 UI 案例包含快速配對一輪及明確逾時；逐項機器輸出見配套 JSON。

規則／連線單元測試為 54 項；戰術三條重播、JavaScript 語法及 diff 空白檢查均通過。

本機真實 WebRTC 最小測試未產生任何 ICE candidate；Chrome 政策為 `disable_non_proxied_udp`，沒有修改或繞過。免費 Open Relay 的現行可用性亦未驗證。**未做真人／雙瀏覽器線上驗收，不能據此宣稱整體連網已修好。** 此為提交前的驗收結果；公開測試版發布後仍須完成跨網路驗證。

可重跑命令及測試前置見 [NETWORK_TESTING.md](../docs/NETWORK_TESTING.md)。

## 修改檔案與命令

- `game.js`：配對雙方確認、房間握手／重試／逾時、離開清理與快取版本。
- `online.mjs`：每分頁身分及可單獨回歸的配對決策。
- `rules.js`、`package.json`、`index.html`：v0.1.7／連線協定版本、瀏覽器測試命令與入口快取參數；未改兵種或戰鬥參數。
- `style.css`：隱藏尚未產生的邀請連結區。
- `test/online.test.mjs`：配對交錯時序、身分設定與候選保留測試。
- `scripts/check-online-browser.cjs`、`scripts/fixtures/mock-room.mjs`：可重跑的受控瀏覽器流程測試，不加入公開版測試入口。
- `README.md`、`CHANGELOG.md`、`docs/NETWORK_TESTING.md` 及本報告／JSON：版本說明、指令、驗收範圍與未驗項目。

最終命令結果：`npm test` 54／54，`npm run replay:tactical` 三條通過，`node --check` 及 `git diff --check` 通過。瀏覽器命令為文件所列的 `npm run test:online-browser`；6 個 UI／協定模擬情境通過、頁面錯誤 0。實際 WebRTC 模式失敗的原因與限制已列在上節，不計為通過。
