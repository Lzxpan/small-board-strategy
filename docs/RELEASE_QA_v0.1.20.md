# 方寸兵略 v0.1.20 試玩與驗收

2026-12-13 台北時間。從 v0.1.19 的 8e28a91 開始，規則改為 fc-rules-8，房間協定仍為 2。公開天時與經典都採新計分，邀請雙方都需重新載入。不同版的舊局不套用新規則。

[測試設計](JIANGHU_STUDY.md) · [逐場瀏覽器結果與實驗摘要](jianghu-v0.1.20/results.json) · [16 輪 100 比 8 棋譜](../test/fixtures/formation-100-v0.1.20.json)

![水墨首頁](jianghu-v0.1.20/1366-home.webp)

[手機首頁](jianghu-v0.1.20/375-home.webp) · [九關](jianghu-v0.1.20/375-map.webp) · [解圍預覽](jianghu-v0.1.20/375-preview.webp) · [擲骰](jianghu-v0.1.20/dice.webp) · [交戰](jianghu-v0.1.20/battle.webp) · [通關](jianghu-v0.1.20/victory.webp)

## 希望玩家能指出下一手想改在哪裡

第一關以 A1 白盾的一氣開場。可以選 A2 延伸，也可以在旁邊部署將軍，兩者的危險與收入會在確認前顯示。只要贏就能繼續，額外目標與保住將軍提供重打的理由。每章六輪、八輪短局後才進入完整關主戰。可直接選自由對戰或網路雙人，跳過闖關。右上角喇叭預設關閉。

| 範圍 | 關鍵修改與驗法 |
|---|---|
| 計分與公平 | rules.js 共用預覽、結算與 AI。解圍取代連氣，逼氣與包圍按同一 ID 補差額，陣亡只領擊殺。先確認費用與戰力士氣。四個初始棋形案例在舊引擎失敗，現可重跑 test/jianghu.test.cjs。online.mjs 拒絕闖關資料，保留暗選。 |
| 闖關與續局 | campaign.js、journey-ui.js、game.js、weather-flow.js 負責關卡、戰印、修習、收藏與本機存檔。開發時重現終局重整丟失結果，現已分開驗證終局與仍需揭露的存檔。藏經閣提供 JSON 備份。 |
| 介面與演出 | index.html、jianghu.css、decision-ui.js、match-ui.js、assets、dice-view、battle-view、presentation-flow.js。保留暗招到揭露、先救援再同拍受傷、只繪出正份額。棋形預覽明示未計後手及暗招。 |
| 聲音 | sound.js 用 Web Audio 合成。Chromium 取樣驗初始靜音、落子、擲骰、突刺、架盾、救援、交鋒、夾擊、陣亡、升級、士氣、勝敗音，另驗音樂與音效分開靜音。音訊有輸出，真人聽感待驗。 |
| 難度 | rules.js、ai-ui.js、ai-worker.js。四級上限為 1／2／3／4 輪。新手降低多枚追擊優先度。困難按骰面分布評估危險，無權讀取未來骰或對手暗招。 |

## 受控驗收

- 瀏覽器操作首關依序走 C1 將、C2 槍、B3 盾、B1 盾、B2 盾、略過。固定測試種子下白 66、黑 53。終局重整保留三枚戰印和一點修習，下一關以四子、50 比 50 開局。另驗存檔匯入、已解鎖入口、自由對戰與網路不帶修習。
- 九關以公開局面選手的困難級白方對各關 AI，12 次嘗試全部九關都有通關棋譜。各關嘗試次數依序為 1、1、1、1、1、2、2、1、2。這是引擎可通關驗證，未把其餘八關列為瀏覽器完賽。
- Chromium 開發期間完成 20 局、443 輪。每級各五種白方首手，後續用公開盤面的新手策略操作網頁，天時獨立抽取。白方對新手、進階、標準、困難分別贏 3、2、2、0 局。6 局歸零、1 局達 100、13 局裁決。未用這批估真人勝率或強弱差。
- 手機尺寸以 375×844、844×375 模擬，桌機含 1366×768、1366×640。操作、確認區、禁著、骰子與交戰另有獨立腳本。主要版面驗收含放大情境，未實測實體手機。
- 受控雙端用本地 WebSocket 中繼加密傳輸。驗同房暗選重整、完整邀請局、再配新局空盤 50 比 50、快配一輪、重送、晚到、恢復、舊版拒絕。白 D4 槍對黑 D5 盾仍為 8／11 HP。次輪 C5 黑槍接 D5 黑盾並架盾，對白 D6 槍。黑方 50 扣 4、連氣得 2，結果 48，四枚棋 D4／C5／D5／D6 為 7／10／3／9 HP。雙端各自控制動畫。未用公用配對或真人測跨網。

## 計分取捨

同一份 AI，在進階當輪搜尋預算下換色、保留身分骰序，40 組各兩局。舊計分為離線對照。若一方 0、另一方 100 先歸入歸零，100 欄只列對手仍有士氣者。

| 重新選手 | 輪數 | 歸零 | 100 | 裁決 | 棋形收入／棋形及擊殺收入 |
|---|---:|---:|---:|---:|---:|
| 舊計分 | 1633 | 53 | 0 | 27 | 12.79% |
| 新版連氣 +2 | 1839 | 15 | 3 | 62 | 50.64% |
| 單項診斷連氣 +1 | 1798 | 35 | 0 | 45 | 39.61% |

固定舊走法換成新計分另重算 1609 輪，32 局有終局，48 局因舊棋譜先結束或動作不再合法而只比共同段落。改用 +2 棋譜套 +1 重算 1739 輪，有 10 局只比共同段落。這些重播不加到對照局數。

**新版超出 20–40% 目標，需優先驗證對局是否變拖。** 維持 +2 供試玩。降成 +1 雖達比例目標，卻沒有獨立達 100 的局，未過追加標準。兩批均未證實玩家會為了救一氣放棄眼前擊殺。100 比 8 的回歸取自新版對照，只算一次。

## 難度取捨

每組 20 對共 40 局，交換身分與先後手。涵蓋中路、側翼、封角、將軍及第 20 輪殘局。得分採勝 1、和 0.5、敗 0，按每對兩局重抽 20000 次。共 120 局、2363 輪，固定意圖逐輪重播核對。雲端 Node 四級決策中位數約為 30、59、193、434 毫秒，不含網路和演出。

| 高一級對低一級 | 高一級平均得分 | 95% 成對區間 |
|---|---:|---:|
| 進階對新手 | 65% | 50–77.5% |
| 標準對進階 | 60% | 45–75% |
| 困難對標準 | 62.5% | 47.5–77.5% |

三組平均皆達 60%，區間下界均未嚴格超過 50%。**強弱順序仍待驗證。** 未用模型自戰推論新手體驗。

## 重跑

安裝專案開發依賴與可用的 Playwright Chromium。若 Playwright 由外部環境提供，FANGCUN_TEST_NODE_MODULES 指向該 node_modules。比較輸出使用新的目錄。完整配對需時數分鐘。

```sh
npm test
npm run replay:tactical
npm run replay:dice
npm run replay:v0116
out=$(mktemp -d)
npm run test:campaign -- "$out/gates"
npm run compare:formations -- "$out/score"
npm run compare:formations -- "$out/link-one" "$out/score"
npm run compare:ai-depth -- "$out/ai" prepare
npm run compare:ai-depth -- "$out/ai" run
npm run replay:ai-depth -- "$out/ai"
npm run playtest:ai-depth -- "$out/games" --all
for name in journey sound compact-browser waiting-browser decision-browser placement-browser rework-browser ai-browser ai-tabs ai-repeatability weather-browser weather-network weather-ui weather-view invite-browser battle-view turn-dice board-cinematics cinematic battle-window-network online-browser
do
  npm run "test:$name" -- "$out/$name" || exit 1
done
```

## 下一輪與回退

先找 10 位真人，各打一局後可離開。記錄 60 秒內是否自己再開、想改的格子和第二局有沒有實行，目標至少 6 人。另記錄連氣是否改變決策、後段是否只是在填格、聲音有無干擾判讀。未招募前不宣稱留存提升。如需撤回，以整版還原 PR 同步回退網頁、規則與網路驗證。保留本機藏經閣存檔供恢復版本後讀取，舊客戶端不能續接新房。
