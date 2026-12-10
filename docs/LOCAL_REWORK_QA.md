# 《方寸兵略》四批本地改版與驗收

> 此報告保留本地交付當時的狀態；後續使用者已授權發布v0.1.17，見[發布驗收](RELEASE_QA_v0.1.17.md)。歷史試驗輸出與原預期不改寫。

日期：2026-12-10。**未提交、未推送、未合併、未部署，沒有啟用公開快配實驗。**

## 基線、權限與入口

- 實際專案 `/workspace/small-board-strategy`；開始時HEAD `98defc23ddf87f1a03399e0a4fcde4b42bd0d1fe`，v0.1.16／fc-rules-7／TianShi-D5，與已發布合併提交d7ebe05同樹。本地獨立分支 `feat/battle-rework-local`，沒有切回歷史版本或清理使用者檔案。
- `/AGENTS.md`、`/workspace/AGENTS.md`及專案中沒有適用AGENTS.md。兩個原有未追蹤檔案 `docs/RULES_REVIEW_HANDOFF_2026-12-04.md`、`scripts/check-turn-rejection-browser.cjs` 原樣保留，起訖SHA-256核對在外部證據目錄。
- 規則入口 `rules.js`：合法動作、棋群、技能、同時結算、AI；UI入口 `index.html`／`game.js`／`match-ui.js`／`style.css`；網路為 `online.mjs`、`match-flow.mjs`、`relay-room.mjs`；骰果為 `dice-round.mjs`／`weather-flow.js`，呈現為 `dice-view.js/.css`。
- 本次保留原生JS/CSS與既有加密中繼，無新UI引擎、人物模型或外部動畫依賴。使用3D Website Creator場景／動態／響應式指引分工實作，再由整合端跑新鮮測試。
- 正式棋規與協定不升版：7×7、24輪、同時交戰、先後交換、暗招、新棋／重派棋技能限制、D5同扣5、原技能費、撤回5、升級不回血、原骰表−3～+4、總攻最低1不變。頁腳加「本地改版驗收」，不能把這份工作樹當成公開v0.1.16已部署。

## ① 終局、操作與預覽

### 實際修正

- `rules.js`：`scorePosition`先採已確認的官方終局結果；`chooseAiTurn`用勝／和／敗作第一比較鍵，循環懲罰、費用只能在同一結果內比較。不是把「缺少null」當根因。
- 第24輪後手不先依局中初評剪掉落點／技能；完整枚舉合法己方落點與最終有效技能，對手合法技能取最壞結果。非終盤和第24輪先手仍有搜尋界限，回傳coverage，不宣稱對所有對手落點必勝。未接敵技能與null的評分等價去重，只在雙方公開佈陣完成後使用，不改玩家預選／戰報／費用。
- `decision-ui.js`／`game.js`／`match-ui.js`：確認旁常駐舊棋陣亡（將軍先）、主要目標預估傷害、封氣收入與技能費。放技和不放使用同一公開盤面的共用引擎，顯示0→2、0→0仍會倒等HP差，不讀對手暗招；未落子時說明不含後續佈陣。
- 合法換盾／槍保留原格，重算氣、傷害及技能；非法才清除並列原因。技能預設收合，點開可見費用、舊施放者座標及不可用原因。細節列來源基攻／天時／支援／氣／技能／士氣、分火與一次防禦；攻擊份額明說不是目標實扣HP。
- `index.html`／`style.css`：窄畫面固定確認列並保留底部空間；選兵靠棋盤，技能不再每次落子自動攤開。局中重開先說明放棄本局；沒有悔棋、重擲倒帶或雙擊直接送出。
- 兩張封氣圖解、士氣旁逐項原因及跨輪提示；終局選取領先交換、將軍陣亡和波動事件，不只最後一擊。可點回看落子前／結算後棋盤、HP、備戰與落點／技能，舊缺資料紀錄明說只到佈陣後。
- `rules.js`只在正式結算後產生緊湊公開演出／回看資料；`online.mjs`核對tuple、HP引用與活棋格唯一性。網路歷史只攜帶少量回看盤及最近攻擊方向，沒有混入私密草稿。

### 驗收與證據

最終回歸另抓到空結算演出使終局文案暫留：改成無HP／技能／士氣變化不播空動畫、已開啟結果立即刷新同一份正式資料，避免為演出保留過時勝負文字；未隱藏錯誤或改勝負。原27項終局／預覽回歸重新驗證。

`test/ai-terminal.test.cjs`在舊碼先出現3個正確性失敗（負值勝局、正值敗局、能贏的架盾被剪掉），修後通過；另有C3／C4兩空格的全部合法己方落點與技能對照、官方備戰HP／全同和棋。密集隔離盤是構造回歸，不冒充可達的真人棋譜。

四個實際Chromium視口1366×768、375×844、540×900、844×375，驗10類行為：新棋能活但舊將警告可見、同格換兵鍵盤、暗招隔離、邊格可按、救援／架盾同盤比較、防重確認、前後回看、重開取消／確認。原窄版10情境含1366×640與原生150%縮放，原禁著6案例、決策27案例、等待7情境回歸。

可重跑：`npm test`、`npm run test:rework-browser -- /tmp/rework/ui`、`npm run test:compact-browser -- /tmp/rework/compact`、`npm run test:placement-browser -- /tmp/rework/placement`、`npm run test:decision-browser -- /tmp/rework/decision`。

副作用：常駐預覽增加確認區高度；完整來源／戰報仍收合，窄版保留捲動空間。收合技能改變原測試點擊路徑，舊線上腳本補上正常「展開技能」操作，沒有放寬HP或防重預期。

## ② 四級搜尋與公平性

### 實作與限制

`Rules.AI_LEVELS`公開集中四組搜尋設定，`ai-worker.js`／`ai-ui.js`在背景執行並隔離過期回覆。標準保持7／4／4／3預算；新手降低複雜交戰初評、增加接氣保將偏好；進階較少反制；困難擴充將軍死活、兩翼與更多回應。每級可用相同技能、骰表、HP與費用，沒有偷送棋、保底骰或偷看技能。開局可選，局中鎖定，再戰可換；非標準級明標待驗。

原報告「新將18HP」沒有完整棋譜可認定Bug。重新驗證新募將軍Lv.1／16HP；Lv.2備戰重派保留18上限屬正常，不把兩者混寫。另修正本次演出整合發現的顯示語意：正式promotion.level已是顯示等級，不能再+1。

### 預先註冊的120局結果

[跑前方案](AI_LEVELS_PREREGISTERED.md)／[原始摘要JSON](rework-results/ai-levels.json)。5種情境×4種子×換色兩局，每相鄰等級20配對、40局，合計120。身份各自的骰序、開局和搜尋亂數固定，輪流交換首輪先後；先手技能只放在harness私有變數。全部是引擎模擬，不是瀏覽器或真人難度。

| 比較 | 高級勝／敗 | 得分 | 20-pair bootstrap 95% CI | 門檻結果 |
| --- | --- | --- | --- | --- |
| 進階／新手 | 25／15 | 62.5% | 47.5–77.5% | NOT VERIFIED |
| 標準／進階 | 21／19 | 52.5% | 35–70% | NOT VERIFIED |
| 困難／標準 | 21／19 | 52.5% | 37.5–67.5% | NOT VERIFIED |

三組均無和局，沒有100勝；歸零／24輪分別26／14、27／13、28／12。120局共4076手、實際2038個結算輪；第20輪起的殘局不把終止輪號誤算為走過輪數。勝＋半數和局至少60%且CI下界>50%才通過；三組都沒有同時達標。**四級有實際搜尋差異，尚未形成可驗證的強弱順序，不能宣稱困難已更強。**

凍結試驗sourceSHA `ad26511b1195694d7b0e6b59dbcc625f5df04437ed3033d2ba2bd4de3921669c`；完整120局事後固定意圖重播，公開輸入hash、結算與末盤一致。固定分火、救棋、封角、救援、跨75五盤各級選手在[20筆反制觀察](rework-results/fixed-counterplay.json)，只比較指定公開分支，不等於對所有反應保證。

### 性能與等價性

原120局雙worker平均／p95（ms）：新手182／518、進階308／916、標準508／1588、困難1194／4023，最大困難11634ms；這說明擴搜尋的成本，不是手機或人類等待時間。

之後只做等價性能修正：每串共用氣算一次，局部座標索引不跨盤邊，最終無接敵技能等同null。**不改策略權重或原統計資料**。目前引擎重播同120局4076手／2038輪，全部公開hash與結算仍相同；四個按事前順序選的R24後手盤，落點／技能／評分／勝負階級均一致。模擬數10183→1602、10912→1404、8955→847、639→199。

[等價驗證JSON](rework-results/ai-search-equivalence.json)保留新source hash與原批次hash。新舊測量分別warm單進程／雙worker，不能把耗時比叫受控加速，也不能把等價檢查冒充再跑120局棋力。

回退：選標準保留正確性修復，不退回錯誤終局評分。要改善級別排序，下一批應改候選品質後另開預註冊，不能再用本批結果調門檻。

## ③ 全畫面骰子、3D圓棋與同步交鋒

- `dice-view.js/.css`增加按gameId／輪次／角色播放單方兩骰；`presentation-flow.js`／`weather-flow.js`仍先核對並公開雙方骰果，再在各方佈陣時演出。沒有改成先手真的看不到後手骰。畫面保留可查摘要。
- 正常擲1900ms、停800ms，三尺寸實測總約2702–2703ms；立即略過、快轉持久、減少動態／不支援CSS3D回退，經典完全不出現骰子畫面。取消／重整／重送不重擲、不額外結算。
- 網路不等待動畫；單人Worker可先算，套用本手前只等待當前演出，可略過立即續行。新正式結算會收掉過時骰幕，先呈現棋盤交鋒，再播下一手，不讓動畫控制規則或握手。
- `battle-view.js/.css`以正式HP／技能／攻擊方向資料呈現原格厚圓棋、血條、短刺／盾／救援圈；先實補、同拍受擊、再死／升級／士氣。攻擊線只代表份額；實扣與血條來自正式ledger，不逐線扣血、不真的移格。
- 交戰約1.2秒，多棋並行，可跳過且不鎖下一手；可選快速／2D，重繪會還原同一時間軸，重整直接末盤。玩家開始新預覽會收掉舊鬼影。

純呈現新單方10組、原compact8組；戰鬥11組含49格168方向、互殺、先救後死、升級7/16→7/18、費0取消、焦點／重整／低動態／2D。滿盤headless完整約1.21秒，觀察到最大frame gap約50ms；是在共享CPU的Chromium合成測試，**不是實體手機FPS或流暢保證**。

實際整合4組：獨立瀏覽器身分＋真實加密loopback私人房，一端正常演出、一端快轉，骰果／HP／士氣／棋盤一致；雙擊只收一手，重整不重播；單人電腦背景已算完仍在自己骰幕結束後只下本輪一手；跨輪黑後手／黑先手是兩個事件。

可重跑：`npm run test:turn-dice`、`npm run test:battle-view`、`npm run test:cinematic -- /tmp/rework/cinematic`、`npm run test:weather-browser`、`npm run test:weather-network`。後者完成24輪48手、重整、再配新gameId／空盤50、不同profile拒絕。原線上回歸另驗聊天、暗招重整、遺失／重送／偽造、版本不相容與恢復提醒。

回退：骰子快轉或經典無骰；交戰選2D靜態。這些只改演出，不換HP／費用／規則。未安裝新框架或依賴WebGL；實體手機、不同裝置外網與真正低效能GPU仍未驗證。

## ④ 骰表、南牆與續玩

### 骰表：維持正式O

[跑前方案](WEATHER_EXPERIMENT_PREREGISTERED.md)／[數據](rework-results/weather-summary.json)。列舉雙方各兩顆共1296組，並列均值配對，未共用骰：

| 表 | 均值 | 方差 | 零修正 | 雙方絕對差≥3 |
| --- | --- | --- | --- | --- |
| 正式O（−3～+4） | 0.27778 | 1.86728 | 55.56% | 20.37% |
| C直接clip到−2～+2 | 0.19444 | 1.15664 | 55.56% | 7.41% |
| M均值配對診斷 | 0.27778 | 1.03395 | 63.89% | 4.63% |

M把C的總和4由−1改0，補回3/36均值；它也改零值比例，不是純方差實驗。C／M只在封存引擎中替換集中表，不加入公開profile或預設。

12個跑前盤面含逆風保將、順風槍、封口、同輪死亡、救援、跨75、末輪、備戰及原C7盾／D5槍位置；6組固定raw dice、432條分支、61542次全合法結算、45881次同版AI模擬。三表各72個壓力樣本的條件式無解均0，預註冊兩分支的嚴格排序反轉也均0；25%／80%門檻沒有分母，**不能判通過**。樣本沒有足夠鑑別力，不代表骰子不存在無解或有趣反轉。C／M讓AI改選15／72、20／72不能當策略改善。

結論：**不建議採用C；M只作診斷；正式O保留。** 缺少全局同骰序換手及真人證據，不靠降波動就宣布更好玩。

### 南牆：不採用本候選

[跑前方案](SOUTH_WALL_PREREGISTERED.md)／[40局摘要](rework-results/south-wall.json)。同一南牆A7盾、AI D1盾開局，10種子各換色、固定各身份骰序；同標準AI，只改前6輪爭中線初評。

| 指標 | 基準 | 提早中線候選 |
| --- | --- | --- |
| 局數 | 20 | 20 |
| 首次接敵中位輪 | 11.5 | 11 |
| 平均終止輪 | 23.85 | 23.75 |
| 南牆勝＋半和得分／20 | 7 | 5 |

只提早0.5輪，未達事先的3輪門檻，不採用。不能用這個固定填牆策略宣稱龜縮最強／最弱或規則鼓勵拖延，也沒拿缺棋譜的原19輪44:40當作已重現。

慢版runner只完成部分診斷局即暴露密集群重算耗時，原始樣本另存未混算；等價性能修正後，保留原種子、開局、骰序和門檻重跑完整40局。報告凍結source hash與最新引擎不同，差異是後續位置索引等價修正；目前引擎固定意圖重播40局952輪帳目一致。含正常64hex公開骰子證明的合成訊息尺寸估計最大105529bytes，低於原中繼131072上限；尺寸估計不是實際外網吞吐。

### 續玩：尚未測量

[下一輪真人安排](REPLAYABILITY_LOCAL_STUDY.md)。先打一局可自由停或再開，先觀察60秒實際行為，再問下一局想改哪手，核對第二局是否真的採用。代理被指派打滿、引擎棋力與「想再玩」回答都不當真人留存。沒有真人樣本，不能宣布更吸引人或更公平。

## 完整重跑入口與證據層級

使用既有Node依賴、Chromium及Playwright。環境未安裝時需如實標缺依賴：

```sh
export FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules
npm test
npm run test:rework-browser -- /tmp/rework/ui
npm run test:ai-browser -- /tmp/rework/ai
npm run test:turn-dice -- /tmp/rework/dice
npm run test:battle-view -- /tmp/rework/battle
npm run test:cinematic -- /tmp/rework/cinematic
npm run test:weather-browser -- /tmp/rework/weather
npm run test:weather-network -- /tmp/rework/weather-network
npm run test:decision-browser -- /tmp/rework/decision
npm run test:compact-browser -- /tmp/rework/compact
npm run test:waiting-browser -- /tmp/rework/waiting
npm run test:placement-browser -- /tmp/rework/placement
npm run test:online-browser -- /tmp/rework/online
npm run test:invite-browser -- /tmp/rework/invite
npm run test:afix-browser -- /tmp/rework/afix
npm run replay:tactical
npm run replay:historical -- /tmp/rework/historical.json
npm run replay:opening -- /tmp/rework/opening.json
npm run replay:dice
npm run replay:v0116
node scripts/capture-rework-baseline.cjs /tmp/rework/before-after
node scripts/analyze-ai-counterplay.cjs /tmp/rework/fixed-counterplay
```

長試驗的prepare/run、來源封存和不覆蓋計畫要求見各跑前方案。等價重播：

```sh
node scripts/check-ai-search-equivalence.cjs /workspace/fangcun-rework-qa/ai-levels /workspace/small-board-strategy/rules.js /tmp/rework/current-equivalence
node scripts/replay-wall-contract.cjs /workspace/fangcun-rework-qa/south-wall-optimized
```

外部完整證據 `/workspace/fangcun-rework-qa/`包含起始／最終工作樹與hash、先紅後綠、各命令原始log、各局骰序棋譜、雙端公開狀態及截圖。前版20局瀏覽器原始公開結果另保存壓縮fixture；本版固定意圖重播20局465輪，末盤與逐輪HP／士氣完全吻合，最大公開快照100999bytes。這些重播不增加新的瀏覽器或真人場數。

## 同盤前後截圖與最終回歸

以下在相同D4舊白將1HP、D5黑槍、白預覽F6槍的公開盤面拍攝，並核對棋子／士氣／輪次／草稿落點相同。前版從Git物件98defc2實際載入；這是受控畫面對照，不是單因素真人理解A/B。

| 視口 | v0.1.16前版 | 本地改版 |
| --- | --- | --- |
| 375×844 | [原畫面](assets/local-rework/375-before-v0.1.16.png) | [常駐舊將警告](assets/local-rework/375-after-local.png) |
| 1366×768 | [原畫面](assets/local-rework/1366-before-v0.1.16.png) | [戰鬥預覽](assets/local-rework/1366-after-local.png) |

[前後棋盤回看](assets/local-rework/1366-review.png) · [全畫面骰果](assets/local-rework/full-screen-dice.png) · [49格合成壓測](assets/local-rework/375-crowded.png)。後兩者分別是整合私人房畫面與純呈現合成資料，不混稱真人或實體手機。

最終凍結後回歸：144項單元，四視口操作，5個AI Worker情境，10個單方骰幕／8個原摘要／11個戰鬥呈現情境，4組完整演出整合，原決策27／窄版10／禁著6／等待7／再配12項與10次連續新房，原線上及邀請房、骰子雙端24輪，戰術／157歷史輪／開局／骰子分支重播。每項命令與退出碼保存在外部`final-checks.json`；任何失敗必須修正後重新凍結，不以這段清單代替實際輸出。

## 可提交部分與實驗／待驗分開

| 類別 | 內容 | 採用狀態 |
| --- | --- | --- |
| 可審查正式修正 | 官方終局排序、預覽／同格換兵／回看／重開確認、標準AI Worker、計算等價去重、正式資料驅動的骰子／3D血條及網路格式驗證 | 本地已實作，回歸通過；沒有提交 |
| 可在本地選的待驗分級 | 新手／進階／困難搜尋設定 | 機制有差異，強弱門檻未通過；預設標準，不宣稱排序成立 |
| 獨立實驗 | C／M骰表、早爭中線候選 | 都未採用，未進公開配對／正式表 |
| 待驗 | 公開不同裝置、實體手機、低效能GPU、真人難度／理解／自願續玩、原第10局完整棋譜 | 未驗證；不把本機雙端或模擬當替代 |

公開站及外部Nostr不在此環境允許清單，本批沒有公開實連。已測的是兩個獨立Chromium身分、真實加密loopback中繼，不冒充跨裝置或真人；沒有證據把原第10局末輪架盾認定為敗因，反向突刺樣本也未取得完整棋譜重算。

回退與發布：以遊戲設定關閉演出／回標準，不建議整包reset覆蓋他人工作。這份工作只在本地；後續是否拆分提交、發布仍需使用者明確授權。

IMPLEMENTATION STATUS：四批本地功能與獨立試驗已交付；正式數值不變，未提交／推送／合併／部署。

ACCEPTANCE STATUS：軟體正確性、UI、隔離雙端與呈現回歸通過；四級強弱排序未達門檻；兩種規則候選不採用；真人與真機仍待驗。

VERIFICATION FRESHNESS STATUS：最終檔案凍結後重跑受影響回歸；原120局與骰表試驗只對各自封存hash有效，後續等價驗證另列，沒有改寫原輸出或冒稱重新對戰。

## 本次檔案清單

- `CHANGELOG.md`
- `README.md`
- `ai-ui.js`
- `ai-worker.js`
- `battle-view.css`
- `battle-view.js`
- `decision-ui.js`
- `dice-view.css`
- `dice-view.js`
- `docs/AI_LEVELS_PREREGISTERED.md`
- `docs/LOCAL_REWORK_QA.md`
- `docs/REPLAYABILITY_LOCAL_STUDY.md`
- `docs/SOUTH_WALL_PREREGISTERED.md`
- `docs/WEATHER_EXPERIMENT_PREREGISTERED.md`
- `game.js`
- `index.html`
- `match-ui.js`
- `online.mjs`
- `package.json`
- `presentation-flow.js`
- `rules.js`
- `scripts/analyze-ai-counterplay.cjs`
- `scripts/analyze-weather-candidates.cjs`
- `scripts/capture-rework-baseline.cjs`
- `scripts/check-ai-difficulty-browser.cjs`
- `scripts/check-ai-search-equivalence.cjs`
- `scripts/check-battle-view.cjs`
- `scripts/check-cinematic-integration.cjs`
- `scripts/check-compact-browser.cjs`
- `scripts/check-online-browser.cjs`
- `scripts/check-rework-browser.cjs`
- `scripts/check-turn-dice-view.cjs`
- `scripts/check-waiting-browser.cjs`
- `scripts/compare-ai-levels.cjs`
- `scripts/compare-south-wall.cjs`
- `scripts/fixtures/browser-harness.cjs`
- `scripts/replay-dice-branches.cjs`
- `scripts/replay-v0116-contract.cjs`
- `scripts/replay-wall-contract.cjs`
- `style.css`
- `test/ai-levels.test.cjs`
- `test/ai-terminal.test.cjs`
- `test/fixtures/v0.1.16-browser-games.json.gz`
- `test/fixtures/weather-study-positions.json`
- `test/presentation-contract.test.mjs`
- `weather-flow.js`

截圖在`docs/assets/local-rework/`，試驗摘要在`docs/rework-results/`；兩個既有未追蹤檔案不在本次清單。
