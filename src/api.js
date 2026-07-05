import { IMAGE_PROMPT_SYSTEM } from './prompts';
import { LLM_TIMEOUT_MS, EMBED_TIMEOUT_MS, IMAGE_TIMEOUT_MS } from './constants';

/** 建一個帶逾時的 AbortController，回傳 signal 與清除函式 */
function withTimeout(ms) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, clear: () => clearTimeout(id) };
}

/**
 * 文字生成 → 本機 Python 後端 → Claude 訂閱（claude CLI），不耗 API key。
 * Embedding（RAG）與生圖 → 仍直接打 Google Gemini，需要 Gemini key。
 *
 * 文字生成對外介面：callLLM / callLLMStream / callLLMCached，簽章一律 (system, prompt)。
 * Agent SDK 走 CLI，不暴露 temperature / maxOutputTokens，所以這裡也不收這些參數。
 * Cached 版語意上區分「穩定 system」與「易變 prompt」，方便未來接 prompt caching。
 */

// ── 本機後端設定 ─────────────────────────────────────────────
const BACKEND =
  (typeof localStorage !== 'undefined' && localStorage.getItem('novel_backend_url')) ||
  'http://127.0.0.1:8791';
const DEFAULT_MODEL = 'claude-sonnet-5';

// 分工配模型（固定，不靠手動切換）：
// - 規劃類（大綱編排／腦暴／拓展情節／角色設計）用 Opus 拼結構與創意。
// - 寫字類（場景續寫／自動推演／劇本轉散文）用 Sonnet 跑量，又快又省額度。
// - 背景雜務（進度壓縮／反思／記憶壓縮／一致性檢查／關係演化／幕批次反思／讀者模擬）也用 Sonnet。
export const PLANNING_MODEL = 'claude-opus-4-8';
export const WRITING_MODEL = 'claude-sonnet-5';
export const UTILITY_MODEL = 'claude-sonnet-5';

function currentModel() {
  try {
    return localStorage.getItem('novel_claude_model') || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

/** UI 切換寫作模型用（Sonnet 跑量 / Opus 拼品質）。 */
export function setClaudeModel(m) {
  try { localStorage.setItem('novel_claude_model', m); } catch { /* ignore */ }
}
export function getClaudeModel() { return currentModel(); }

// 文字生成的就緒旗標：首次健檢前「樂觀放行」（回 true，免得剛開 app 就誤擋），
// 健檢過後回真實狀態。App 啟動時與週期性呼叫 checkClaude() 更新。
let _claudeReady = false;
let _claudeChecked = false;
export function isClaudeReady() { return _claudeChecked ? _claudeReady : true; }

/** 前端啟動時打這支：後端在不在、Claude CLI 有沒有登入。 */
export async function checkClaude() {
  try {
    const res = await fetch(`${BACKEND}/health`);
    if (!res.ok) { _claudeChecked = true; _claudeReady = false; return { reachable: false, available: false }; }
    const d = await res.json();
    _claudeChecked = true;
    _claudeReady = !!d.claude_available;
    return { reachable: true, available: !!d.claude_available, model: d.default_model };
  } catch {
    _claudeChecked = true;
    _claudeReady = false;
    return { reachable: false, available: false };
  }
}

async function backendGenerate(system, prompt, model) {
  const t = withTimeout(LLM_TIMEOUT_MS);
  try {
    const res = await fetch(`${BACKEND}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ system, prompt, model: model || currentModel() }),
      signal: t.signal,
    });
    if (!res.ok) {
      const tx = await res.text().catch(() => '');
      throw new Error(`後端錯誤 ${res.status}: ${tx.slice(0, 160)}`);
    }
    const d = await res.json();
    return (d.text || '').trim();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`生成逾時（超過 ${Math.round(LLM_TIMEOUT_MS / 1000)} 秒無回應）。請重試，或縮短場景／對話長度。`);
    throw e;
  } finally {
    t.clear();
  }
}

async function* backendStream(system, prompt, model, history) {
  // 串流用「閒置逾時」：每收到一段就重置計時，長輸出不會被誤砍，但真的卡住會中止。
  const ctrl = new AbortController();
  let idle = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);
  const bump = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS); };

  let res;
  try {
    res = await fetch(`${BACKEND}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ system, prompt, model: model || currentModel(), history }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`後端錯誤 ${res.status}: ${t.slice(0, 160)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bump();
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split(/\n\n/);
      buffer = parts.pop() || '';
      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let obj;
        try { obj = JSON.parse(payload); } catch { continue; }
        if (obj.error) throw new Error(obj.error);
        if (obj.text) yield obj.text;
      }
    }
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`串流逾時（超過 ${Math.round(LLM_TIMEOUT_MS / 1000)} 秒無新內容）。請重試，或縮短輸入。`);
    throw e;
  } finally {
    clearTimeout(idle);
  }
}

// ── 文字生成（全部改走 Claude 訂閱）─────────────────────────────
// 第三個參數 model 可選：不傳→吃使用者切換的 currentModel()；傳 UTILITY_MODEL→固定 Sonnet 跑背景雜務。
export async function callLLM(system, prompt, model) {
  return backendGenerate(system, prompt, model);
}

export async function* callLLMStream(system, prompt, model) {
  yield* backendStream(system, prompt, model);
}

export async function callLLMCached(stableSystem, volatilePrompt, model) {
  return backendGenerate(stableSystem, volatilePrompt, model);
}

// ── 以下維持 Google Gemini（Claude 不會做這兩件事）─────────────

/** 官方文件：Gemini API REST `models/{model}:predict` */
const IMAGEN_DEFAULT = 'imagen-4.0-generate-001';

/**
 * 取得文字的語義向量 (Embeddings) — 用於 RAG 檢索。仍走 Gemini，需要 Gemini key。
 */
export async function getEmbedding(apiKey, text) {
  if (!apiKey) throw new Error('需要 Gemini API Key 才能做向量檢索');
  if (!text || !text.trim()) return [];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`;
  const t = withTimeout(EMBED_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/text-embedding-004',
        content: { parts: [{ text }] },
      }),
      signal: t.signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('向量檢索逾時，已略過本次 RAG。');
    throw e;
  } finally {
    t.clear();
  }

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Embedding Error: ${err}`);
  }

  const data = await response.json();
  return data.embedding.values;
}

/** 從 Imagen `:predict` 回應取出第一張圖的 data URL（相容多種 JSON 形狀） */
function extractFirstImageDataUrl(data) {
  if (!data || typeof data !== 'object') return null;
  const lists = [
    data.generatedImages,
    data.predictions,
    data.images,
  ].filter(Boolean);
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const b64 =
        item?.bytesBase64Encoded ??
        item?.imageBytes ??
        item?.image?.imageBytes ??
        item?.image?.bytesBase64Encoded;
      if (typeof b64 === 'string' && b64.length > 20) {
        const mime = item?.mimeType ?? item?.image?.mimeType ?? 'image/png';
        return `data:${mime};base64,${b64}`;
      }
    }
  }
  return null;
}

const KIND_HINT = {
  character:
    'Portrait or character-focused illustration: one clear subject, face and outfit readable, neutral or dramatic lighting, no busy text.',
  scene:
    'Wide establishing shot of the location and mood. Atmosphere and environment first; people absent or tiny silhouettes only.',
  moment:
    'Cinematic still of characters interacting in the scene: clear action that matches the story beat, emotional staging.',
};

/**
 * 把中文劇情脈絡壓成一段英文 Imagen 提示。文字工作 → 走 Claude（callLLM）。
 */
export async function buildEnglishImagePrompt(kind, contextZh) {
  const hint = KIND_HINT[kind] ?? KIND_HINT.moment;
  const user = `Illustration kind: ${kind}
Visual direction: ${hint}

Story / scene context (may be Chinese or mixed):
${(contextZh || '').trim()}

Output a single English paragraph: Imagen-ready prompt only. No quotes, no markdown, no labels.`;
  const text = await callLLM(IMAGE_PROMPT_SYSTEM, user);
  const cleaned = (text || '')
    .replace(/^```[\w]*\n?/i, '')
    .replace(/\n?```$/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!cleaned) throw new Error('無法產生英文生圖提示');
  return cleaned.slice(0, 1800);
}

/**
 * Imagen 文生圖。仍走 Gemini，需要 Gemini key。
 * @see https://ai.google.dev/gemini-api/docs/imagen
 */
export async function generateImagenImage(apiKey, promptEn, options = {}) {
  const {
    model = IMAGEN_DEFAULT,
    sampleCount = 1,
    aspectRatio = '16:9',
    personGeneration = 'allow_adult',
  } = options;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict`;
  const t = withTimeout(IMAGE_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify({
        instances: [{ prompt: String(promptEn || '').slice(0, 2000) }],
        parameters: {
          sampleCount,
          aspectRatio,
          personGeneration,
        },
      }),
      signal: t.signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`生圖逾時（超過 ${Math.round(IMAGE_TIMEOUT_MS / 1000)} 秒）。請重試。`);
    throw e;
  } finally {
    t.clear();
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const msg =
      data?.error?.message ||
      data?.error?.status ||
      (typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 280);
    throw new Error(msg || `HTTP ${res.status}`);
  }
  const dataUrl = extractFirstImageDataUrl(data);
  if (!dataUrl) throw new Error('無法解析圖片回應。請確認帳號已啟用 Imagen 權限，或稍後再試。');
  return dataUrl;
}
