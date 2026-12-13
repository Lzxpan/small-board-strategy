# 方寸兵略 v0.1.23 ｜ 三軍交鋒

2026-12-13 · 由 v0.1.22（e607835）更新 · fc-rules-8 · 房間協定 2

[進入遊戲](https://lzxpan.github.io/small-board-strategy/?v=0.1.23) · [有聲交戰短片](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/clash.mp4) · [新配樂](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/new.mp3) · [v0.1.22 對照](https://lzxpan.github.io/small-board-strategy/docs/warriors-v0.1.23/old.mp3)

![赤狐突刺對熊貓架盾，攝自第 5 輪](warriors-v0.1.23/clash.webp)

## 角色與節奏

- 虎將軍揮扇施放救援，熊貓盾兵舉盾承擊，赤狐槍兵蓄力前刺。棋盤看黑白底座、兵種字牌及 HP。小規模交鋒讓雙方角色面對面，實際格位看頭頂座標。大規模交戰按原盤上有參戰者的行列排列。
- 每位角色由 Blender 程式建模，頭、四肢、披風與裝備分別擺姿。每種 30 格，含待機、蓄力、出手、受擊、倒下和施法。瀏覽器用預先渲染的透明圖集播放，沒有即時 3D 引擎依賴。角色圖鑑與山關背景用原創生成插畫。小圖先顯示，圖集可用後再換為連續動作。減少動態和 2D 簡化保留靜態角色、戰果與數字。
- 只有正式紀錄中攻擊份額大於零的來源能前衝。分火者做一次動作，軌跡保留各個有效方向。多人打同一目標時只更新一次 HP。缺來源的舊紀錄只顯示受擊，沒有臆測的攻擊動作。
- 速度依戰況從 100、114、132 到 148 BPM，原版依序為 84、96、108、128。每段 64 小節，戰況改變後在小節線續奏。新加入阮、揚琴、笙、板和鈸，配合簫、笛、二胡、琵琶、箏、鼓與鑼。全部聲音由 Web Audio 合成。
- 普通碰撞疊合瞬間撞擊與八組非整數倍頻率的金屬共鳴。架盾音色偏低，夾擊在 89 毫秒後追加一次較輕的回響。每次交鋒只觸發一組碰撞聲。略過會停止這段交戰的聲音，音樂與音效各自調整。

## 固定局驗收

[375 × 844 盤面](warriors-v0.1.23/375-board.webp) · [375 × 844 雙方救援](warriors-v0.1.23/375-heal.webp)

使用獨立 Chromium 測試環境，自建經典無骰第 5 輪起點，白黑各 50 士氣。白 C4 將、D4 槍，黑 E4 盾、F4 將都是滿血舊棋。接下來四輪由遊戲原有規則連續結算，未在公開站加測試入口。錄影和桌機、窄畫面驗收均使用這組輸入。

| 輪次 | 棋步與技能 | 實際結算 | 士氣白／黑 |
| --- | --- | --- | --- |
| 5 | 雙方略過佈陣，D4 突刺對 E4 架盾 | D4 10→7，E4 14→10，兩端同時扣血 | 45／46 |
| 6 | 黑 D5 槍、白 C5 盾，兩將各救一人 | D4 7→10→2，E4 10→14→13。白方實補 3 | 42／41 |
| 7 | 白 E5 槍、黑略過，D4 與 D5 突刺 | 兩槍皆出手、皆陣亡，各扣一次技能費 | 35／34 |
| 8 | 黑 D3 槍，白略過，雙方無技能 | E4 剩 3，E5 剩 1 | 35／34 |

- 兩種尺寸均逐輪比對出手 ID、HP、士氣、視窗內標籤、動作變化、音效所在階段及播放前後狀態。1366 × 768 每輪實測約 1.61–2.42 秒，375 × 844 約 1.61–2.40 秒。四輪平均影格間隔各約 16.5–16.7 毫秒。這是雲端 Chromium 的動畫回呼間隔，無法推論手機效能。
- 兩個獨立 Chromium 程序連受控加密中繼，完成兩輪共四手。客端略過簡化畫面送出第三手時，主端仍在播放第一輪。檢查重整、雙擊、骰面、公開盤面及只結算一次。沒有加入公開快速配對。
- 新舊音樂試聽使用相同 4 段戰況、反超與勝利順序，音效音量設為零，直接錄製瀏覽器音訊輸出。兩份 MP3 分別約 36.9 秒，量測均為 −16.0 LUFS。音效單測另驗三段金屬餘響、靜音、停止與重新啟用。
- 有聲短片來自遊戲畫面及該頁音訊輸出，透過 FFmpeg 封裝。H.264，1366 × 768，25 fps，AAC 雙聲道 48 kHz，約 10.1 秒。試聽和影片只在開啟連結時下載。

## 重跑方式

需要本專案的開發依賴、Playwright 和 Chromium。錄影選項在輸出目錄寫入 JPEG、按採樣時間建立的 frames.ffconcat 與 game.webm。音樂對照需要本機含有 e607835 的 Git 歷史。

```sh
npm test
npm run test:warriors -- /tmp/warrior-qa
npm run test:warriors -- /tmp/warrior-capture --record
npm run test:music -- /tmp/warrior-music --ab
npm run test:sound -- /tmp/warrior-sound
npm run test:battle-view -- /tmp/warrior-view
npm run test:board-cinematics -- /tmp/warrior-board
npm run test:battle-window-network -- /tmp/warrior-network
npm run test:cinematic -- /tmp/warrior-cinema
npm run test:journey -- /tmp/warrior-journey
npm run test:clarity -- /tmp/warrior-clarity
npm run test:chronicle -- /tmp/warrior-chronicle
```

本輪 183 項自動測試全過。瀏覽器另通過 13 組演出案例、6 組棋盤驗收、4 組整合情境及上列雙端測試。涵蓋 49 格 168 方向的合成壓力案例、零份額、舊資料、重載、快速、減少動態、救援後仍陣亡、升級不回血，以及闖關、預覽和完整戰報。

重新建立角色圖集可在專案根目錄用 Blender 4.3 和含 libwebp 的 FFmpeg 執行 `sh scripts/render-warriors.sh`。它會重建三套站姿與動作圖。兵種代碼沿用 general、shield、spear。日後擴充角色時可沿用相同圖集格式與播放時序，另補造型與個別特效。

實體手機、公開跨網路對戰、真人聽感與自願續玩率尚待實測。這版未調整骰表、士氣、兵種、技能、勝負或 AI。
