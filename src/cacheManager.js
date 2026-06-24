// ─────────────────────────────────────────────────────────────────────────────
// cacheManager.js — Gemini Context Caching 管理器
// 將穩定的 system prompt（角色身份、Lorebook、關係）快取在 Gemini 伺服器端，
// 後續呼叫只需傳 volatile 部分，cached tokens 費用降為 1/4。
// ─────────────────────────────────────────────────────────────────────────────

const GEMINI_MODEL = 'gemini-2.5-flash';
const CACHE_TTL = '300s'; // 5 分鐘

/** 簡易字串雜湊（djb2），用於快取 key 去重 */
function djb2Hash(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * 內存快取表：contentHash -> { name, expireAt }
 * name = Gemini 回傳的 cachedContents 資源 ID
 */
const cacheMap = new Map();

/** 清除過期項目 */
function purgeExpired() {
  const now = Date.now();
  for (const [key, entry] of cacheMap) {
    if (entry.expireAt <= now) cacheMap.delete(key);
  }
}

/**
 * 取得或建立 Gemini Context Cache。
 * @param {string} apiKey
 * @param {string} stablePrompt — 穩定的 system-level 內容（角色身份＋Lorebook＋關係）
 * @returns {Promise<string|null>} cacheName（如 "cachedContents/abc123"），失敗則回傳 null
 */
export async function getOrCreateCache(apiKey, stablePrompt) {
  if (!apiKey || !stablePrompt) return null;

  purgeExpired();
  const hash = djb2Hash(stablePrompt);

  // 命中快取且尚未過期
  const existing = cacheMap.get(hash);
  if (existing && existing.expireAt > Date.now()) {
    return existing.name;
  }

  // 建立新快取
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/cachedContents?key=${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: `models/${GEMINI_MODEL}`,
        contents: [
          { role: 'user', parts: [{ text: stablePrompt }] },
          { role: 'model', parts: [{ text: '我已理解所有設定，準備開始角色扮演。' }] },
        ],
        ttl: CACHE_TTL,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.warn('[CacheManager] 建立快取失敗，退回無快取模式:', res.status, errText.slice(0, 200));
      return null;
    }

    const data = await res.json();
    const name = data.name; // e.g. "cachedContents/abc123"
    if (!name) return null;

    // 計算過期時間
    const ttlSec = parseInt(CACHE_TTL, 10) || 300;
    cacheMap.set(hash, { name, expireAt: Date.now() + ttlSec * 1000 });

    return name;
  } catch (err) {
    console.warn('[CacheManager] 快取建立例外:', err.message);
    return null;
  }
}

/**
 * 使快取失效（例如角色資料或 Lorebook 變更時呼叫）
 */
export function invalidateAllCaches() {
  cacheMap.clear();
}

/**
 * 取得目前快取數量（debug 用）
 */
export function getCacheStats() {
  purgeExpired();
  return { count: cacheMap.size, entries: [...cacheMap.keys()] };
}
