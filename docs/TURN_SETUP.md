# 網路雙人中繼設定

> v0.1.8 預設為加密 WebSocket 中繼，不需要本文的 TURN 服務。以下僅供在 `online-config.js` 明確選擇 `transport: 'webrtc'` 的替代部署；不會自動啟用付費服務。

目前錯誤是「交換 SDP 後無法連線」。兩端已經交換 WebRTC 訊號，但沒有建立可用的資料連線；這時 TURN 可提供資料轉送。仍須實測確認所選服務在兩端網路都可用。

這份修正提供兩個設定入口。v0.1.6 已填入 Open Relay 公開示範設定；付費 Worker 端點仍為空，沒有開通帳號或呼叫計費 API。單人模式不需中繼。

## 先免費試連

可以先查看 [Metered Open Relay](https://www.metered.ca/tools/openrelay/) 的公開測試服務。本版使用公開示範的 `openrelayproject`／`openrelayproject`（非私人帳號金鑰）；出處可對照 [p2pcf 的預設 TURN 設定](https://github.com/gfodor/p2pcf/blob/0c5cda9cd7af1a5a4f388d9cc208e4b3117bb22f/src/p2pcf.js#L62)，及[標註原始官方出處的 WebRTC 範例](https://github.com/Dirvann/webrtc-video-conference-simple-peer/blob/0d95c6fd417c476ea68d2633c589c76fa9e3e621/public/js/main.js#L25)。這兩個來源是第三方公開示範，不證明官方目前仍營運相同端點。本次環境無法讀取服務的即時官方網頁，也未測到跨網路 relay candidate，因此這是待實測的免費中繼設定，沒有宣稱已實連成功或有服務可用性保證。

1. 雙方重新載入 v0.1.6。測試設定已在 `online-config.js`，不需建立付費帳號。
2. 若服務失效，先在服務商官方頁核對目前示範設定及用途限制，再更新 `publicTestIceServers`。須有 `turn:` 或 `turns:`，只填 `stun:` 不能補上資料轉送。現有示範提供 TCP 443，未確認 TLS 443；攔截非 TLS 流量的網路仍可能無法連線。
3. 啟動測試預覽，兩個獨立玩家端各按「快速配對」，再測同一私人邀請房。只配到房間不代表驗收通過，還要兩邊各確認一手、看到同一個結算結果。
4. 公開服務若停用或壅塞，先保留完整錯誤；不能把它當成正式服務的可用性保證。

**私人帳號的 API 金鑰與私人長期 TURN 帳密不能放進 `online-config.js`。** GitHub Pages 的任何腳本均可被訪客下載。若選擇服務商的個人免費額度，仍須確認憑證期限與安全的服務端發放方式；不把私人帳密假稱為公開示範帳密。

## Cloudflare 代管方案（可選，有流量費）

不用自架 coturn 或購買網域，但須有 Cloudflare 帳號。依本次讀到的官方文件，獨立 TURN 的費率為 US$0.05／GB 傳出流量；Worker 及其他額度、是否需付款方式，須於帳號開通畫面核對。本專案不會替使用者接受付費條款或開啟付費方案。

### 1. 建立 TURN key

登入 [Cloudflare Dashboard](https://dash.cloudflare.com/)，依官方流程進入 **Realtime → TURN Server**，建立一個 TURN key，例如 `fangcun`。保存這次顯示的 key ID 與 secret。

- key ID 對應 Worker secret：`TURN_KEY_ID`
- key secret 對應 Worker secret：`TURN_KEY_API_TOKEN`

不要把 secret 貼到聊天或提交到 GitHub。若介面名稱更新，以 [官方建立憑證文件](https://developers.cloudflare.com/realtime/turn/generate-credentials/) 為準。

### 2. 建立 Turnstile 網站驗證

在 Cloudflare **Turnstile** 建立網站，hostname 填 `lzxpan.github.io`，選 **Managed**。取得公開的 **site key** 與私密的 **secret key**。

本遊戲沒有玩家帳號，因此 Worker 以 Turnstile 驗證請求，再發放短效 TURN 憑證；CORS 本身不是身分驗證。Worker 另外檢查 hostname、action，並使用每 IP／每 Cloudflare 節點的近似速率限制。這些措施降低濫用，不是硬性的帳單上限。

### 3. 發布已備妥的 Worker

在自己的終端執行（Wrangler 需 4.36.0 以上；以下命令會部署服務）：

```sh
cd services/turn-worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_API_TOKEN
npx wrangler secret put TURNSTILE_SECRET_KEY
```

各 `secret put` 會提示輸入對應 secret。完成前 Worker 會回報未設定，不會匿名繞過驗證。`wrangler.jsonc` 已設定正式網站 origin、hostname 及限流 binding。若帳號已使用 namespace `1001`，請選另一個未使用的整數。

Wrangler 會輸出實際的 Worker 網址，例如 `https://fangcun-turn.<你的子網域>.workers.dev`；遊戲憑證端點為該網址加 `/turn-credentials`。不需要自購網域。

### 4. 填入公開設定

修改 `online-config.js`：

```js
window.FANGCUN_ONLINE_CONFIG = Object.freeze({
  publicTestIceServers: [],
  turnCredentialsUrl: 'https://fangcun-turn.<實際子網域>.workers.dev/turn-credentials',
  turnstileSiteKey: '<公開 site key>',
});
```

只需要提供 **Worker 憑證端點與公開 site key** 給協作者；其他三項 secret 留在 Cloudflare。遊戲會在開始連線時驗證並取得一小時憑證，快速配對大廳及私人房都用同一設定。憑證接近過期時，新的房間連線會重新申請。正在進行的 WebRTC 連線未實作無縫憑證更新；超過一小時需另測斷線與重連。

## 實連驗收

用兩個獨立瀏覽器／裝置，先測同一私人邀請房，再測快速配對。記錄兩端版本、哪一方、是否都進棋盤、各出一手後棋盤／士氣是否相同，以及斷線重連狀態。

若要證實真的經過 TURN，而不是直連剛好成功，可在**測試預覽**將 `joinWithTurn` 的 `rtcConfig` 暫設 `iceTransportPolicy: 'relay'`，用瀏覽器 WebRTC 診斷頁確認選中的 candidate pair 包含 `relay`。不要把這項測試強制設定直接發布到正式版。

`npm test` 會測試憑證驗證、機密不外洩、限流、兩種房間配置及取消時序；這些是模擬的自動測試，不等同實際 TURN 連線、雙瀏覽器或跨網路測試。

官方來源（本次經 Cloudflare 官方文件的 GitHub 原始碼核對）：

- [TURN 建立與短效憑證](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/realtime/turn/generate-credentials.mdx)
- [TURN 服務與費率](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/realtime/turn/index.mdx)
- [Worker Rate Limiting binding](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/runtime-apis/bindings/rate-limit.mdx)
