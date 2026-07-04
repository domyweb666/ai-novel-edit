# Handoff：對齊「AI 模擬角色自動寫稿」目標，一次做完 P0/P1/P2 全部優化

> 產出時間：2026-07-04
> 前一會話的最後狀態，給下一個會話接續用

## ✅ 這次完成了什麼

分支 `feat/align-autowrite`，全程 `vite build` + `eslint`（我的檔案 0 error）+ dev server 實測無 console error。與 main 相比 23 檔、+1704/−1083。

- 階段1：刪死碼 `cacheManager.js`/`LuminaRail.jsx`、砍 `AutoOptimizer.jsx`、藏 Audience/BranchMap 入口
- 階段2 P0：單一視角過濾（`prompts.visibleHistory`+`store.addMsg`+「誰聽得到」UI）、修 `rag.js` 欄位名 bug、`AutoHandoffWorker` 自動增量壓縮進度、匯入護欄+`backup.js`環形備份+`BackupModal`、autosave debounce
- 階段3 P1：生圖持久化（`imageStore.js` blob 存獨立 DB）、反思V2（追加 encounteredEvents+personalityDrift）、`AutoReflectWorker`（預設關）、lorebook RAG fallback、ProseModal 串流+分段轉稿+備份、api.js 逾時、建卡三路徑補私有知識三欄
- 階段4 P2：跨場景交接橋（incomingContext）、book-level「自動寫本幕」、輕量一致性檢查、常數集中 `constants.js`
- 更新 `.vibe/診斷報告-對齊自動寫稿目標.md` 補實作完成紀錄

## 🚧 還沒做完 / 待決定

- **合 main**：本會話已 commit + push（`feat/align-autowrite`）。是否合 main 由使用者決定（未做）。
- **真機驗證 AI 流程**：dev server 只驗了 UI 渲染。生成本身要本機 Python 後端（`start-novel.bat`）跑著才會動。自動寫本幕、生圖、一致性檢查、反思V2 都還沒跑過真實一輪。
- **既有使用者的舊存檔**：新欄位（encounteredEvents/images/incomingContext/handoffCoveredCount 等）靠程式碼 `?? []` 防禦，rehydrate 不會 normalize。理論上安全，但沒用「舊 IndexedDB 資料」實測過。

## 📌 關鍵決策（這次定下來的，下次別再爭論）

- **兩項刻意不做**（風險 > 收益，與「防崩盤」矛盾）：① 版本快照改存 diff/摘要 → 會毀「載入版本＝還原整條 history」；② personalMemory 改存 id 引用 → 會連動毀 editMsg/pastMemories/AutoMemoryWorker。膨脹已由 debounce+生圖不進persist+注入上限+增量壓縮緩解。
- 單一視角用 `message.audience`（undefined=全體）；自動推演維持公開，只有手動發言/旁白吃聽眾設定。
- AutoReflectWorker 預設關（較燒訂閱），開關存 localStorage `novel_auto_reflect`。

## 📂 下個會話最重要的檔案

- `.vibe/診斷報告-對齊自動寫稿目標.md` ← 完整診斷 + 實作完成紀錄（先讀這份）
- `src/prompts.js`、`src/store.js`、`src/SceneView.jsx` ← 三個主改檔
- 新檔：`src/constants.js`、`src/backup.js`、`src/imageStore.js`、`src/AutoHandoffWorker.jsx`、`src/AutoReflectWorker.jsx`、`src/autoReflectFlag.js`、`src/BackupModal.jsx`、`src/ImageThumb.jsx`

## ⏭️ 下一步從哪繼續

1. 開 `start-novel.bat` 讓 Python 後端跑起來
2. 跑一輪真實測試：建/選場景 → 用「誰聽得到」設悄悄話 → 各角色發言 → 確認私密訊息沒外洩 → 按「壓縮本章進度」或等自動壓縮 → 「轉化為散文」看串流 → 「自動寫本幕」→ 「一致性檢查」
3. 驗生圖（需 Gemini key）→ 確認關預覽後圖還在、重開 app 還在
4. 都 OK 就 `git checkout main && git merge feat/align-autowrite`（或開 PR）

## 🗑️ 這次會話的雜訊（下次別重新討論）

- lint 有 34 個既有 error，多是 `.venv`/WScript 垃圾與 Toast/SearchModal 舊 warning，非本次引入，別再追。
- vite build 的 chunk >500kB 警告是既有的，無視。
