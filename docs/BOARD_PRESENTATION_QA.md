# 骰子棋盤層、獨立交戰視窗與零份額假命中修正

> 本文件保留本地開發階段的狀態與原始證據；使用者後續已授權提交、合併與部署v0.1.18，見[發布驗收](RELEASE_QA_v0.1.18.md)。歷史來源雜湊及舊碼失敗紀錄不改寫。

2026-12-10（台灣）。**本地修正，未提交、未推送、未合併、未部署，未啟用公開快配。**

## 基準與範圍

- 從v0.1.17功能提交`04ce7c82b98aeeab4beee154bad5bded8ebdcfe5`開始，與已發布main合併`394c01f`同樹；獨立分支`fix/board-dice-battle-window`。
- 沒有適用AGENTS.md。保留原有未追蹤`docs/RULES_REVIEW_HANDOFF_2026-12-04.md`及`scripts/check-turn-rejection-browser.cjs`，不修改或納入交付。
- `rules.js`、`dice-round.mjs`、`weather-flow.js`、`online.mjs`、`game.js`、AI與`index.html`逐檔和HEAD位元組相同。正式骰表、公開時機、先後手、HP／傷害／士氣、技能費及勝負完全不改。應用仍v0.1.17、fc-rules-7／TianShi-D5及A-fix-D5。

## 實際修改

### 透明棋盤骰子

`dice-view.js/.css`移除全畫面底板、棋盤壓暗與body捲動鎖定。透明層用棋盤實際矩形定位，捲動、尺寸與位置變化持續追蹤；只有小型演出按鈕接受點擊，骰子及透明區域不攔截棋格。取消原本的Tab循環及Enter攔截，滑鼠和鍵盤能在骰子演出中預覽本手。

保留各方輪到佈陣各自兩骰、1900ms滾動＋800ms結果；標明白／黑方、兩骰、總和與攻擊修正（含＋0），結束後原有天時摘要仍可查。保留略過、快轉記憶、減少動態、六面正確停點與重整去重；取消時清理計時器、位置追蹤與事件監聽，不重新抽點。

### 獨立交戰視窗

`battle-view.js/.css`由原盤面箭頭層改為非模態「第N輪交戰」視窗。裁取參戰座標範圍重現格線與全部參戰圓棋，黑底白字／白底黑字，血條和座標保持可讀。槍兵方向短刺、圓棋突進退回、盾兵受擊與架盾、將軍及傷兵救援圈在小戰場內呈現，正式棋子不移格。

正常2600ms：原HP→先補血→同時交鋒與一次扣血→陣亡→升級與士氣。將死棋仍演出其正式正值攻擊；升級只把例如7/16改成7/18。多處交戰並行，沒有逐棋排隊。小視窗內提供略過、快速600ms及2D簡化1000ms；切換速度保留進度，切2D直接呈現正式結果，不倒回補血前重新扣一次。無交戰／技能效果不開框，撤回費或取消技能本身不強迫播放。

演出以gameId／變體／輪次去重，視窗不使用`showModal`、不設inert、不當作同步條件；重新繪製不重開，重整直接回正式盤面。關閉本視窗的控制會將鍵盤焦點回到原有可用控制。2D／低動態／不支援CSS3D保留座標、正式HP、費用、士氣與可讀結算摘要；不是空畫面。

### 零攻擊份額與夾擊

根因：舊`battle-view.js`以`share + flank > 0`決定畫線；正式`visual.attacks`末欄只是目標是否有夾擊的0／1旗標。於是share=0、flank=1也被畫成命中，播報還把旗標誤當來源加傷。

`presentation-flow.js`與`battle-view.js`兩層只接受**share>0**且可核對來源／目標的攻擊資料。零份額不出手、不畫線、不列攻擊播報。每個目標只建一個「有夾擊」標記，不把0／1顯示成「夾擊＋1」。箭線及攻擊份額不是實扣HP；血條只從正式`healed`更新到`after`一次。缺來源資料的舊紀錄只演出目標受擊與HP，不猜攻擊者。

## 先紅後綠的正式案例

第6輪、TianShi-D5、白黑各50，白天時0、黑−3；黑C3盾／C5槍，白D3盾／C4盾滿血，雙方略過、不放技能。規則原樣輸出對C4的`[C3,0,有夾擊]`及`[C5,3,有夾擊]`，C4正式14→12。

以相同腳本、相同規則，透過測試路由載入v0.1.17的舊呈現檔：因C3→C4仍畫線而**確實失敗**。工作樹修正後通過。此為受控測試，不是新增公開版跳關入口；完整畫面與原始正式ledger另存證據目錄。來源旗標、引擎傷害及HP舊預期不改寫。

可重跑：

```sh
npm test
npm run test:board-cinematics -- /tmp/board-cinematics
node scripts/check-board-cinematics.cjs /tmp/flank-after --flank-only
FANGCUN_PRESENTATION_BASELINE=04ce7c82b98aeeab4beee154bad5bded8ebdcfe5 node scripts/check-board-cinematics.cjs /tmp/flank-before --flank-only # 預期失敗
npm run test:battle-view -- /tmp/battle-view
npm run test:turn-dice -- /tmp/turn-dice
npm run test:cinematic -- /tmp/cinematic
npm run test:battle-window-network -- /tmp/dual-speed
npm run test:weather-network -- /tmp/weather-network
```

## 驗收層級與結果

最終16組命令全部退出0；另補跑雙Chromium程序驗收亦通過。144項單元測試0失敗／0跳過；棋盤6組、交戰13組、骰子10組。實際命令、退出碼、耗時及來源SHA見[驗收JSON](rework-results/board-presentation.json)。外部完整輸出：`/workspace/fangcun-board-presentation-qa/`。Playwright可由`FANGCUN_TEST_NODE_MODULES`指定既有測試環境，未安裝新產品依賴。

- 桌機1366×768與375×844：骰子矩形跟棋盤對齊，底板透明、無壓暗、棋格滑鼠／Enter可操作；停點與已確認骰果一致。獨立交戰視窗實際有圓棋、動作、血條與HP；測量CSS動畫與不同時刻位移，不只檢查箭頭數。
- 純呈現另含540寬、六面停點、去重、快速記憶／退出、低動態與無CSS3D；交戰含49棋／168正值方向的**合成壓力盤**、多人集火、互相陣亡、救援後陣亡、升級不回血、費0取消、無交戰、重繪／重整及鍵盤焦點。
- 兩個分別啟動的Chromium程序、各自獨立身份走真實加密私人loopback：主端正常3D、客端2D；同局骰果／棋盤／HP／士氣逐項一致。客端在主端動畫未結束時完成下一手，主端即收到；略過、雙擊確認、兩端重整後，兩輪只有四個actionId及兩筆結算，沒有重擲、重扣或等對方動畫。
- 原144項規則／網路單元測試、24輪48手的雙端天時流程與重整／再配、既有決策／窄版／等待回歸、戰術與舊棋譜重播分開執行；未把重播稱為新增實玩。

正常骰子三尺寸實測2720–2732ms；交戰三尺寸2602.5–2616.9ms，49棋合成盤2608.4ms、最大frame gap33.4ms。這些是共享CPU環境的動畫觀測，不是手機FPS。

本次只有實際headless Chromium及CSS視口模擬。**未驗證：實體手機／觸控、真機GPU與FPS、公開中繼跨裝置連線、真人是否更易理解或更想續玩。** 合成盤的frame gap與播放耗時只代表本測試機，不能用來宣稱手機流暢度。沒有做兵種平衡或新AI強弱試驗，因本次沒有改那些規則。

## 截圖

[修正前零份額假命中](assets/board-presentation/before-zero-share.png)；與下方正式14→12、無C3→C4的修正後畫面對照。

- 桌機：[棋盤骰子](assets/board-presentation/1366-dice-result.png)／[獨立交戰](assets/board-presentation/1366-battle-attack.png)。
- 窄畫面：[棋盤骰子](assets/board-presentation/375-dice-result.png)／[獨立交戰](assets/board-presentation/375-battle-attack.png)。
- 順序：[先救援](assets/board-presentation/375-heal-before-death.png)／[同時陣亡](assets/board-presentation/375-simultaneous-deaths.png)／[升級不回血](assets/board-presentation/375-promotion-no-healing.png)。

## 副作用、回退與下一步

交戰視窗會暫時覆蓋部分正式盤面，但不鎖網路與另一端操作；可即時略過。正常交戰比v0.1.17原本1.2秒更長，提供600ms快速與2D。骰子控制小塊文字會遮到局部格線，透明區域仍可操作，沒有整盤底板。49枚參戰時資訊仍密，應另以實體手機驗讀；不以合成盤通過聲稱人人看得清。

產品只改五個呈現檔；其他變更為測試、命令與報告。回退可只還原這五檔，不需換規則、房間協定或棋局資料。後續建議先用兩台實體裝置私房驗骰子跟隨／觸控及各自快轉，再做少量真人的「能指出受傷來源和下一手」理解測試；不先開公開快配實驗。

**IMPLEMENTATION STATUS**：本地呈現修正完成；正式規則與版本不變。

**ACCEPTANCE STATUS**：144項單元測試、16組回歸及另補雙Chromium程序驗收通過；公開實連與真機待驗。

**VERIFICATION FRESHNESS STATUS**：測試對應本分支呈現來源SHA，沒有沿用舊版通過項冒充本次結果。
