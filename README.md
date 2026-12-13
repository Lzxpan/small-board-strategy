# 方寸兵略

《方寸兵略》是支援桌面與手機瀏覽器的 7×7 回合制網頁棋戰遊戲。

## v0.1.25 第一章任務通關

[進入遊戲](https://lzxpan.github.io/small-board-strategy/?v=0.1.25)　·　[通關條件、對照與截圖](docs/RELEASE_QA_v0.1.25.md)

江湖闖關仍可直接打贏對手。新開的第 1、3 關多了一條拿 1 枚戰印的路。達成任務即可前往下一關，對戰勝負照實記錄。想挑戰更多戰印，可以再戰取勝。

- **學習接氣**　首輪下 A2 盾，讓 A1 和 A2 兩盾都活過首輪，再撐到第 6 輪裁決。若黑將堵住 B2，雙盾仍可能存活，但只剩 A3 一氣，這輪拿不到解圍分。
- **鐵壁門主**　在至少 6 個不同回合拿到連氣或解圍分，撐到第 16 輪裁決時保有至少 20 士氣。點結算頁的改手建議，可以對照實戰前後盤。
- 任一方士氣到 0 或 100 時仍按原規則決勝，沒有額外的任務通關。舊存檔沿用開局條件，重開本關就能用新任務。第 2 關、第 4–9 關與 24 輪對照局維持原設定。

## v0.1.24 黑白軍陣

[進入遊戲](https://lzxpan.github.io/small-board-strategy/?v=0.1.24)　·　[直接對戰電腦](https://lzxpan.github.io/small-board-strategy/?v=0.1.24&play=1)　·　[兩軍辨識快測](https://lzxpan.github.io/small-board-strategy/docs/teams-v0.1.24/index.html)　·　[重播與驗收](docs/RELEASE_QA_v0.1.24.md)

![第 21 輪兩方佈陣完成，左圖為舊版，右圖為白甲圓牌和黑甲切角牌](docs/teams-v0.1.24/before-after.png)

- 白方穿白甲，背後是白色圓牌。黑方穿黑甲，背後是黑色切角牌。左圖是舊版，右圖是新版。
- 看「你執白／你執黑」確認自己的陣營。點棋或用 Enter、空白鍵查看敵我、座標、當前 HP 與共用氣，再點一次收起。金框標出對手最近一手仍在場的落子。
- 兵種與 HP 繼續使用「盾 14」「槍 9」短標記。預覽裡的血條表示入場時的 HP，預計交戰後的 HP 看「戰鬥預覽」。
- 逼氣和包圍列出得分方與對方棋子。規則、AI、骰表及連線協定維持原版。

## v0.1.23 虎將、熊貓盾兵與赤狐槍兵

[進入方寸兵略](https://lzxpan.github.io/small-board-strategy/?v=0.1.23)　·　[直接對戰電腦](https://lzxpan.github.io/small-board-strategy/?v=0.1.23&play=1)　·　[第三關 24 輪對照](https://lzxpan.github.io/small-board-strategy/?v=0.1.23&trial=gate3-24)　·　[驗收、對照與截圖](docs/RELEASE_QA_v0.1.23.md)

[![赤狐突刺與熊貓架盾](docs/warriors-v0.1.23/clash.webp)](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/clash.mp4)

[看 10 秒有聲交鋒](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/clash.mp4)　·　[新配樂](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/new.mp3)　·　[上版對照](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/old.mp3)

- 在主選單點喇叭開聲音。設定裡可以分別調整古風戰樂和戰場音效。新配樂增加阮、揚琴、笙、板、鈸，戰況越緊張，節拍越快。
- 看黑白盔甲和底牌形狀分辨陣營。交戰時，虎將揮扇救援、熊貓舉盾、赤狐突刺。雙方同時出手，格位看角色頭頂的座標。可略過、快轉或切換 2D 簡化。

## 全局戰報

- 在「戰報／更多」打開「逐輪戰報與棋步」，按「首輪」或選輪次。可回看該輪盤面、追查士氣收支，複製全文或下載文字檔。資料從第 1 輪依序匯出。
- 主選單的「歷史戰報」保留此瀏覽器最近 20 場正式完賽和另 20 場對照局。舊版未留存的對局無法補回。重要戰報請先下載，清除網站資料會移除歷史。

## 戰鬥預覽與鐵壁門主

- 確認前先看新棋預估 HP 和舊棋死活。畫面會標明是否已納入對手佈陣，基準一律假設對手不放技能。單人另檢查本輪合法反制。只有原本預估能活的棋可能因此倒下時才會警告，電腦實際走法仍由 AI 自行決定。
- 第二關可以試選 C5 槍，再改 D6 盾，對照預估傷害和反制提示。捲離頁首仍可看輪次、行動方與士氣。網路雙人不執行反制搜尋。
- 新開第三關打 16 輪。舊有 24 輪第三關可在原分頁續打並通關，再戰改用 16 輪。上方 24 輪對照連結可直接試玩，使用獨立暫存，不會給戰印或解鎖。自由對戰和網路雙人維持 24 輪。
- 第一次玩可選「江湖闖關」。第一關只有六輪，試著把 A1 的白盾接出來，再想辦法拿到三枚戰印。每章先打兩個短局，再挑戰關主，第一章經典無骰，第二、三章加入天時。勝出解鎖下一關，重打可補齊戰印。
- 通過第一、四關各得一點修習，可替一種棋增加 1 點 HP，每種至多一點。進場前攜帶一式武學，每局最多成功施展一次。修習和武學只用於闖關。藏經閣可檢視收藏、重配及匯出／匯入本機進度。若換裝置或清除網站資料，請先匯出備份。
- 右上角喇叭開啟聲音，設定可分調音樂、音效與演出。瀏覽器原生合成，不下載歌曲。水墨山景為生成插畫，標題使用 [Ma Shan Zheng 授權字型](assets/MaShanZheng-OFL.txt)的四字子集。
- AI 會比較接氣、逼氣和保護殘兵，困難會評估未知天時帶來的風險。四級皆只取公開資訊。配對實驗中高一級平均得分均達六成，三組信賴區間仍觸及或跨過五成。

## 歷史版本 v0.1.19 四級跨輪 AI

四級分別預演 **1／2／3／4 輪**（含當輪結算），新手／進階在有合適次佳部署時以 **35%／15%** 機率選它，標準／困難不刻意失誤。未來每輪比較有限候選與回應；未來骰子一律作中性假設，不預知實際骰果。保留盾／槍／將候選，修正開局只剩將軍可比較的裁切。重整不重新抽 AI 失誤；各分頁的再戰難度互不覆蓋。

規則、兵種、費用、骰表及網路協定不變。本版供公開試玩：120局引擎配對僅進階對新手達到強弱門檻，標準／困難排序尚未達標。搜尋更深不等於已證明更強；成對結果、實際瀏覽器驗收與限制見[四級 AI 驗收](docs/AI_DEPTH_QA.md)／[v0.1.19發布驗收](docs/RELEASE_QA_v0.1.19.md)。[上一階段研究](docs/DIFFICULTY_FOLLOWUP_v0.1.18.md)保留當時結果。

```sh
npm run test:ai-depth
npm run test:ai-repeatability -- /tmp/ai-repeatability
npm run study:ai-depth -- /tmp/ai-depth-tactics
npm run compare:ai-depth -- /tmp/ai-depth-pairs prepare
npm run compare:ai-depth -- /tmp/ai-depth-pairs run
npm run playtest:ai-depth -- /tmp/ai-depth-games
```

## v0.1.18 演出修正

骰子改為透明棋盤層；交戰改為獨立小戰場，並排除零攻擊份額的假命中。只改呈現，不改正式規則。[發布驗收](docs/RELEASE_QA_v0.1.18.md)／[開發驗收與截圖](docs/BOARD_PRESENTATION_QA.md)。

## v0.1.17 改版

本版以v0.1.16為基準，正式骰表、兵種、技能費及勝負不變；新增官方終局優先的AI選招、常駐戰鬥預覽、同格換兵、公開盤面回看、背景AI搜尋、單方全畫面骰子、原格3D交鋒與血條。應用版本為v0.1.17；規則協定fc-rules-7及房間協定2不變。

**四級搜尋設定已有實作，但三組120局成對試驗都未達強弱排序門檻。** 標準保持原預算，其他級別標待驗；不把更耗時當更強。−2～+2骰表與提早接戰傾向只在獨立腳本研究，沒有採用到正式設定。

[v0.1.17發布驗收](docs/RELEASE_QA_v0.1.17.md) · [四批本地交付紀錄](docs/LOCAL_REWORK_QA.md) · [AI跑前方案](docs/AI_LEVELS_PREREGISTERED.md) · [骰表跑前方案](docs/WEATHER_EXPERIMENT_PREREGISTERED.md) · [南牆跑前方案](docs/SOUTH_WALL_PREREGISTERED.md) · [真人續玩安排（未執行）](docs/REPLAYABILITY_LOCAL_STUDY.md)

```sh
npm test
npm run test:rework-browser -- /tmp/fangcun-rework/ui
npm run test:ai-browser -- /tmp/fangcun-rework/ai
npm run test:turn-dice -- /tmp/fangcun-rework/dice
npm run test:battle-view -- /tmp/fangcun-rework/battle
npm run test:cinematic -- /tmp/fangcun-rework/online
npm run replay:v0116
```

這些測試命令只做驗收，不接公開快配；合併main後由GitHub Pages發布。引擎試驗與真人結果分開；公開跨裝置、真機效能與真人自願續玩仍待驗。

## 版本與遊戲

- 現行版本為 **v0.1.25**，規則協定 `fc-rules-8`、房間協定2。新增預設的「天時骰子（試玩）」`TianShi-D5`；「規則 → 本局規則」可切回經典無骰 `A-fix-D5`。切換會重開，兩種規則不互相配對。
- 本輪見 [v0.1.25 第一章](docs/RELEASE_QA_v0.1.25.md)。前版見 [v0.1.24 陣營辨識](docs/RELEASE_QA_v0.1.24.md)。前版見 [v0.1.23 驗收](docs/RELEASE_QA_v0.1.23.md)。前版見 [v0.1.22 戰報與配樂](docs/RELEASE_QA_v0.1.22.md)、[v0.1.21 驗收](docs/RELEASE_QA_v0.1.21.md)。前版見 [v0.1.20 驗收](docs/RELEASE_QA_v0.1.20.md)。前版：[v0.1.19發布驗收](docs/RELEASE_QA_v0.1.19.md)。前版：[v0.1.18發布驗收](docs/RELEASE_QA_v0.1.18.md)。前版：[v0.1.17發布驗收](docs/RELEASE_QA_v0.1.17.md)、[v0.1.16骰子與3D動畫驗收](docs/RELEASE_QA_v0.1.16.md)、[下一批真人測試](docs/DICE_PLAYTEST_v0.1.16.md)。前版：[v0.1.15發布前驗收](docs/RELEASE_QA_v0.1.15.md)；[前版驗收](docs/RELEASE_QA_v0.1.14.md)、[下一批可讀性與再玩測試](docs/DECISION_PLAYTEST_v0.1.14.md)。本次隔離雙端已驗，公開跨裝置與真人續玩仍待實測；部署結果以對應合併提交的GitHub Pages工作流程為準。
- 連線修正歷史：[v0.1.13取消校時門檻](docs/CLOCK_INDEPENDENT_QA_v0.1.13.md)、[v0.1.12失敗復盤](docs/NETWORK_POSTMORTEM_v0.1.12.md)。
- 前一版的修正與重現紀錄：[v0.1.11邀請房握手驗收](docs/INVITE_HANDSHAKE_QA_v0.1.11.md)。該版公開雙端結果為NOT VERIFIED。
- 公開測試網址：<https://lzxpan.github.io/small-board-strategy/>
- 遊玩入口有 **江湖闖關**、**自由對戰**（對戰電腦）、**網路雙人**。舊版儲存的本機雙人設定會自動轉為對戰電腦。
- 一般對戰最多 24 輪，闖關依關卡為 6、8、16 或 24 輪。白黑先手逐輪交換。
- 版本歷程：[CHANGELOG.md](CHANGELOG.md)
- 先手問題的逐步核對、反制棋譜與不採用的輪序實驗：[先後手分析](docs/INITIATIVE_REVIEW_v0.1.10.md)。選序抽籤只分配角色，不代表已修好平衡。
- 已完成：[盾兵／槍兵陣亡統一扣5士氣](docs/NEXT_FIXES.md)。
- v0.1.10規則與操作驗收：[RELEASE_QA_v0.1.10.md](docs/RELEASE_QA_v0.1.10.md)。

每方每輪只確認一次：先預覽部署一枚棋、撤回將軍或略過佈陣，再暗選一項技能或不放。完成佈陣後預設為「本手不施放」，換棋步會重新檢查已選技能；唯一合格施放者可自動選定，救援目標由玩家點選。確認摘要會列出技能、座標與預計費用。對手先看到佈陣；雙方確認後才揭露技能並結算。新下或重派的棋本輪可連氣、攻擊和受攻擊，但不能施放技能或當技能目標。

介面會自動選唯一合格施放者，**救援目標仍須明選**。選兵放在直式棋盤上方，詳細資料從「本手明細／戰報／更多」開啟；桌機及橫向的確認區位於棋盤旁保留欄，直式隨操作區捲動且不遮棋；選施放者或目標時會帶回棋盤。棋上 HP 標籤顯示當前值，點棋或可讀棋格名稱提供完整 HP 上限。技能與撤回若使士氣跨過 75，確認前會說明全軍攻擊加成的變化。

完成佈陣預覽後，即使不放技能，也能查看目前棋步的條件傷害。點棋選擇查看對象，青框標示預估對象、虛框標示攻擊來源；展開可見各來源分配、夾擊總加成及一次防禦扣除。同一區域列出氣位、可部署狀態及包圍計分條件，唯一氣位以「氣」標記。預估只依公開佈陣與你的技能，假設對手不放技能；後續佈陣／暗招仍可能改變死活與得分，不是最佳手推薦。

結算先凍結合法技能、費用與戰力士氣，再同時治療、按治療後 HP 分配攻擊餘數，最後同時扣血。AI 使用共用實補量；同評分優先較低士氣支出，重派評估增加相鄰敵方部署壓力與下一輪支援。

三項修正的發布前本機紀錄與重跑方式：[等待、窄螢幕及禁著回饋驗收](docs/LOCAL_QA_WAIT_LAYOUT_PLACEMENT.md)。該紀錄保留當時未提交狀態；後續由使用者授權發布為v0.1.15，正式數值及協定不變。

## 規則摘要

- 棋子為將軍、盾兵與槍兵，正交相鄰形成棋群並共享氣；戰鬥在交戰棋群間自動結算。
- 點棋可查看正交連接的整串棋及共用氣；只剩一氣的棋群會醒目標示。選空格預覽後可查看受影響棋群、氣數變化和可能的包圍分數。預覽不會改動正式盤面或分數，且不會讀取未公開技能。
- 盾兵：ATK 3／DEF 3／HP 14；槍兵：ATK 6／DEF 1／HP 10。兩者陣亡均扣己方5士氣，擊殺均得3；槍兵原扣6的歷史預期另行保留。
- 將軍每局一名，初始 Lv.1、ATK 5／DEF 2／HP 16。將軍參與擊倒 2 名與累計 5 名敵方小兵時升級；只可撤回與原棋重派。
- 槍兵可耗 5 士氣突刺，盾兵可耗 4 架盾，將軍可耗 5 救援相鄰友軍。合法技能先結算，再進行同時普攻。
- 零氣接敵可形成包圍並得士氣；擊倒、包圍及士氣歸零／達 100 都會影響勝負。第 24 輪以士氣和活棋總 HP 裁決。
- 前線連氣 +2 要求新落子接上相鄰舊友棋，兩者存活，有一方接敵且棋群至少兩氣。救起一氣接敵舊友棋時改得解圍 +5。兩項不疊加，同一枚落子整局只領一次。
- 敵方舊棋因本手被壓至一氣，戰後存活且接敵可得逼氣 +3。零氣包圍接敵敵棋且存活可得 +6，已收逼氣的只補 +3。陣亡只算擊殺。每方每輪棋形收入合計至多 +10，按包圍、解圍、逼氣、連氣及棋子 ID 排序，達上限仍記錄，撤回重派不重置。當輪收入不能預支。
- 兩種公開規則都採用上述計分。天時只改本輪攻擊，舊版及不同變體不能配對。
- 士氣戰報拆分撤回費、技能費與戰鬥戰果；技能按鈕旁會說明無法施放原因，突刺／架盾也會提示落空不扣費。
- 輪次結算卡保留上一輪士氣結果，明示下一輪的先後手；電腦新落子會在棋盤標記，戰報按輪分組。
- 電腦候選加入封最後一氣、替友軍接氣、交戰與解圍；重派會評估近期撤回紀錄與低血量將軍再次投入的風險，不設玩家冷卻，也不固定兵種比例。
- 電腦不再重複獎勵貼近敵人的槍兵，並在最多三個小兵候選位置保留另一兵種，讓能替將軍分火的盾兵進入回應搜尋。這是AI估值與裁切修正，沒有額外士氣、HP或傷害。
- 完整數值集中於 [rules.js](rules.js)，遊戲內「規則」提供操作摘要。

## 天時骰子與3D動畫

每輪開始，白黑**各自擲兩顆六面骰**，雙方結果公開後才開放佈陣。兩方結果獨立，偶爾相同屬正常；不使用同一總點數統一增減。

| 兩骰總和 | 2 | 3 | 4 | 5–8 | 9 | 10 | 11 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 本輪己方全軍攻擊 | −3 | −2 | −1 | 0 | +1 | +2 | +3 | +4 |

修正包含新下／重派棋；支援、氣、技能及士氣加攻全部相加後，總攻擊最低1。HP、防禦、治療、費用、將軍升級、包圍與擊殺計分不變。下一輪重擲，不累積，重整及重連保留同局同輪已鎖定的骰面。單人也保存本分頁棋局；清除儲存資料或關閉分頁後不承諾續局。

原生CSS 3D骰子按行動方在透明棋盤層播放，預設每方擲 1200ms、停 600ms，完整演出擲 1900ms、停 800ms，可立即略過並記住快轉。動畫只播放已確定的結果，結束與否不觸發落子、扣費或結算；同輪重繪不重播。減少動態、不支援3D或背景頁改用靜態結果。雙方骰果仍在第一次落子前鎖定公開，演出結束保留摘要，點「骰面」可展開。獨立交戰視窗一般約 1.6 秒，重要交鋒約 2.4 秒，先救援、再同時交鋒與扣血，最後顯示陣亡、升級與士氣；可略過、快速 500ms 或 2D 簡化 900ms，不逐棋排隊。零攻擊份額不演出命中，每個目標只標一次「有夾擊」。

網路使用雙方各自的加密安全亂數，先承諾再揭露，雙端以同一公開證明推導兩個獨立顏色的骰面並驗證；任何一方不能在看到對方亂數後換自己的承諾。尚未公開的亂數不進公開狀態／診斷。未收到完整證明時等待，不補擲。這不防止修改客戶端的玩家故意中斷對局，也沒有新增超時判負。

兩顆公平骰的負／零／正修正機率為6／36、20／36、10／36，平均修正為+10／36；此表略偏正值，依使用者指定保留，不代表雙方必定獲得等量增益。已完成10局經典＋10局骰子的正常瀏覽器按鈕自動操作，**不是20局真人實玩，也未證明更耐玩或公平**。下一步請用真人交叉換規則，觀察是否因天時改棋種／落點，以及是否自願再開。

```sh
npm run test:weather-browser -- /tmp/fangcun-dice/browser
npm run test:weather-network -- /tmp/fangcun-dice/network
npm run test:weather-ui -- /tmp/fangcun-dice/ui
npm run test:weather-view -- /tmp/fangcun-dice/view
npm run playtest:dice -- /tmp/fangcun-dice/20-games
npm run replay:dice
```

前五項使用真實Chromium及私有loopback中繼，不使用公開快配；最後一項是兩個留存位置、四條固定意圖的引擎分支。每次20局重跑使用新安全亂數，不保證重現同一比分。已留存的比較摘要見 [20局紀錄](docs/DICE_20_BROWSER_v0.1.16.json)。

## 網路雙人

可快速配對，或建立私人邀請房、分享邀請連結／邀請碼。預設透過公開 Nostr 中繼，以加密 WebSocket 傳送棋步，不建立 WebRTC 資料通道，因此不需要 TURN、玩家帳號或本專案自架伺服器。雙方需保持遊戲頁開啟。網路佈陣與技能承諾分開傳送，技能在雙方確認後才揭露；規則版本不相容時不會配對。

`online-config.js` 集中選擇傳輸及公開中繼位址，預設 `transport: 'relay'`。訊息使用 NIP-44 加密、Nostr 簽章與房間證明，並加上分片、收件確認、重試及去重。中繼能看到連線與房間標籤等中繼資料，但沒有接收者私鑰就不能解讀棋步內容。對戰中的玩家仍依既有承諾／揭露流程看到對方資料。公開中繼可能拒絕、限流或中斷，並無可用性保證；目前環境不能存取外部中繼，仍待兩台裝置驗收。沒有開通付費服務。

v0.1.13不再用兩端UTC差值判斷能否進房，也不要求時間服務、額外帳號或校正系統鐘。新對手先回答本次房間的隨機挑戰，簽章及房間證明通過才入席；離線的歷史出席包不能占位。訂閱不按設備時間篩選，快配不比較跨設備入列時間。心跳、重試與等待只看各自設備的經過時間。房間協定升為2，舊版不混配；雙方須重新載入v0.1.13並重新配對／建房。規則與技能保密方式不變。

每個分頁各占一席；重新整理時從該分頁恢復暫時身分。快速配對須雙方互相確認，保留大廳到私人房握手完成。v0.1.12改為找房90秒、握手60秒後提醒；房間與重試繼續保留，可取消，不再因逾時自動關房。本版協定為 `fc-rules-7`，可選 `TianShi-D5` 或 `A-fix-D5`，只配同變體；舊v0.1.9為`fc-rules-5`／`A-fix`，不混局、不熱換舊局。重新快配保留網路模式，以新的佇列票券建立新 gameId；取消與退出會隔離舊回呼並清理本頁對局。斷線等候 30 秒不會自動判負，可明確離開。測試方式與限制見 [NETWORK_TESTING.md](docs/NETWORK_TESTING.md)。

保留 `transport: 'webrtc'` 作為明確選擇的替代設定；它仍需可用 TURN 才能處理受限網路，設定見 [TURN_SETUP.md](docs/TURN_SETUP.md)。正式預設不會呼叫 TURN 或其憑證／付費 API。

## v0.1.10開局與聊天

配對及版本驗證後，雙方選「我要先手／我要後手」再確認；互補即分配，相同則先承諾、後揭露各自隨機值，共同抽籤並雙端核對。先手拿白棋、主機不固定白方；選序沒完成不能落子。重新整理保留已鎖定選擇，沒有超時判負。對戰電腦維持玩家白方。

配對夥伴可在選序、棋局及終局聊天。訊息走同一加密中繼，每則最多300字元、每秒2則；本頁保留最近100則，重整可恢復已收到的紀錄，離開或新局清除。聊天不改棋局、不自動分享技能；不保證補回離線時未收到的聊天。

確認摘要顯示費後士氣和實補量；條件傷害估算明示未計對手暗招／後續部署。每輪保存已揭露的部署、技能、HP及士氣帳，終局可展開兩個士氣差變化最大的回合與前後輪；不是最佳手推薦。

## 開發與驗證

```sh
npm ci
python3 -m http.server 4173
npm test
npm run replay:tactical
npm run compare:morale
```

v0.1.14新增驗收與私人素材：

```sh
npm run test:decision-browser -- /tmp/fangcun-v0114/browser
node scripts/capture-decision-baseline.cjs /tmp/fangcun-v0114/before
node scripts/make-decision-study.cjs /tmp/fangcun-v0114/private-study
```

私人素材只控制提示呈現，沒有公開快配A/B模式；生成截圖與測試題不代表已完成真人測試。環境預裝Playwright時沿用下方的`FANGCUN_TEST_NODE_MODULES`設定。

v0.1.10可重跑的本地驗證：

```sh
npm test
npm run replay:tactical
npm run replay:historical -- /tmp/fangcun-afix-qa/history-comparison.json
npm run compare:afix -- /tmp/fangcun-afix-qa/compare.json
npm run test:online-browser
npm run test:afix-browser -- /tmp/fangcun-afix-qa
npm run test:v0110-browser -- /tmp/fangcun-v0110/browser
npm run replay:opening -- /tmp/fangcun-v0110/opening-counterplay.json
npm run compare:opening -- /tmp/fangcun-v0110/ai-comparison.json ai
npm run compare:opening -- /tmp/fangcun-v0110/death-comparison.json death
npm run compare:initiative -- /tmp/fangcun-v0110/initiative.json
FANGCUN_OPENING_SET=controlled npm run test:v0110-browser -- /tmp/fangcun-v0110/browser-controlled
```

瀏覽器腳本自行啟動 loopback HTTP 與真實加密 Nostr 測試中繼，不進入公開配對。需要 Playwright 與 Chromium；使用環境既有安裝時可設 `FANGCUN_TEST_NODE_MODULES`、`CHROMIUM_PATH`。未安裝時應列為未跑，不把引擎測試當瀏覽器驗收。

`replay:historical` 保留附件的原引擎及 102＋55 輪舊輸出，另外比較各歷史輪次的固定意圖；不代表修錯後重打 13 局。歷史資料的 SHA-256 與來源提交在 `test/fixtures/v0.1.8/manifest.json`。

以下是v0.1.9歷史候選比較，不代表v0.1.10的採用狀態。`compare:afix` 比較 A-fix、S-stack、D5、No75，五種策略各四個種子，每組交換顏色及先後手，共 160 局引擎模擬。S-stack 只改包圍先記帳與同輪擊殺疊加，D5 只改槍死亡 −6→−5，No75 只關閉高士氣加攻；其中D5的同扣5已納入v0.1.10，其餘變體不在介面或公開網路啟用。接氣收入暫緩。舊 B/C 僅保留供舊測試使用，不屬於這批候選。

開啟 `http://localhost:4173`。網路模式需 HTTPS 或 localhost，並可連上公開 Nostr 中繼。公開遊戲仍是靜態檔案，`npm ci` 的套件供開發、建置及測試使用。`npm run build:relay` 以鎖定版本的 nostr-tools／esbuild 重建 `vendor/nostr-crypto.mjs` 及授權說明，發布時不需要安裝套件或執行伺服器。

`npm run compare:morale` 僅供舊 B/C 診斷，使用目前引擎另存到 `/tmp/fangcun-legacy-ab-c-current-engine.json`（可傳入輸出路徑），不覆寫歷史 v0.1.4 報告。本輪候選應使用 `compare:afix`。兩者都是引擎模擬，不代表瀏覽器或真人實玩。

`compare:opening`每組交換兩個策略的先手角色後重新搜尋，種子先雜湊，避免相近整數種子的首個亂數都落進同一開局。`ai`比較同扣5下的舊／新AI各40局；`death`用同一個凍結AI比較舊扣6／新扣5各40局。新AI會額外保留有限的異兵種候選，因此配置上限相同不代表實際搜尋節點相同。`compare:initiative`固定五種雙方開局，各兩個種子並交換先後手，共20局；它控制開局，不強迫後續照棋譜下。

`replay:opening`重播同盤換序的傷害、替敵方分火的反制，以及只改黑方第2輪一手便翻轉勝負的兩條完整舊AI棋譜。這些是規則與策略反例，不能證明完美對弈下的公平。`test:v0110-browser`以兩個獨立瀏覽器身分及加密loopback中繼操作選序、聊天、10局完整對戰與再配；`FANGCUN_OPENING_SET=controlled`改為五種固定開局各換色一次。自動策略只讀公開盤面，不能冒充小點、真人或跨外網驗收。

## 修正後的發布流程

2026-12-11使用者指示：「請提交、合併、部屬，未來請直接執行這項，沒部屬我也無法測試。」本專案已授權修正完成後直接提交功能分支、合併main並確認GitHub Pages部署；回報版本、網址與已知限制。若後續任務明確要求只做本地或暫不發布，依該次限制執行；保留他人工作，不將無關檔案混入發布。
