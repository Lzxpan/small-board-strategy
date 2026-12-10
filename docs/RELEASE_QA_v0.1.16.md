# v0.1.16 天時骰子與3D動畫驗收

日期：2026-12-10（台灣）。開發基線：main `ce13e27e5441bc26b972629793153bec487e594c`（v0.1.15），工作分支 `feat/tian-shi-dice-v0.1.16`。無適用AGENTS.md；沒有清理或覆蓋兩個原有未追蹤檔案。變更後規則 `fc-rules-7`、房間協定2。

## 實作與數值邊界

- 依使用者方向新增各自兩骰，2→−3、3→−2、4→−1、5–8→0、9→+1、10→+2、11→+3、12→+4。只有本輪己方全軍攻擊受影響，包含新棋／重派棋；所有加減後才最低1。7×7、24輪、技能費5／4／5、兩小兵陣亡同扣5、將軍等級、治療、同時傷害、擊殺與包圍規則維持。
- `rules.js`集中數值與當輪結果；預覽、AI與正式結算共用。AI只知道當前公開骰面，不生成或讀取下輪骰子。經典引擎預設仍A-fix-D5；介面預設TianShi-D5試玩，可從既有規則視窗改回經典。切換重開，不新增玩法模式。
- `dice-round.mjs`以Web Crypto生成雙方種子，先承諾再揭露，按規則／變體／gameId／輪次綁定，兩個顏色各有獨立雜湊串流與無偏差d6取樣。雙端驗證骰面；未完成時不開放佈陣。這不處罰故意斷線，不引入超時判負。
- `weather-flow.js`管理單人與網路流程、分頁存檔、承諾保留、公開證明核對；亂數尚未揭露時不寫入公開棋局或診斷。拒絕同輪換骰、ready倒回pending與歷史換骰。重整／重送／重繪不重擲；舊版本存檔不熱換。單人若分頁儲存被清除／關閉，不承諾跨頁續局。
- `dice-view.js/.css`只呈現已確認的點數，原生6面CSS3D、四顆骰子，約1.1秒且可略過；動畫不執行規則、不擋棋盤、不推移版面。同局同輪不重播，減少動態／背景頁／不支援3D有靜態回退。翻輪時若焦點原在將隱藏的骰面按鈕，轉到同區可讀控件；不搶棋盤焦點。
- `game.js`、`match-ui.js`整合公開天時、棋種基攻與傷害預覽、等待狀態、規則選擇與重整。`online.mjs`驗證公開骰子格式；邀請URL帶變體，經典與骰子互斥配對，fc-rules-6舊房拒絕。
- `index.html`、`style.css`、套件版本／鎖檔更新為v0.1.16；所有入口JS/CSS查詢版本一致。發現前版入口部分仍帶v0.1.14，本次一起更新並新增回歸。
- 本次使用3D Website Creator的場景、動態與響應式指引；To3D與Krikey目前沒有可呼叫工具，未宣稱使用。無新增UI框架、3D套件或付費服務。

## 先失敗再修正的證據

1. 新增骰子規則測試在基線舊碼失敗，修後通過（外部證據目錄`rules-red.log`）。
2. 新增「單人確認後、AI排程前重整」瀏覽器測試，最初等不到下一輪：本地行動沒有網路技能承諾，卻被公網狀態格式檢查拒絕。修正只適配本地驗證副本，未放寬網路檢查；原棋步／骰面恢復，AI接手並只結算一次。失敗在`browser-updated/report.json`，修後`browser-solo-fixed/report.json`。
3. 3D跨輪焦點測試暴露焦點留在隱藏控件，修後8組呈現測試通過。
4. 舊邀請房測試寫死fc-rules-6，升版後失敗；改讀集中協定版本，不刪除跨版本拒絕驗收。24輪網路測試曾把暫時reveal當作已結算，改為等確實進下一輪且骰面核對完成；此為測試等待條件修正，未改棋規。

## 可重跑命令與結果

環境：Node既有依賴、Chromium `/usr/bin/chromium`、Playwright；必要時設定：

```sh
export FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules
npm test
npm run test:weather-browser -- /tmp/fangcun-dice/browser
npm run test:weather-network -- /tmp/fangcun-dice/network
npm run test:weather-ui -- /tmp/fangcun-dice/ui
npm run test:weather-view -- /tmp/fangcun-dice/view
npm run test:decision-browser -- /tmp/fangcun-dice/decision
npm run test:online-browser -- /tmp/fangcun-dice/online
npm run test:invite-browser -- /tmp/fangcun-dice/invite
npm run test:afix-browser -- /tmp/fangcun-dice/afix
npm run test:waiting-browser -- /tmp/fangcun-dice/waiting
npm run test:compact-browser -- /tmp/fangcun-dice/compact
npm run test:placement-browser -- /tmp/fangcun-dice/placement
npm run replay:tactical
npm run replay:historical -- /tmp/fangcun-dice/historical.json
npm run replay:opening -- /tmp/fangcun-dice/opening.json
npm run replay:dice
npm run playtest:dice -- /tmp/fangcun-dice/20-games
```

| 項目 | 新鮮驗收結果 |
| --- | --- |
| 規則／線上／中繼單元 | 134通過；含骰子表、負值後最低攻擊、8／11、HP／費用／重派不變、版本、13輪舊棋譜、同時傷害與終局 |
| 骰子整合瀏覽器 | 7案例；單人空盤及已確認重整、雙端同骰、揭露前重整保留承諾、不洩露種子、只結算一次、拒絕竄改且仍可操作 |
| 骰子網路 | 4組；主機執黑、完整24輪48手／24組不可變骰面、終局快配新gameId空盤50、不同規則明確拒絕 |
| 骰子操作UI | 6組；1366×768、1366×640、375×844、844×375、減少動態、2D回退；格位／確認可用、明細不清草稿 |
| 獨立3D呈現 | 8組；6個骰面朝向、24個面、44px、動畫不推棋盤、略過／重繪／重整、320寬、焦點與動態偏好變更 |
| 原決策UI | 27案例通過 |
| 原網路 | 邀請、8／11、暗招重整、快配、遺失／重送／偽造、等待提醒及不相容拒絕通過 |
| 原再配／等待／窄版／禁著 | 12項及10次再配、7情境、10情境（含原生150%）、6案例通過 |
| 重播 | 戰術3分支、157個歷史輪次、開局反制、骰子4條固定意圖分支通過 |

所有雙端均為獨立瀏覽器身分＋真實加密loopback中繼。瀏覽器內有測試排程控制及隔離棋局，沒有公開跳關入口；精確重整時序不是真人自然出現的樣本。

## 20局正常瀏覽器按鈕自動操作

這是**對電腦自動操作**，不是小點／真人、不是公開雙人，也不是純引擎模擬。每一對固定首枚棋、白方策略及黑方Math.random開局種子；白方只讀公開盤面，用有限搜尋決定後操作正常棋盤與按鈕。黑方為遊戲正常AI，搜尋預算與白方不同；白方固定先手，因此不得推導平衡勝率或先手優勢。骰子使用真實CSPRNG，兩版不硬套同一棋譜，不人工選骰。三個獨立分頁併行，時間含代理與CPU等待，不是人類思考或網路延遲。

| 配對 | 策略／首枚 | 經典：輪／白黑士氣／勝／耗時 | 骰子：輪／白黑士氣／勝／耗時 |
| --- | --- | --- | --- |
| 1 | spearRush · D4spear | 24輪／48:24／白／41.9秒 | 19輪／46:0／白／36.8秒 |
| 2 | shieldDefense · A1shield | 24輪／9:23／黑／46.6秒 | 24輪／8:24／黑／60.7秒 |
| 3 | surround · C3shield | 24輪／18:35／黑／36秒 | 20輪／31:0／白／39.7秒 |
| 4 | rescueCounter · D3general | 24輪／30:11／白／45.3秒 | 24輪／50:20／白／56.2秒 |
| 5 | conserveSkills · E5spear | 24輪／21:43／黑／44秒 | 24輪／36:44／黑／56秒 |
| 6 | balanced · D4general | 24輪／24:23／白／43.2秒 | 19輪／48:0／白／35.2秒 |
| 7 | spearRush · G4spear | 24輪／19:27／黑／44.9秒 | 24輪／24:28／黑／58.6秒 |
| 8 | shieldDefense · G7shield | 24輪／24:40／黑／44.4秒 | 24輪／4:28／黑／53.8秒 |
| 9 | surround · B3shield | 24輪／38:1／白／39.2秒 | 23輪／27:0／白／53.8秒 |
| 10 | conserveSkills · D2shield | 24輪／36:31／白／40.7秒 | 24輪／29:22／白／59秒 |

- 經典10局240輪，白5／黑5，全部24輪裁決。骰子10局225輪（平均22.5），白6／黑4，4局歸零、6局24輪，沒有100勝。
- 已發動技能經典51、骰子63；同一策略下未見技能消失，但不能據此說技能平衡。兩版都記166枚陣亡、包圍總收入85，不能據此聲稱100路線或圍棋感已改善。
- 骰子450次單方結果：負81／零249／正120。這是樣本分布，不是機率保證。理論負6／36、零20／36、正10／36，期望+0.278，分表依指定維持。
- 每局最多保留前三次「有骰／假設零修正」政策改選，10局都有記錄；不是完整改選次數，也不是最佳棋步證明。
- 摘要：[20局JSON](DICE_20_BROWSER_v0.1.16.json)。原始完整逐輪、公開骰子證明、技能／士氣與末盤保存在工作區外部證據目錄，未把數十MB原始資料放進發布網站。

## 可以重播的決策分支

`npm run replay:dice`讀`test/fixtures/dice-decision-branches-v0.1.16.json`。源自上述實際盤面，但替代走法為**固定意圖引擎反事實**，不當成實玩；對方未揭露技能假設不放、未落子固定略過。兩支都使用實際骰面，未偷偷改成中性骰子算戰果。

- 配對1第9輪：白12（+4）、黑8（0）；有骰政策選C3盾，無骰政策選B3盾。同一實際骰面比較分支為白黑54:34與51:39。前者跨過局部擊殺門檻，不代表對方回應後仍優。
- 配對8第6輪：白4（−1）、黑11（+3）；有骰政策選C7盾，無骰政策選D5槍；同一已公開敵方動作下61:43與47:51。表示逆風改落點可能比硬換子有用；該局後來仍是白方落敗，不能把局部收益當作勝局。

## 視覺證據與未驗

![手機展開骰面](assets/v0.1.16/375x844-dice.png)

[桌機操作](assets/v0.1.16/1366x768-controls.png) · [手機橫向操作](assets/v0.1.16/844x375-controls.png)。這些是Chromium視口模擬；3D朝向及可按性有DOM／實際畫面核對，沒有量測FPS或真機GPU。

待驗：公開Nostr真實跨裝置、實體手機、斷網後跨外網恢復、真人自願再配、極端連續骰面下的挫折與主觀公平感。環境政策阻擋公開站／外部中繼，因此本輪公開雙端為NOT VERIFIED，不用loopback冒充。部署是否完成應看對應合併提交的Pages工作流程，不能以本地測試推定。

20局採樣完成後只修了動畫焦點、本地確認後重整與說明的集中讀值；未更改骰子表、傷害或AI搜尋。20局不是最終全部位元組重跑；相關恢復／呈現測試需在最終凍結後再次通過。完整回歸在`FINAL_MUTATION_COMPLETE = YES`後執行，若失敗必重新開啟修改並凍結。

IMPLEMENTATION STATUS：已實作天時試玩、3D與重整／保密／變體隔離。

ACCEPTANCE STATUS：上述本機／隔離驗收通過；公開跨裝置、真人耐玩度與硬體效能待驗。

VERIFICATION FRESHNESS STATUS：證據對應本工作樹v0.1.16／fc-rules-7；舊報告不列本次通過。最終凍結的雜湊與原始輸出保存在`/workspace/fangcun-dice-qa/`，20局證據層級如上。
