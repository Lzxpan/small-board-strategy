# 跨輪有限分支minimax：跑前成對方案 v3

2026-12-11（台灣），ID`ai-depth-paired-v3`。v2單一路徑預演是前置原型，原始結果保留，不能混成v3。本批改為未來每輪也展開兩個動作／技能候選，以當前行動方決定max/min，按官方結算推到1/2/3/4輪，使用alpha-beta及只保存精確值的局面快取。仍是有限分支，不是全棋樹或預知實際未來。

前兩級仍為有合適次佳部署時35%/15%失誤，其他0%；失誤安全條件及30/20估值落差界限不變。不為了勝率改棋子、費用、骰表、士氣或搜尋預算，也不偷看暗招。下一輪骰未知，仍固定雙方7點作中性假設。

驗收門檻與v2相同：每相鄰比較20個換色配對（40局），高級得分勝1/和0.5/敗0須≥60%，20配對區組bootstrap20,000次的95%雙側百分位區間下界須嚴格>50%，才稱強弱排序通過。三組共120局；未達標照實列NOT VERIFIED，不挑局、不換種子、不把深度本身當勝率。算法再改須另存新批，不覆寫本批。

情境沿用v2的中央D4槍/C4盾、側翼G4槍/F4盾、封角A1盾/B2盾、將軍D3將/E5槍、R20對稱殘局與C5盾/E3盾首手。種子固定104729、130363、155921、196613；五情境×四種子共20配對，身份各自首枚與24輪骰序保留，兩局只交換白黑。殘局是構造盤，不是空盤歷史實玩。

新ID會產生獨立於v2的骰序／搜尋串流：SHA-256(id:scenario:seed:identity:dice或search)初始化xorshift32，骰子拒絕最高4個uint32再取6。每個身份在換色兩局保持同種子、同骰序；先手技能仍留在harness私有變數，AI只看當時publicSnapshot。

prepare保存本文件、腳本、完整AI_LEVELS及規則SHA、完整起點與身份骰序，再run；各局最多48手，兩個Node worker，出錯留存而不補局。記錄每手move/skill、失誤eligible/mistake、實際搜尋輪數與節點、公開hash及耗時，正式結算HP/士氣與終局。不得將本批引擎模擬、固定盤或harness當作瀏覽器／真人實玩。

```sh
node scripts/compare-ai-depth-minimax.cjs /tmp/ai-depth-v3 prepare
node scripts/compare-ai-depth-minimax.cjs /tmp/ai-depth-v3 run
```
