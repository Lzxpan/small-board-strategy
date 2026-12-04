# v0.1.10 發布驗收

2026-12-04。使用者已明確授權提交、合併至main與部署。GitHub Pages由main推送自動執行；部署狀態以對應提交的Actions結果為準。

## 本版內容

- 槍兵陣亡己方扣6改5，與盾兵一致；小兵擊殺仍加3。沒有後手補分、AI隱藏屬性或輪序調整。
- 移除AI對貼敵的重複獎勵，保留有限的同位置盾／槍替代候選，避免漏看分火保將的防守手。
- 配對後選先手／後手，同選時用雙方承諾／揭露共同抽籤；先手白方，主機可黑方。重整保留選序，未完成不開局。
- 選序、對戰、終局可使用房內加密純文字聊天；300字元、每秒2則、最近100則，與棋局狀態分離。
- 費後士氣與條件風險摘要、每輪公開歷史、終局轉折與前後輪回顧；保留手機常駐確認列與44px操作目標。
- 協定fc-rules-6、變體A-fix-D5；與舊v0.1.9不混局、不熱換規則。

## 原修正驗收

原34份待審查檔案在發布前核對SHA-256，全部與已測版本一致。本次只補發布文件，不重寫原始實玩或模擬輸出。

| 驗證 | 結果與範圍 |
|---|---|
| 規則／online／relay等單元回歸 | 95／95，發布前再次執行 |
| 原online瀏覽器套件 | 7組，受控加密中繼；完整24輪、暗選重整、快配、重送／丟包、逾時與錯版拒絕 |
| 新選序與聊天瀏覽器流程 | 7組，發布前再次執行；主機重整、主機黑方、同選抽籤、取消、偽造本機選擇拒絕、純文字聊天與終局焦點 |
| 原操作／版面瀏覽器套件 | 12組、5種尺寸、11張截圖；最後一氣、技能、AI交接、防重、退出、再配 |
| 完整瀏覽器自動對局 | 20局451輪，先手8勝／後手12勝；9局歸零、11局24輪裁決、0局100；每輪雙端公開狀態一致 |
| 同數值舊／新AI引擎比較 | 各40局：先手26／後手14改為20／20；新AI有34局24輪裁決，不因此宣稱平衡或好玩已通過 |
| 固定開局引擎對照 | 20局，先手10／後手10；部分種子走法重複，不當20個獨立策略樣本 |

完整20局與80局比較使用的是本次相同遊戲程式；本次發布復驗不重跑並多算另一批完整局。所有瀏覽器對局是同一Chromium程序的隔離context、兩套身分、私人loopback中繼，不是小點／真人／跨外網實連。

逐輪取消單一技能重算，突刺6次中6次、架盾95次中91次、救援11次中11次改變當輪死活；這只是固定當輪意圖的因果比較，不是新對局或後續整局收益。

## 可重跑命令

```sh
npm ci
npm test
npm run replay:tactical
npm run replay:opening -- /tmp/opening-counterplay.json
npm run replay:historical -- /tmp/historical.json
npm run test:online-browser
FANGCUN_SKIP_FULL_GAMES=1 npm run test:v0110-browser -- /tmp/v0110-flows
npm run test:afix-browser -- /tmp/afix-browser
npm run test:v0110-browser -- /tmp/browser-free
FANGCUN_OPENING_SET=controlled npm run test:v0110-browser -- /tmp/browser-controlled
node scripts/analyze-browser-games.cjs /tmp/browser-free/browser.json /tmp/browser-controlled/browser.json
npm run compare:opening -- /tmp/ai-comparison.json ai
npm run compare:initiative -- /tmp/initiative.json
```

瀏覽器腳本需要Playwright與Chromium。使用環境既有套件可設`FANGCUN_TEST_NODE_MODULES`與`CHROMIUM_PATH`，沒有安裝時不能稱瀏覽器套件已跑。

## 保留限制

- 沒有以補償士氣修先手；也沒有證明完美對弈公平。選序抽籤只是分配角色。
- 新AI仍有明顯盾兵偏好，且容易走到24輪。跨網路換色對戰、兵種策略與再玩意願仍待真人驗證，不能只看五五波。
- 沒有兩台實際裝置／行動網路／手機Safari驗收；窄手機尺寸由Chromium視窗驗證。
- 本次環境無法存取公開中繼；沒有把受控快配當成公開服務可用性通過。
- 公開中繼可拒絕或限流；聊天不保證補收離線期間漏收訊息，沒有新增超時判負。
- 凍結v0.1.9引擎與舊歷史預期保留。另一份原有未提交handoff不納入發布。

先後手的逐步分析、反制與不採用實驗見[INITIATIVE_REVIEW_v0.1.10.md](INITIATIVE_REVIEW_v0.1.10.md)。
