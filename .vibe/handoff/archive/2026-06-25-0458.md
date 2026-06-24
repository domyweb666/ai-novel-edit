# Handoff：把小說 app 從「純前端打 Gemini」改成「本機後端接 Claude 訂閱 + 章節 handoff」

> 產出時間：2026-06-25 04:58
> 前一會話的最後狀態，給下一個會話接續用

## ✅ 這次完成了什麼

- 釐清關鍵事實：Claude 訂閱沒有 REST API，但可透過本機 `claude` CLI + Claude Agent SDK 走訂閱（不耗 API key），參考使用者另一專案 `E:\AI NOTE`
- 決定架構：給小說 app 加一個**極薄本機 Python 後端**（純網頁 + 本機 server，拿掉 Electron 外殼），不搬 AI NOTE 的 Postgres/Redis/Docker 重裝備
- 新建 `server/`：`claude_client.py`（抄自 AI NOTE 並砍到只剩純訂閱路徑）、`main.py`（FastAPI：/health /generate /stream SSE）、`run_dev.py`（Windows ProactorEventLoop 啟動器）、`requirements.txt`
- 建 venv + 實測通過：訂閱煙霧測試串流回繁中、/health 回 claude_available:true、/stream SSE 正常
- 新增 `start-novel.bat`（一鍵啟動後端 + vite）
- 前端 `src/api.js`：四支文字生成函式改打本機後端（走訂閱），`getEmbedding`+生圖維持 Gemini；加 `checkClaude`/`isClaudeReady`/`setClaudeModel`
- 把 8 處「沒 Gemini key 就擋」的守衛改成「看 Claude 後端就緒」（SceneView/Modals/QuickStart/Brainstorm/AudienceSimulator/AutoOptimizer/CharacterCoach/AutoMemoryWorker）；生圖那處保留 Gemini key 檢查
- `App.jsx`：頂欄加 Claude 狀態燈 + Sonnet/Opus 切換，Gemini key 改成灰色「選填」
- 章節 handoff 功能：scene 加 `handoffSummary` 欄位 + 遷移 + `setSceneHandoff` action；`buildHandoffPrompts`；`buildUserMessage` 在最近 20 句前注入小抄；SceneView 動作列加「壓縮本章進度」按鈕
- 三次 `vite build` 全通過

## 🚧 還沒做完 / 待決定

- **階段四（順手修）還沒做**：① `api.js` 重試邏輯目前不存在了（已改後端，但若要補：別在 4xx/safety 上空轉）② 匯出 JSON 要排除 Gemini key（避免分享小說檔外洩金鑰，store.js partialize 只排除 streamingMessage）③ `src/cacheManager.js` 已變死碼可刪
- **瀏覽器實測還沒做**：build 過了，但「開 app → 生成 → 壓縮進度」的真實點按流程尚未驗證
- 章節 handoff 目前只有**手動按鈕**；使用者原本也提到「章節太長時自動」→ 可選做 auto 觸發（仿 AutoMemoryWorker）

## 📌 關鍵決策（這次定下來的，下次別再爭論）

- 接 Claude 走「本機 CLI + Agent SDK 訂閱」，不是 API key
- 雙引擎：文字→Claude 訂閱；embedding(RAG)+生圖→Gemini（選填 key）
- 外殼用純網頁 + 本機 server（像 AI NOTE），不再用 Electron
- 後端語言用 Python（直接抄 AI NOTE 的 claude_code_client.py），不用 TS 版重寫
- 後端砍到最薄：無 DB / 無 worker / 無 Docker，小說資料留前端 IndexedDB
- 預設模型 claude-sonnet-4-6，UI 可切 claude-opus-4-8
- handoff 小抄存場景 root、不刪原文（只是續寫輔助）

## 📂 下個會話最重要的檔案

- `server/main.py` / `server/claude_client.py`  ← 後端核心
- `server/run_dev.py`  ← Windows 必走（ProactorEventLoop 坑）
- `src/api.js`  ← 前端對接後端 + isClaudeReady 旗標
- `src/prompts.js`  ← buildHandoffPrompts + buildUserMessage 注入小抄
- `src/store.js`  ← handoffSummary 欄位 + setSceneHandoff
- `src/SceneView.jsx`  ← 壓縮本章進度按鈕 + compressHandoff
- `start-novel.bat`  ← 啟動方式
- 參考來源：`E:\AI NOTE\backend\app\services\ai\claude_code_client.py`、`config.py`、`start-ai-note.bat`

## ⏭️ 下一步從哪繼續

1. 先讀這份 `.vibe/HANDOFF.md`
2. 跑 `start-novel.bat`，瀏覽器開 `localhost:5173`，確認頂欄綠燈、叫一次角色生成看字會串流、按「壓縮本章進度」看小抄有沒有存進去
3. 實測沒問題後做**階段四**：匯出 JSON 排除 Gemini key（`src/store.js` 的 saveJSON / partialize）、刪 `src/cacheManager.js` 死碼
4. （可選）章節 handoff 加自動觸發

## 🗑️ 這次會話的雜訊（下次別重新討論）

- 一開始誤判「Claude 訂閱不能接」，使用者用 AI NOTE 證明可以 → 已修正，別再走 API key 那條
- 評估過繼續鑿 Electron IPC / 合併進 AI NOTE → 都否決，定案本機小後端
- 評估過 RAG 換 Voyage / 純關鍵字 → 否決，維持 Gemini embedding
