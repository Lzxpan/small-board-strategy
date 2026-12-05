# v0.1.15 發布前驗收

2026-12-05（台灣）。使用者已在本機修正交付後明確授權提交、合併與部署。基準為v0.1.14發布提交a500368c1897bd276255102398213d66528cbb00。本文件記錄發布內容與驗收界線；實際發布成功以該合併提交的GitHub Pages工作流程為準。

## 內容

- 等待文字依已確認、outbox待回覆、恢復、核對及結算的真實狀態顯示，不以net.ready單獨推斷即時健康。經驗證的既有離房與心跳失聯分開；失聯後才收到有效離房也升級提示，不重算原30秒窗口，不新增超時判負。
- 直式選兵在棋盤上方，撤回／略過收合於其他佈陣；桌機及橫向在右欄保留確認區。詳細棋群、傷害、結算、戰報、圖鑑與診斷移入原生對話框，保留焦點、草稿與同步。
- 嘗試零氣禁著只在該格顯示座標、無氣原因及鍵盤描述，沿用整串棋群合法性。可接上有氣友軍群的落點仍合法。
- 發布階段僅同步應用版本、資產快取鍵及文件。`rules.js`的發布階段差異只有gameVersion，正式規則、AI、7×7、24輪、技能5／4／5、盾槍死亡各扣5、fc-rules-6／A-fix-D5及房間協定2不變。不新增特效或公開快配實驗。
- 原兩個他人未追蹤檔案不納入提交。原本機報告保留為歷史驗收紀錄，不倒填為公開實玩。

## 驗收與重跑

完整本機步驟、前後差異及特效／真人試玩規格見 [本機驗收](LOCAL_QA_WAIT_LAYOUT_PLACEMENT.md)。環境自帶Playwright時可設定 `FANGCUN_TEST_NODE_MODULES=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules`。

```sh
npm test
npm run test:waiting-browser -- /tmp/fangcun-v0115/waiting
npm run test:compact-browser -- /tmp/fangcun-v0115/compact
npm run test:placement-browser -- /tmp/fangcun-v0115/placement
npm run test:decision-browser -- /tmp/fangcun-v0115/decision
npm run test:afix-browser -- /tmp/fangcun-v0115/afix
npm run test:online-browser
npm run test:invite-browser
npm run replay:tactical
npm run replay:historical
npm run replay:opening
```

| 類別 | 驗收範圍 |
|---|---|
| 規則／AI／online／relay | 118項；包含治療優先、同時傷害、75與費用、去重、終局及晚到離房 |
| 等待／恢復 | 7情境；真實加密loopback中繼、獨立雙端身份、重整、socket中斷、取消退出、心跳失聯後正式離房 |
| 指定短局 | D4白槍／D5黑盾8／11、50／50；黑C5槍＋舊D5架盾確認後重整；白D6槍後只結算一次，50／46及HP 7／10／3／9，未提前揭露技能 |
| 操作版面 | 10情境，1366×768、1366×640、375×844、844×375及Chromium原生150%；實測CSS視口約911×454。44px、鍵盤、焦點、抽屜及棋格可達 |
| 禁著 | 6案例；A1鼠標／Enter拒絕不改正式盤面，E4確認一次；A1接有氣友軍群合法 |
| 原有介面 | 27案例，傷害預覽、技能／目標、暗招不洩漏、結果一致性與防重 |
| A-fix瀏覽器 | 12組檢查／5視口／10次終局fixture再配；不是10場完整實玩 |
| 線上回歸 | 8組；24輪完整隔離邀請局、終局再配新gameId／零子／50士氣、快配、漏收／重送／偽造、逾時提醒後加入／恢復與跨版本拒絕 |
| 重播 | 3條戰術分支、157輪歷史固定意圖與既有開局反制；是引擎重播 |

手機N05構造流程的選兵→D3預覽→C3抽查，捲動折返1→0；連同確認後自動回頂，最終完整五步仍1次。橫向及原生150%完整流程1→0，點擊數均維持5。此限制保留，不能宣稱全程完全無捲動。

## 發布與待驗

發布前再次凍結全部來源與文件後執行上述受影響回歸。完成提交後經PR合併main，由既有pages.yml自動發布，不修改工作流程或服務設定。

公開站的直接HTTP檢查目前被執行環境目的地主機政策403阻擋；GitHub API及部署工作流程可核對。這不是玩家端故障證據，也不繞過網域限制。公開網站兩台實體裝置／不同網路、真人立即再配、完整讀屏與原N05／N07／N09／P03全盤仍待驗。發布成功與公開跨裝置對戰通過是不同結論。
