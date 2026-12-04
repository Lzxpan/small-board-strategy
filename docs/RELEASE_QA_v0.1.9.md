# v0.1.9／A-fix 發布驗收

日期：2026-12-04。規則協定 `fc-rules-5`，變體 `A-fix`。沿用原生 JavaScript／CSS 與正式 A 數值，不啟用 S-stack、D5、No75 或其他公開快配實驗。

## 修正與回歸

- 最終公開盤面只驗證一次技能並凍結成本／戰力士氣；先治療再建立攻擊快照。第6輪 B4 白將救 C4 白槍的指定盤：C4/E4 所受黑槍份額為3/4，C4剩3、E4及D4陣亡，士氣42:47，救援費5只收一次。原碼得到48:44。
- AI 救援估值共用目標實補量：Lv.1將救9/10槍只補1，balanced初評由4.15改為−0.65。同評分少花費，重派評估下一波公開部署壓力，沒有增設玩家冷卻或AI隱藏數值。
- 線上再配保留online，清理舊隊列／room／計時器／session，以generation與gameId隔離遲到結果。補齊等待、可恢復中繼錯誤、退出後果與匿名階段診斷，沒有新增超時判負。
- 桌機對齊與短視窗排版；手機常駐確認列及safe area；技能施放者高亮、救援目標明選、座標、新棋標記、費後75提示與完整士氣帳。

## 發布前實測結果與重跑命令

```sh
npm test
npm run replay:tactical
npm run replay:historical -- /tmp/fangcun-v019/history-comparison.json
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:online-browser
FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules npm run test:afix-browser -- /tmp/fangcun-v019/browser
npm run compare:afix -- /tmp/fangcun-v019/compare.json
```

瀏覽器環境變數是本雲端現有工具位置；其他環境應使用自己的Playwright／Chromium安裝。

- 規則／online／relay／歷史／變體82/82通過。兩個新核心回歸先對凍結舊引擎失敗，再對A-fix通過。
- 原157輪歷史輸出吻合；固定每個歷史盤面的意圖重算，A-fix僅線上1:4白D4盾5→6HP，當輪仍48:32。這不是修錯後重打13局，舊證據及預期未改寫。
- 戰術三分支98:45、100:50、95:50通過。
- 真實Chromium、loopback加密中繼：既有7組與新增12組驗收；雙端私人房、完整24輪、暗選重整、重送、斷線恢復、取消遲到結果及10次終局棋局再配，無頁面錯誤。10次再配是測試棋局，不能稱10場完整真人對戰。
- 320×667、375×844、768×1024、1366×768、1521×735五種視窗；無水平溢出，棋格至少44px，確認可操作；另驗200% CSS縮放、焦點、可讀棋格及核心文字對比。

## 單項候選結論

同一AI、20組策略／種子、交換顏色與先後手，每版40局，四版160局，均為引擎模擬。

| 版本 | 歸零／100／24輪 | 平均輪數 | 包圍收入 | 擊殺收入 | 技能費 |
|---|---:|---:|---:|---:|---:|
| A-fix | 24／0／16 | 21.40 | 210 | 2394 | 586 |
| S-stack | 24／0／16 | 22.00 | 340 | 2268 | 528 |
| D5 | 18／0／22 | 22.15 | 120 | 2476 | 584 |
| No75 | 24／0／16 | 21.40 | 210 | 2394 | 586 |

三者均不採用。S-stack的68筆包圍實收有50筆同輪擊殺，95士氣角落兩分支也消除了「擊殺98／留活包圍100」的差別，不能稱策略改善。D5保留待真人換色試驗；No75完整局最高士氣53，沒有觸及門檻，不能判定其整局價值。詳細定義見[AFIX_EXPERIMENTS.md](AFIX_EXPERIMENTS.md)。

## 待驗與發布後測試

受控測試不能證明公開中繼當下可用，原跨外網邀請房逾時根因仍未定位。不同實體裝置／網路、實體手機、Safari／Firefox、螢幕閱讀器及真人換色5＋5尚未驗收。不能把引擎模擬或單機雙context當成真人或跨裝置測試。

發布後雙方必須更新至v0.1.9／A-fix，離開舊fc-rules-4房間。後續真實網路測試採用[小點與Codex測試提示詞](REAL_NETWORK_TEST_PROMPT_v0.1.9.md)，不以公開陌生玩家作故障注入對象。
