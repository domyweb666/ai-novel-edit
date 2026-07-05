# AI Novel Edit

給小說創作用的本機寫作工具。前端是 React 編輯器,文字生成走本機 Claude 訂閱(不燒 API key),小說資料全存在瀏覽器 IndexedDB。

## 架構

```
前端 (React + Vite)  ──/generate、/stream──▶  本機後端 (FastAPI)  ──▶  claude CLI（訂閱）
     │                                                                    Max/Pro OAuth
     └── Embedding (RAG) 與生圖 ──▶ Google Gemini / Imagen（需 Gemini key）
```

- **文字生成**：場景續寫、摘要、評估等,全部打本機後端 `http://127.0.0.1:8791`,由後端轉呼叫 `claude` CLI。用的是 Claude 訂閱額度,不需要 Anthropic API key。
- **RAG 向量檢索與生圖**：仍直接呼叫 Google Gemini(`text-embedding-004`)與 Imagen,需要在設定裡填 Gemini API key。
- **資料儲存**：沒有資料庫。小說、角色、場景、版本全部存在前端 IndexedDB(`novel_autosave_v3`),後端是無狀態轉接層。

## 技術棧

| 層 | 用的東西 |
|----|---------|
| 前端 | React 19、Vite、Tailwind v4、zustand(+ IndexedDB persist)、TipTap 編輯器 |
| 後端 | FastAPI、claude-agent-sdk |
| 桌面 | Electron(可選,打包成 Windows app) |

## 前置需求

1. **Node.js**(跑前端)
2. **Python 3.10+**(跑後端)
3. **Claude CLI**：安裝 Claude Code 並登入訂閱帳號(`claude` 要在 PATH)。沒有它,文字生成會降級提示。
4. **Gemini API key**(可選)：只有要用 RAG 檢索或生圖才需要,在 app 內設定填入。

## 啟動

### 一鍵啟動（Windows,前後端各開一個視窗）

```
start-novel.bat
```

首次執行會自動建立後端 venv、裝依賴、裝 npm 套件,然後開瀏覽器到 `http://localhost:5273`。

### 手動啟動

後端(Windows 請走 `run_dev.py`,不要直接 uvicorn):

```
cd server
.venv\Scripts\python.exe -X utf8 run_dev.py
```

前端:

```
npm install
npm run dev
```

### Electron 開發模式

```
npm run electron:dev
```

## 打包

```
npm run electron:build   # 輸出到 release/
```

## 常用指令

| 指令 | 作用 |
|------|------|
| `npm run dev` | 前端 dev server |
| `npm run build` | 前端 production build |
| `npm run lint` | ESLint |
| `npm run electron:dev` | Electron + Vite 開發 |
| `npm run electron:build` | 打包 Windows app |
