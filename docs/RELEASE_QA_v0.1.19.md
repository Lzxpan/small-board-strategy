# 《方寸兵略》v0.1.19 發布驗收

2026-12-11（台灣）。使用者已在得知強弱排序限制後明確授權提交、合併及部署，並要求往後完成修正直接執行此流程。

## 發布內容

- 四級分別預演1／2／3／4個完整結算輪（含當輪），未知未來天時按中性假設。有限候選反制，不預知對手或骰序。
- 新手／進階有合適次佳部署時35%／15%選取；標準／困難不刻意失誤。避開已知可免的當輪敗局，重整／Worker／備援共用公開局面種子。
- 保留三兵種候選、修正跨分頁再戰難度互相覆蓋，局中難度不變。
- 沿用原生JavaScript與既有架構。兵種、費用、骰表、7×7、24輪、士氣及結算規則不變；規則協定fc-rules-7、房間協定2、TianShi-D5／A-fix-D5不變。
- 應用、package、入口JS／CSS與Worker快取升至v0.1.19；目前main `4ac19d6` 僅fast-forward納入，沒有額外程式差異。與本地凍結版本比較，AI實作只有gameVersion／資產快取版本封裝差異。
- 兩份原有未追蹤檔案 `docs/RULES_REVIEW_HANDOFF_2026-12-04.md`、`scripts/check-turn-rejection-browser.cjs` 保持原雜湊，不提交。

## 強弱限制明確保留

[本地開發驗收](AI_DEPTH_QA.md)與[凍結原始記錄](rework-results/ai-depth-qa.json)保留發布前數據：152項回歸、20固定盤、四級各一局正常瀏覽器自動操作、120局有限分支引擎對照及2134輪固定意圖重播。這些不是公開站真人對戰。

120局中，進階對新手得分77.5%（配對95%區間65–90%）通過原門檻；標準對進階47.5%（32.5–62.5%）、困難對標準45%（30–60%）未達標。**本版發布搜尋／失誤機制與操作修正供測試，不宣稱四級強弱排序已完成。** 待驗標記保留，不為發布改參數、刪敗局或放寬門檻。

## 封裝後回歸

實際命令、結果、來源SHA及版本等價核對見[發布記錄](rework-results/release-v0.1.19.json)。檢查涵蓋規則、四級Worker載入與過期回覆、重整不重抽、無Worker備援、跨分頁再戰、戰鬥預覽、演出整合、24輪骰果／雙端一致、獨立雙瀏覽器快轉／重整與原棋譜。

執行環境為Cloud既有Node、系統Chromium及Playwright，未加入產品依賴。本次輸出根目錄 `/workspace/fangcun-release-v0.1.19/`；發布前程式／測試完成後宣告 `FINAL_MUTATION_COMPLETE = YES` 再跑回歸。原研究資料不改寫。

## 部署與回退

沿用既有 `Publish game to GitHub Pages`：main推送觸發，對應合併SHA的Actions及github-pages部署成功後才回報已部署。正式網址為 https://lzxpan.github.io/small-board-strategy/?v=0.1.19 。

本環境對公開Pages／公共中繼的存取受網路政策限制；受控加密loopback不是公開跨裝置驗收。實體手機速度、真人新手難度與自願續玩待驗。若需回退，以revert本次合併再走Pages；不重置他人工作或更改規則協定。

**IMPLEMENTATION STATUS**：v0.1.19發布內容封裝完成，使用者授權提交、合併與部署。

**ACCEPTANCE STATUS**：功能與封裝回歸結果見發布記錄；四級強弱整體未達標，真人與公開跨裝置待驗。

**VERIFICATION FRESHNESS STATUS**：本次回歸針對v0.1.19入口、Worker與規則檔；舊本地棋力證據獨立保留。
