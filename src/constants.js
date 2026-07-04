// ─────────────────────────────────────────────────────────────────────
// constants.js — 集中管理散落各處的「魔術數字」，方便統一調參
// 這些值直接影響「送給模型的 token 量」與「長篇連續性」，改這裡就好。
// ─────────────────────────────────────────────────────────────────────

// 當前場景：buildUserMessage 注入的最近對話條數（超出的靠章節小抄補）
export const HISTORY_WINDOW = 20;

// 跨場景記憶：pastMemories 注入的最近場景數 / 無摘要時每場景展示條數
export const MEMORY_RECENT_SCENES = 4;
export const MEMORY_ENTRIES = 6;

// RAG 檢索取回條數
export const RAG_TOPK = 5;

// 章節進度「自動壓縮」worker
export const HANDOFF_MIN_LEN = 30;   // 場景對話超過此長度才會自動壓縮
export const HANDOFF_STEP = 12;      // 距上次壓縮再累積這麼多條，就再壓一次
export const HANDOFF_MANUAL_MIN = 8; // 手動壓縮的最低對話數

// 角色卡「自動反思」worker
export const REFLECT_STEP = 8;       // 角色新增這麼多「可見對話」就自動反思一次

// 角色卡注入 prompt 的上限（防止長篇線性膨脹）
export const EVENTS_INJECT = 5;      // 注入的最近遭遇事件數
export const DRIFT_INJECT = 3;       // 注入的最近性格漂移數

// 轉散文：對話太長時分段處理，避免單次 token 爆掉
export const PROSE_CHUNK_THRESHOLD = 70;
export const PROSE_CHUNK_SIZE = 50;

// 備份 / 存檔
export const BACKUP_RING_MAX = 6;    // 自動備份保留份數（環形）
export const BACKUP_INTERVAL_MS = 5 * 60 * 1000; // 每 5 分鐘自動備份一次
export const AUTOSAVE_DEBOUNCE_MS = 600; // IndexedDB 寫入 debounce，串流/打字時合併寫

// 前端 → 本機後端請求逾時
export const LLM_TIMEOUT_MS = 240000;
export const EMBED_TIMEOUT_MS = 30000;
export const IMAGE_TIMEOUT_MS = 120000;
