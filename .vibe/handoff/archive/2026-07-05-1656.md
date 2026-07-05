# Handoff: Port 修復 + 多本小說 + AI 角色/情節 + 規劃/寫字分模型

> 產出時間：2026-07-05 16:56
> 前一會話最後狀態，給下一個會話接續用

## ✅ 這次完成了什麼
- 修復 port 衝突：前端 `5173→5273`、後端 `8770→8791`（原 5173 撞到 `E:\一體化卡片盒`），Vite 加 `strictPort` 鎖定；清掉舊後端孤兒行程
- 模型分工（最終版）：規劃類（生成大綱/腦暴/AI 拓展情節/建角色/角色助手）→ **Opus**；寫字類（場景續寫/自動推演/劇本轉散文）＋背景雜務（壓縮/反思/記憶/一致性/關係/幕批次/讀者模擬）→ **Sonnet**。移除頂欄手動切換鈕，改自動配 + 靜態說明標籤
- AI 角色生成：「快速建立角色」升級成模糊提示 →性格/過往/**MBTI**，名字可留空由 AI 取；`mkChar` 加 `mbti` 欄並餵進寫作 prompt
- 看板 AI 拓展情節：新增 `EnhanceOutlineModal`，一句劇情走向 →結構化場景卡，可選「新增一幕」或「塞進現有某幕」，重用 Quick Start 大綱引擎
- 多本小說專案選擇畫面：`ProjectSelector`（新增/改名/換封面/刪除/切換）；儲存層改多本（登錄表 + 每本各自 IndexedDB key）；舊單本存檔**自動搬遷（非破壞，保留原 key）**；備份鍵按小說 id 命名空間
- 驗證：`npm run build` 通過、49 單元測試全綠、preview 實測（搬遷/開啟/切換/看板 AI/角色 MBTI）皆正常

## 🚧 還沒做完 / 待決定
- 舊的全域備份 key `novel_backup_ring` 在改成 per-novel 後成孤兒，未清理（無害，可日後 GC）
- 每本小說各存一份 `apiKey`；切本時盡力沿用，但非全域單一來源（可日後抽成 app 級設定）
- 新建空白小說的 QuickStart 觸發靠 `pendingQuickStart` 旗標，若之後改路由要留意

## 📌 關鍵決策（下次別再爭論）
- port 定為 **5273 / 8791**，與 `E:\一體化卡片盒`（5173）並存
- 模型策略最終版＝**規劃 Opus、寫字 Sonnet**（與更早一版「正文 Opus」相反，以這版為準）
- 多本切換用 zustand persist `skipHydration` + `setOptions({name})` + `rehydrate()`，不手改儲存層
- 搬遷策略：複製舊 `novel_autosave_v3` → `novel_autosave_v3::<id>`，**原 key 保留不刪**

## 📂 下個會話最重要的檔案
- `src/novelRegistry.js` / `src/novelManager.js` ← 多本小說儲存/切換核心
- `src/ProjectSelector.jsx` ← 選書畫面
- `src/EnhanceOutlineModal.jsx` ← 看板 AI 情節
- `src/api.js` ← `PLANNING_MODEL` / `WRITING_MODEL` / `UTILITY_MODEL` 分工來源
- `src/store.js` ← `currentNovelId` / `resetToBlank` / `skipHydration` / `mkChar.mbti`

## ⏭️ 下一步從哪繼續
1. 使用者實際跑 `start-novel.bat`，**reload 後**確認選書畫面出現、現有小說在第一張卡、點開內容完整
2. 有需要再做：清理孤兒備份 key、把 `apiKey` 抽成 app 級全域設定
3. 若要擴充：多本小說可加「匯出整本 / 一鍵備份全部」

## 🗑️ 這次會話的雜訊（下次別重挖）
- 一開始把 port「路徑」誤解成資料夾路徑，實為連接埠；已釐清
- 截圖工具在 headless 對 backdrop-blur/漸層會逾時，改用 DOM 快照 + `eval` 驗證才穩
