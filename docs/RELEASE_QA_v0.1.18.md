# 《方寸兵略》v0.1.18 發布驗收

2026-12-10（台灣）。使用者已明確授權提交、合併與部署。

本版將骰子移到透明棋盤層，交戰改為獨立座標小戰場，並修正零份額來源因夾擊旗標而畫出假命中。支援略過、快速、2D、重整去重及雙端各自控制演出速度。[開發驗收、舊碼失敗證據及截圖](BOARD_PRESENTATION_QA.md)保留當時的v0.1.17本地狀態，不把原始結果改寫成正式站實測。

## 發布範圍

- 開發功能與上一輪已驗收的五個呈現檔雜湊一致；main的v0.1.17合併394c01f僅fast-forward納入，沒有額外程式差異。
- 應用／package／入口資產／Worker快取升至v0.1.18。`rules.js`只改gameVersion；規則協定fc-rules-7、房間協定2、TianShi-D5／A-fix-D5與正式數值不變，AI策略不變。
- 正常骰子1900＋800ms；正常交戰2600ms、快速600ms、2D簡化1000ms。不以動畫完成作為對手的同步條件。
- 對C4的正式零份額案例仍14→12，只呈現C5的正值攻擊，夾擊按目標標一次；舊紀錄缺來源只演出目標HP。
- 兩份原有未追蹤檔案`docs/RULES_REVIEW_HANDOFF_2026-12-04.md`及`scripts/check-turn-rejection-browser.cjs`保持原雜湊，不提交。

## v0.1.18封裝後實際重跑

完整命令、退出碼、耗時及來源SHA見[本次發布記錄](rework-results/release-v0.1.18.json)。十組命令全部退出0：

| 命令 | 結果 |
| --- | --- |
| `npm test` | 144通過，0失敗、0跳過 |
| `npm run test:board-cinematics` | 6組，1366×768與375×844，透明層、合法棋格操作、骰果、實際交鋒位移、零份額／一次HP及舊紀錄回退 |
| `npm run test:battle-view` | 13組，另含540寬、49棋168方向合成盤、互殺、先救後死、升級不回血、取消技能、無交戰、快轉／2D與重整 |
| `npm run test:turn-dice` | 10組，三尺寸、六面正確停點、略過、鍵盤、去重、快轉與低動態／2D |
| `npm run test:cinematic` | 4組，正常與快轉、骰果／HP／士氣同步、重整及單人演出整合 |
| `npm run test:battle-window-network` | 兩個分別啟動的Chromium程序，同局正常3D與2D；客端能在主端仍看動畫時確認下一手；雙擊、略過、重整後兩輪只有4個動作與2次結算 |
| `npm run test:weather-network` | 4組，24輪48手、雙端同骰果／HP／士氣、重整、再配新gameId與變體拒絕 |
| `npm run test:ai-browser` | 5案例，新版Worker快取、四級載入、局中鎖定與重開過期回覆 |
| `npm run test:decision-browser` | 27案例，終局、公開預覽與操作回歸 |
| `npm run replay:v0116` | 原20局465輪固定意圖重播，未當作新增20局實玩 |

上述瀏覽器命令可加`-- /tmp/指定輸出資料夾`；本次實際輸出根目錄`/workspace/fangcun-release-v0.1.18/`。使用系統Chromium與既有Playwright環境，未引入新產品依賴。原16組本地回歸及先紅後綠證據另保留於開發報告。

## 限制與回退

雙端網路驗收是受控加密私人loopback，並非公共中繼跨裝置。實體手機／觸控、真機GPU與FPS、公開網路實連及真人理解仍NOT VERIFIED；本環境的公開站／中繼連線受網路政策限制。49棋為合成壓力盤，不能當成真人可讀性或流暢度證明。

玩家可略過、快轉或改2D。需要回退時可revert本次合併再走Pages；不用更換規則協定或棋局資料。合併main後沿用既有`Publish game to GitHub Pages`，僅在對應合併SHA的流程與github-pages部署均成功後回報已部署。

**IMPLEMENTATION STATUS**：v0.1.18發布內容完成，正式規則與AI不變。

**ACCEPTANCE STATUS**：144項單元測試及10組發布封裝回歸通過；公開跨裝置、真機與真人待驗。

**VERIFICATION FRESHNESS STATUS**：本次重跑對應v0.1.18入口、Worker及呈現來源；歷史開發證據獨立保留，公開實連NOT VERIFIED。
