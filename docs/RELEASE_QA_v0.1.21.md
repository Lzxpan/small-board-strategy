# v0.1.21 戰鬥預覽與守關戰驗收

2026-12-13，以 `cfa85dd` 的 v0.1.20 為基準。維持 `fc-rules-8`、房間協定 2、天時及經典規則。所有瀏覽器測試均在受控環境執行。

[試玩](https://lzxpan.github.io/small-board-strategy/?v=0.1.21) · [24 輪對照試玩](https://lzxpan.github.io/small-board-strategy/?v=0.1.21&trial=gate3-24) · [先訂的測試設計](DECISION_STUDY_v0.1.21.md) · [逐場與彙總資料](clarity-v0.1.21/results.json) · [360 局棋譜及分支](../test/fixtures/study-v0.1.21.json.gz)

## 這一手該不該換格

第二關初盤，白方未修習、雙方都選擇不放技能。先選 C5 槍，再改 D6 盾，觀察確認旁的兩行訊息。此表為同一盤面逐手重算。

| 白方預覽 | 假設對手不再佈陣的 HP | 黑方有致命反制 | 另以黑方 B5 將驗算 |
|---|---|---|---|
| C5 槍 | 白 C5 剩 7，黑 D5 歸零 | 有，僅提示白 C5 | 白 C5 歸零，黑 D5 剩 3 |
| D6 盾 | 白 D6 剩 13，黑 D5 剩 3 | 沒有顯示警告 | 白 D6 剩 13，黑 D5 剩 3 |

黑方同時選突刺時，前一列結果相同，後一列白盾剩 12。正式畫面不指出反制落點。新棋及重派將軍列預估 HP，舊棋列預估陣亡，將軍優先。從未送出草稿到換格、換兵或換技能，正式棋盤與士氣都不變。

[375 寬改前](clarity-v0.1.21/v20-skill.webp) · [375 寬改後](clarity-v0.1.21/375x844-skill.webp) · [C5 警告](clarity-v0.1.21/375x844-first.webp) · [D6 盾](clarity-v0.1.21/D6-defense.webp) · [橫向](clarity-v0.1.21/844x375-skill.webp) · [桌面](clarity-v0.1.21/1366x768-first.webp)

- 反制由 `rules.js` 的 `lethalReplies` 對一輪內的合法回應逐一檢查，包含不放技能。對手已佈陣時只查可用技能。會直接倒下的棋由基準預覽呈現，不再重複警告。回傳可能額外陣亡的己方 ID，以及單次最多倒下幾枚。不同分支各能殺一枚時，不會宣稱能同時殺兩枚。
- `reply-worker.js` 與 AI 分開運作，使用公開盤面和本手草稿，不取得對方的暗選。網路局不啟動此搜尋。`decision-ui.js` 取消舊請求，逾時或無法使用背景執行緒時提示未能檢查，確認鍵照常可用。晚到回覆、連點、重整、無 Worker 等情況都有回歸。
- `game.js`、`index.html`、`jianghu.css` 保留捲離頁首後的輪次、行動與士氣。窄畫面選完技能收合，仍可啟用武學和取消。375×844 選突刺後，舊版棋盤下緣在 y=851，確認列從 y=566 開始。新版約為 587 和 593。六個視口逐一以命中測試核對 C5 與突刺兩步的 49 格中心與確認鍵，並重整 D6 草稿。另驗鍵盤與原生 Chrome 150% 的 911×454 CSS 視口。
- 375×844 模擬視口，從選好位置至風險文字更新，兩枚及 21 枚在場棋各 30 次。P95 依序為 21.3 和 87.6 毫秒。所有檢查進行時確認鍵都可用。此量測反映測試機的 Chromium，實體手機速度待驗。

## 第三關與舊存檔

`campaign.js`、`rules.js`、`journey-ui.js`、`weather-flow.js`、`game.js` 共讀進場時的輪數。新局與正式再戰皆為 16 輪。舊版第三關保存的 24 輪照常結算、給戰印和解鎖。對照入口採獨立分頁暫存，沿用玩家目前修習與武學，不必先通關，也不會發放獎勵。試玩再戰仍為 24 輪。一般對戰維持 24 輪。

[16 輪通關](clarity-v0.1.21/3-12.webp) · [24 輪不計進度](clarity-v0.1.21/3-24.webp) · [固定測試手順](../test/fixtures/gates-v0.1.21.json)

- 受控 Chromium 第一章完成 10 局、124 輪。第一關 2 局、第二關 3 局、正式第三關 4 局、對照第三關 1 局。第三關 50–54 落敗重試回到第 1 輪，52–45 勝利後能進第四關，重整不重發獎勵。
- 另以舊版手順重建第 17 輪進度，開啟並完成對照局後，原存檔逐字未變。返回後從第 17 輪續打至 24 輪。兩次終局同為 55–51，只有舊正式局獲得戰印。此段不計第 11 場。未從玩家裝置讀取其私人存檔。
- 引擎以固定搜尋種子跑九關，通關所需嘗試次數依序為 1、1、12、1、1、2、2、1、2。第三關在此組困難白方策略下反覆失敗，不能用縮短局長推論過關更容易。
- 40 組配對模擬中，16 輪組共 639 輪、白勝 19 場、39 場裁決。24 輪組共 928 輪、白勝 17 場、34 場裁決。短局平均少 7.23 輪，長局有 7 場由第 16 輪落後方反勝。兩組 AI 都依各自終局重新選擇，不能把第 16 輪士氣直接視為短局結果。

## 這版維持連氣 +2 和四級 AI

共重播 360 場引擎對照的 7,837 輪，逐輪核對士氣及最後勝方。以下兩項只在測試腳本載入，正式遊戲沒有開關。兵種、技能費、骰表與搜尋深度均未更動。

| 新手對照 | 同 856 個盤面可避免的多殺 | 與原選擇不同 | 各自重打 40 局實際多殺 | 連兩輪追殺 |
|---|---:|---:|---:|---:|
| 現行權重 18 | 21 | 0 | 29 | 45 |
| 權重 30 | 20 | 6 | 25 | 49 |
| 權重 18 提前套用 | 19 | 3 | 28 | 47 |

多殺只計非終局且原有兩枚以上 HP ≤5 的敵小兵倒下。可避免指候選中有同結局等級的替代，僅限實際展開的回應範圍。兩組均未新增可免敗手，但改善分別僅 4.8% 和 9.5%，低於事前訂定的 25%。暫不採用。

| 連氣試驗 | 完整重打局數 | 歸零 | 100 勝 | 裁決 | 棋形收入 | 擊殺收入 |
|---|---:|---:|---:|---:|---:|---:|
| +2 | 80 | 25 | 3 | 52 | 5,723 | 5,471 |
| +1 | 80 | 34 | 1 | 45 | 3,446 | 5,292 |

同一公開盤面、同骰、同搜尋亂數重選 3,446 次，其中 291 次改選、282 次改佈陣，136 次連氣收入有差。固定另一手後有 18 次無法合法重播。第 19–24 輪的 770 次重選，有 71 次改選，3 次互斥，餘下 68 次有 3 次改變當輪領先狀態（含追平或打破平手），1 次改變終局時機。這些數字僅反映該組引擎的決策。

例如 `center-370005-1` 第 23 輪，在 +2 盤面固定白方落子，黑方 E6 盾連氣後 60–1，改成 B6 盾則為 60–0。實走 E6 的分支下一輪仍以 63–0 結束。這個例子只多撐一輪，沒有翻盤。下修連氣後歸零局增加，尚無證據顯示可帶來更好的取捨。

## 回歸與下一輪

- 原版既有 162 項通過。將新增 8 項套回原版，1 項核對原有傷害通過，7 項失敗。修正後 170 項全部通過。另重播歷史戰術、天時分支與 v0.1.16 手順。舊棋譜按各自版本核對。
- 受控 Chromium 自由對戰完成 20 局、456 輪，四級各 5 場。白方用公開棋面選手並經介面確認，勝局依新手、進階、標準、困難依序為 3、0、2、0。沒有讓白方依警告改手，各局非配對新骰序，不能用來評估提示是否提高真人勝率。重整一致性測試曾把預覽請求誤認為 AI 行動，已改按 Worker 檔名分流，重新驗證 AI 的落點、技能、決策與搜尋紀錄。
- 雙端以本機加密 WebSocket 中繼執行三次邀請房腳本。先打 D4 槍對 D5 盾，確認 8／11 HP，再測暗選、重整及技能揭露，後續以略過驗至第 24 輪，每局 48 手並核對再配的新局號、空盤與雙方 50 士氣。另驗獨立瀏覽器環境快配、重連及不同版本拒絕。這是同步回歸，非公開對戰或平衡測試。
- 待驗包括實體手機、公開跨網雙人、真人難度與續玩率。小規模試玩規劃 10 人，隨機分到 16 或 24 輪各 5 人。先統一修習及武學，首場後自由選擇停或再戰。記錄首次想改的回合、格子或技能、何時發現失勢、警告是否打斷思考、60 秒內是否主動開局和第二局是否真的改手。強制重試、代理對局和未完局分列。對照只作初步觀察，需另驗獎勵對再玩意願的影響。

## 重跑

使用 Node.js、Chromium、Playwright。可用 `FANGCUN_TEST_NODE_MODULES` 指向安裝 Playwright 的 node_modules。指定 `CHROMIUM_PATH` 可覆寫預設的 `/usr/bin/chromium`。測試產物寫入新目錄。

```sh
out=$(mktemp -d)
npm test
npm run replay:clarity
npm run replay:tactical
npm run replay:dice
npm run replay:v0116
npm run test:campaign -- "$out/campaign"
npm run playtest:ai-depth -- "$out/free" --clarity
npm run playtest:gates -- "$out/gates"
npm run bench:clarity -- "$out/bench"
for suite in clarity rework-browser journey compact-browser waiting-browser sound decision-browser placement-browser ai-browser ai-tabs ai-repeatability weather-ui weather-view board-cinematics cinematic battle-view weather-network weather-browser turn-dice invite-browser battle-window-network
do
  npm run "test:$suite" -- "$out/$suite" || exit 1
done
FANGCUN_BROWSER_CASE=invite-only npm run test:online-browser
FANGCUN_BROWSER_CASE=invite-only npm run test:online-browser
npm run test:online-browser
for group in gate novice formation
do
  npm run study:clarity -- "$group" "$out/$group" || exit 1
done
node scripts/report-clarity.cjs "$out"
```
