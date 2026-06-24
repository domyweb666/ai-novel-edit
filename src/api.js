import { IMAGE_PROMPT_SYSTEM } from './prompts';

/**
 * 文字生成 → 本機 Python 後端 → Claude 訂閱（claude CLI），不耗 API key。
 * Embedding（RAG）與生圖 → 仍直接打 Google Gemini，需要 Gemini key。
 *
 * 對外維持原本的函式名（callGemini / callGeminiStream / callGeminiCached /
 * callGeminiStreamCached）與簽章——第一個 apiKey 參數對 Claude 無用，保留以免
 * 改動所有呼叫端。temperature / maxOutputTokens 同理保留但不再生效（Agent SDK
 * 走 CLI，不暴露這些旋鈕）。
 */

// ── 本機後端設定 ─────────────────────────────────────────────
const BACKEND =
  (typeof localStorage !== 'undefined' && localStorage.getItem('novel_backend_url')) ||
  'http://127.0.0.1:8770';
const DEFAULT_MODEL = 'claude-sonnet-4-6';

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
  const res = await fetch(`${BACKEND}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system, prompt, model: model || currentModel() }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`後端錯誤 ${res.status}: ${t.slice(0, 160)}`);
  }
  const d = await res.json();
  return (d.text || '').trim();
}

async function* backendStream(system, prompt, model, history) {
  const res = await fetch(`${BACKEND}/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system, prompt, model: model || currentModel(), history }),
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
}

// ── 對外維持原簽章（文字生成全部改走 Claude 訂閱）──────────────
export async function callGemini(_apiKey, systemPrompt, userMsg, _temp, _maxOutputTokens) {
  return backendGenerate(systemPrompt, userMsg);
}

export async function* callGeminiStream(_apiKey, systemPrompt, userMsg, _temp) {
  yield* backendStream(systemPrompt, userMsg);
}

export async function callGeminiCached(_apiKey, stablePrompt, volatileMsg, _temp) {
  return backendGenerate(stablePrompt, volatileMsg);
}

export async function* callGeminiStreamCached(_apiKey, stablePrompt, volatileMsg, _temp) {
  yield* backendStream(stablePrompt, volatileMsg);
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
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'models/text-embedding-004',
      content: { parts: [{ text }] },
    }),
  });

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
 * 把中文劇情脈絡壓成一段英文 Imagen 提示。文字工作 → 走 Claude（callGemini 已改道）。
 */
export async function buildEnglishImagePrompt(apiKey, kind, contextZh) {
  const hint = KIND_HINT[kind] ?? KIND_HINT.moment;
  const user = `Illustration kind: ${kind}
Visual direction: ${hint}

Story / scene context (may be Chinese or mixed):
${(contextZh || '').trim()}

Output a single English paragraph: Imagen-ready prompt only. No quotes, no markdown, no labels.`;
  const text = await callGemini(apiKey, IMAGE_PROMPT_SYSTEM, user, 0.5);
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
  const res = await fetch(url, {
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
  });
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
