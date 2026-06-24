/**
 * 從模型回傳文字取出最外層 JSON 物件（略過 ```json 圍欄；字串內引號／跳脫正確計算括號）
 */
export function extractJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw.trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();

  const start = s.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inString) {
      if (c === '\\') {
        escape = true;
        continue;
      }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/** 修正常見非標準 JSON：尾隨逗號、彎引號 */
export function repairJsonText(s) {
  if (!s) return s;
  let out = s
    .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
  let prev;
  do {
    prev = out;
    out = out.replace(/,(\s*[}\]])/g, '$1');
  } while (out !== prev);
  return out;
}

/**
 * 嘗試解析模型 JSON；失敗時回傳 null
 */
export function parseModelJsonObject(raw) {
  const extracted = extractJsonObject(raw);
  if (!extracted) return null;
  const attempts = [extracted, repairJsonText(extracted)];
  for (const t of attempts) {
    try {
      return JSON.parse(t);
    } catch {
      /* next */
    }
  }
  return null;
}
