# 邀請房開局前握手：修正與受控驗收

2026-12-04。公開審查基準c3936f60ca1bdce41101eb9e3a612cd4b8e49fad，v0.1.10／fc-rules-6／A-fix-D5。修正分支fix/invite-handshake-v0.1.11。使用者已明確授權提交、合併與部署；GitHub Pages狀態以main對應工作流程為準。部署成功不等於公開雙端實連驗收通過。

## 實測證據能確定到哪裡

使用者提供：房主匿名ID9526f6d3、gameId 46bf0883-0653-4bc4-b676-f86e374f2a33，connecting 2ms→retrying 751ms→connecting 1007ms→failed 45012ms，沒有verifying。加入方匿名IDdaf5ce1a回報接受房內對手、約15秒後握手逾時，完整階段與原始封包仍缺。

目前只能確定：**房主沒有走到接受房內對手的分支**。客方回報不等於房主也已接受對手；不能由相同版本顯示或逾時提示斷言有版本拒絕。雙方實際等待時段是否重疊、客方看到的是否正是該房主、原公開中繼是否發過CLOSED，尚無足夠紀錄。

本批公開完整對戰維持0／10；此前兩次約120秒快配失敗是大廳搜尋紀錄，不算邀請房握手或對局斷線。

## 可重現缺陷與最小修正

公開程式預設online-config.js的transport=relay，由relay-room.mjs使用NIP-44加密Nostr WebSocket；不是預設WebRTC／TURN。以下都是私人loopback中繼及真實Chromium、正式簽章／加密／房間證明的受控重現，不冒充公開雙端結果。

### 1. 中繼關閉訂閱，但仍接受發布

中繼對房主第一次REQ回CLOSED，WebSocket保持開啟並正常接受EVENT；加入方訂閱正常。

原版忽略CLOSED，沒有重新訂閱。房主可發出出席、讓客方看到自己，卻收不到客方出席及hello；receiveData不會繞過出席認證接受未知對手。

修正前實際結果：房主connecting→failed約45.09秒，沒有verifying；客方約3.99秒進verifying，15秒後失敗。這與提供的45秒／15秒分流相同，**只證明一個吻合症狀的可重現原因，不證明原公開故障已定案**。

修正：處理CLOSED、以1／2／4／8／15秒上限退避重新REQ，EOSE確認訂閱恢復；離房與socket關閉清理重試。發布OK不再被當成接收訂閱恢復的充分證據。簽章、HMAC房間證明、對手nonce與訊息順序驗證未放寬。

同條件修正後：雙方完成hello／welcome，讀到相同gameId，能互傳房內身分訊息、互補選序進入相同空棋盤；房主重整後恢復同局。

### 2. 訂閱回看比接收有效窗口短

原版接收允許±30秒，但REQ只回看15秒。將房主時鐘設為快20秒，原版首次出席延後，較早hello可能不符合REQ的since；後面的序號又必須等第一筆，所以仍無法握手。

這個原版案例的房主**有**進verifying，並非使用者那次房主45秒分支；另列缺陷，不能混成同一根因。

修正：REQ回看與既有驗證共用30秒常數，不增加可接受的事件年齡。同樣20秒差下，修正後完成握手、聊天、選序與重整恢復。沒有改系統時鐘或公開服務。

## 必要診斷

原有連線診斷增加：

- 匿名端點別名，能將客方看到的peer對照房主self，不輸出原始公鑰；保留各自匿名診斷ID及公開gameId。
- 本次開始UTC時間、performance相對時間、傳輸種類、等待presence／hello／welcome。
- socket開關、REQ／EOSE／CLOSED、首次發布及中繼回覆、出席接受／房間證明拒絕、hello與welcome收發和拒絕原因。
- 區分「已交給傳輸」「已通過房間驗證」「已通過對局驗證」，不把送出當成對端接受。
- 受限長度事件紀錄；中繼文字只保留固定原因類別。沒有邀請碼、roomName、密碼、原始金鑰、nonce、peerToken或暗選技能。

45秒仍表示未接受房內對手；接受後仍是15秒握手時限。只有實際收到不同rulesVersion／profile才記版本拒絕，逾時提示不再自行推論版本不同。

## 測試與重跑

```sh
npm test
npm run test:online-browser
FANGCUN_INVITE_CASE=closed-subscription npm run test:invite-browser -- /tmp/invite-closed
FANGCUN_INVITE_CASE=clock-skew npm run test:invite-browser -- /tmp/invite-clock
```

需要既有Playwright／Chromium；環境可設定FANGCUN_TEST_NODE_MODULES與CHROMIUM_PATH。實際執行的瀏覽器新案例以node scripts/check-invite-handshake-browser.cjs呼叫，與npm入口相同。

修正前重現可先將c3936f6的game.js、relay-room.mjs、rules.js用git show另存到暫存baseline目錄，再設FANGCUN_HANDSHAKE_BASELINE為該目錄執行相同案例。預期exit 1；正常時鐘及只關閉房主首次訂閱的條件與修正後相同，不縮短45秒／15秒時限。

- 新增Node回歸：CLOSED恢復，以及離房取消重試／診斷不洩漏中繼原因中的秘密字串。
- 原online瀏覽器套件回歸完整24輪、快配、私密技能重整、丟包／重送、兩種逾時、版本不相容；額外斷言版本拒絕有實際hello不相容證據。
- 新邀請房案例核對雙向聊天、互補選序、相同gameId與空盤、重整恢復，並檢查診斷不含測試房密碼、權杖、開局nonce及原始金鑰。

最終結果：`npm test` **97／97**；`npm run test:online-browser` **7組通過**，沒有頁面錯誤／警告；兩個新增邀請房案例各通過一次完整握手、雙向聊天、選序與重整恢復。修正前的兩個相同條件瀏覽器案例均失敗；CLOSED Node回歸在原碼亦失敗。拒絕回覆仍經共用發送層補入rulesVersion／profile，沒有把先前已排除的漏欄位猜測當成本次原因。

## 交付邊界

v0.1.11更新資源快取識別。rules.js除gameVersion外逐字相同，規則、AI、fc-rules-6／A-fix-D5與兵種數值均未變。

公開雙端驗收：**NOT VERIFIED**。上述受控測試在部署前執行；沒有小點端完整紀錄或兩台實際裝置。不能宣稱已修復那次特定公開連線，也不把受控案例算成10場實連進度。

後續公開驗收須收集雙方完整診斷及實際加入時間，核對等待重疊、self／peer別名、訂閱恢復、hello／welcome接受原因，再以畫面確認共同gameId、雙向聊天、互補選序與同一空棋盤。
