// ─────────────────────────────────────────────────────────────────────────────
// prompts.js  — 所有 AI 提示詞的統一建構模組
// 設計原則：
//   1. System Prompt 負責「身份錨定」與「世界規則」
//   2. User Message 負責「記憶注入」與「當前情境」
//   3. 兩者分離，讓 Gemini 的 systemInstruction 功能充分發揮
// ─────────────────────────────────────────────────────────────────────────────

import {
  HISTORY_WINDOW, MEMORY_RECENT_SCENES, MEMORY_ENTRIES,
  EVENTS_INJECT, DRIFT_INJECT,
} from './constants';

// ── 工具函數 ──────────────────────────────────────────────────────────────────

/**
 * 單一視角過濾：一則訊息只有在「沒指定聽眾」、「這個角色是聽眾之一」或「這句是他自己說的」
 * 時，才算他「聽得到」。這是整個產品「角色只知道自己看到的」在**當前場景**能成立的關鍵。
 * message.audience 為 undefined/null = 全體都聽得到（預設）。
 */
export function visibleHistory(history, charId) {
  return (history || []).filter(m =>
    !m.audience
    || m.speakerId === charId
    || (Array.isArray(m.audience) && m.audience.includes(charId)),
  );
}

/** 從文字中匹配 Lorebook 關鍵詞並注入描述 (若已走 RAG 則跳過關鍵詞匹配) */
export function lorebookInjection(lorebook, searchText, mode = 'auto') {
  // 方案 C: 自動模式 (全量投影)
  if (mode === 'auto') {
    if (!lorebook.length) return '';
    return (
      '\n\n【世界觀設定（全量載入）】\n' +
      lorebook.map(e => `  ▪ ${e.keyword || '設定'}：${e.description || e.content}`).join('\n')
    );
  }

  // 方案 A: RAG 或 關鍵字匹配
  // 如果傳入的 lorebook 有 score 屬性，代表已經經過向量檢索 (RAG)
  const isRag = lorebook.length > 0 && lorebook.some(e => e.score !== undefined);
  const hits = isRag 
    ? lorebook 
    : lorebook.filter(e => e.keyword && searchText.toLowerCase().includes(e.keyword.toLowerCase()));
    
  if (!hits.length) return '';
  return (
    '\n\n【世界觀補充（重點檢索）】\n' +
    hits.map(e => `  ▪ ${e.keyword}：${e.description || e.content}`).join('\n')
  );
}

/** 建立角色間關係描述（注入 system prompt） */
export function relContext(charId, characters, relationships) {
  const lines = [];
  characters.forEach(other => {
    if (other.id === charId) return;
    const key = [charId, other.id].sort().join('|');
    const rel = relationships[key];
    if (!rel) return;
    const t = rel.trust ?? 50;
    const mood =
      t >= 85 ? '深度信任，視對方為盟友'
      : t >= 70 ? '基本信任，態度友善'
      : t >= 50 ? '態度中立，保持觀望'
      : t >= 30 ? '有所保留，暗藏戒心'
      : t >= 15 ? '明顯不信任，充滿懷疑'
      : '極度敵意，幾乎無法合作';
    const notePart = rel.notes ? `（${rel.notes}）` : '';
    lines.push(`  ・${other.name}：${mood} ${notePart}`);
  });
  if (!lines.length) return '';
  return '\n\n【你對其他在場角色的態度】\n' + lines.join('\n');
}

// ── 記憶系統 ─────────────────────────────────────────────────────────────────

/**
 * 建立過去場景的記憶文字（角色局部視角，非上帝視角）
 * 優先使用 AI 生成的摘要；若無摘要則展示原始對話（截斷至最近 8 條）
 */
export function pastMemories(character, currentSceneId) {
  const mems = character.personalMemory.filter(m => m.sceneId !== currentSceneId);
  if (!mems.length) return '';

  // 只取最近 N 個場景，控制 token 消耗
  const recent = mems.slice(-MEMORY_RECENT_SCENES);

  let txt = '\n【你的個人記憶 — 重要：這是你的主觀記憶，不是全知敘事】\n';
  txt += '（你只知道你親眼看到、親耳聽到的事情。不在場時發生的任何事，你都不知道。）\n';

  recent.forEach(m => {
    txt += `\n◈ ${m.actTitle ?? ''}・${m.sceneTitle}\n`;

    if (m.summary) {
      // 已有 AI 壓縮摘要，直接使用（不再附加原始對話，省 ~100 tokens/場景）
      txt += `  [你的記憶摘要] ${m.summary}\n`;
    } else {
      // 無摘要：展示最近數條，並截斷過長文字
      m.entries.slice(-MEMORY_ENTRIES).forEach(e => {
        const prefix = e.isNarrator ? '  [事件] ' : `  ${e.speakerName}：`;
        txt += `${prefix}${e.text.slice(0, 120)}${e.text.length > 120 ? '…' : ''}\n`;
      });
    }
  });

  return txt;
}

// ── 主要 System Prompt（角色身份錨定 + 場景規則）────────────────────────────

/**
 * 穩定部分：角色身份、性格、Lorebook、關係 — 適合做 Context Cache。
 * 在同一場景寫作期間，這些內容幾乎不變。
 */
export function buildStableSystemPrompt({ char, characters, relationships, lorebook, scene, loreMode = 'auto', history = [] }) {
  const searchText = [scene?.setting, scene?.plotGoal, ...history.map(h => h.text)].filter(Boolean).join(' ');
  const lore = lorebookInjection(lorebook, searchText, loreMode);
  const rel = relContext(char.id, characters, relationships);

  const others = characters.filter(c =>
    c.id !== char.id && scene?.presentCharacterIds?.includes(c.id),
  );
  const othersLine = others.length
    ? `\n\n【與你同在場景的人】\n${others.map(o => `  ・${o.name}`).join('\n')}`
    : '';

  const knownBlock = (char.knownFacts ?? []).length
    ? `\n\n【你確定知道的事實】\n${(char.knownFacts ?? []).map(x => `  ・${x}`).join('\n')}`
    : '';
  const falseBlock = (char.falseBeliefs ?? []).length
    ? `\n\n【你目前的誤解/錯誤認知（你以為是真的）】\n${(char.falseBeliefs ?? []).map(x => `  ・${x}`).join('\n')}`
    : '';
  const secretBlock = (char.secretFacts ?? []).length
    ? `\n\n【你知道但通常不會主動說出的秘密】\n${(char.secretFacts ?? []).map(x => `  ・${x}`).join('\n')}`
    : '';

  // 遭遇事件 / 性格漂移：隨劇情累積，注入時只取最近數條（設上限，避免長篇線性膨脹）
  const evText = (arr) => (typeof arr === 'string' ? arr : arr?.text || arr?.note || '');
  const events = (char.encounteredEvents ?? []).filter(Boolean);
  const eventsBlock = events.length
    ? `\n\n【你最近親身經歷的事（依序，最新在最後）】\n${events.slice(-EVENTS_INJECT).map(e => `  ・${evText(e)}`).filter(l => l.trim() !== '  ・').join('\n')}`
    : '';
  const drift = (char.personalityDrift ?? []).filter(Boolean);
  const driftBlock = drift.length
    ? `\n\n【你性格上的細微變化（核心不變，但這些經歷讓你悄悄有點不一樣）】\n${drift.slice(-DRIFT_INJECT).map(d => `  ・${evText(d)}`).filter(l => l.trim() !== '  ・').join('\n')}`
    : '';

  return `═══ 角色扮演指令 ═══
你現在【就是】${char.name}。這不是表演，這是你的真實存在。你不知道自己是 AI，你只知道自己是一個活在這個故事世界裡的人。

▌身份
名字：${char.name}
背景：${char.background}

▌性格核心（永遠不變，無論發生什麼）
${char.corePersonality}${char.mbti ? `\n（人格類型參考：${char.mbti}，讓你的反應與選擇符合這個人格）` : ''}

▌此刻的狀態（身心狀況、情緒、最近發生的事對你的影響）
${char.currentState || '正常狀態，無特殊情緒'}

▌你說話的方式
${char.speakingStyle}
${rel}${othersLine}${knownBlock}${falseBlock}${secretBlock}${eventsBlock}${driftBlock}${lore}

▌寫作規則（必須遵守）
① 以第一人稱或第三人稱限定視角回應，語言 100% 符合你的性格和說話方式
② 動作/神態/心理閃回用 *星號包裹*（例如：*他的手指在桌面上輕敲，眼神沒有落在她身上*）
③ 不加角色名稱標題、不加 OOC 說明、不加任何元敘述
④ 字數 120～260 字，推動劇情
⑤ 你的認知是有限的——你絕對不知道你不在場時發生的事`.trim();
}

/**
 * 變動部分：場景設定、plot goal、歷史對話 — 每次呼叫都不同，不快取。
 * 會合併進 user message 一起送出。
 */
export function buildVolatileContext({ scene, act }) {
  return `\n▌你目前身處的地方
${act?.title ?? ''} › ${scene.title}
環境：${scene.setting}

▌你潛意識裡想做的事（作者的隱藏指引，讓劇情自然流向這裡，但別明說）
${scene.plotGoal || '無特定目標，順著對話發展'}`;
}

/**
 * 原始合併版（向下相容）：將 stable + volatile 合併為單一 system prompt。
 * 不使用 Context Cache 時走這條路。
 */
export function buildSystemPrompt({ char, scene, act, characters, relationships, lorebook, history, loreMode = 'auto' }) {
  const stable = buildStableSystemPrompt({ char, characters, relationships, lorebook, scene, loreMode, history });
  const volatile = buildVolatileContext({ scene, act });
  return (stable + '\n' + volatile).trim();
}

// ── User Message（記憶注入 + 當前情境）──────────────────────────────────────

export function buildUserMessage({ char, scene, act, history }) {
  const memories = pastMemories(char, scene.sceneId);
  let txt = '';

  if (memories) {
    txt += memories + '\n\n';
    txt += '────────────────────────────────\n\n';
  }

  // 跨場景交接：把前一場的收尾帶進來（換場不失憶），僅在有值時注入
  if (scene.incomingContext && scene.incomingContext.trim()) {
    txt += '【前情提要（你記得上一場發生的事，細節可能已模糊）】\n';
    txt += scene.incomingContext.trim() + '\n\n';
    txt += '────────────────────────────────\n\n';
  }

  // 章節進度小抄：把本章稍早（落在最近視窗之外）的內容補回來，維持長章連續性
  if (scene.handoffSummary && scene.handoffSummary.trim()) {
    txt += '【本章稍早的進度（你記得發生過這些，但細節已模糊）】\n';
    txt += scene.handoffSummary.trim() + '\n\n';
    txt += '────────────────────────────────\n\n';
  }

  txt += `【現在：${act?.title ?? ''} › ${scene.title}】\n`;

  // 單一視角：只送這個角色「聽得到」的對話（旁白私密事件、悄悄話、內心 OS 都被過濾）
  const visible = visibleHistory(history, char.id);
  if (!visible.length) {
    txt += '（場景剛剛開始。你是第一個開口或行動的人。環境安靜得出奇。）\n';
  } else {
    // 最近 N 條，截斷過長的單條至 200 字
    visible.slice(-HISTORY_WINDOW).forEach(m => {
      if (m.isNarrator) {
        txt += `\n  ── ${m.text} ──\n`;
      } else {
        const truncated = m.text.length > 200 ? m.text.slice(0, 200) + '…' : m.text;
        txt += `${m.speakerName}：${truncated}\n`;
      }
    });
  }

  txt += `\n${char.name}：`;
  return txt;
}

// ── 記憶摘要（Memory Consolidation）────────────────────────────────────────
/**
 * 將某角色在某場景的原始記憶條目，壓縮成 2-3 句第一人稱主觀摘要
 * 壓縮後取代原始對話，大幅減少跨場景的 token 消耗
 */
export function buildMemorySummaryPrompts(char, memoryEntry) {
  const system = `你是一個記憶壓縮引擎。請從角色「${char.name}」的**第一人稱主觀角度**，
用 2～4 句話概括以下對話記錄中「對這個角色而言最重要的事」。
要求：
- 只寫對角色有情感或情節意義的事
- 用主觀語氣（「我看到…」「我意識到…」「他/她對我說…」）
- 不要包含角色本人不在場時的信息
- 不要加任何前言或標題，直接輸出摘要`;

  const dialogueText = memoryEntry.entries
    .map(e => (e.isNarrator ? `[事件] ${e.text}` : `${e.speakerName}：${e.text}`))
    .join('\n');

  const user = `場景：${memoryEntry.actTitle ?? ''}・${memoryEntry.sceneTitle}

對話記錄：
${dialogueText}

請以「${char.name}」的第一人稱視角，輸出記憶摘要：`;

  return { system, user };
}

// ── 章節進度 handoff（壓縮本章稍早內容，維持長章連續性）──────────────────────
/**
 * 把整章對話壓成一段「進度交接小抄」。供 buildUserMessage 在最近 20 條之前注入，
 * 讓角色在長章裡不會忘掉前面發生的事，又不必把每一句逐字塞進 prompt。
 */
export function buildHandoffPrompts(scene, act) {
  const system = `你是小說的「章節進度交接員」。請把以下整章對話，壓成一段給「下一段續寫」用的進度小抄。
要求：
- 客觀第三人稱、條列重點，控制在 6～10 行內。
- 必須涵蓋：① 已發生的關鍵事件 ② 角色狀態與彼此關係的變化 ③ 尚未解開的伏筆／懸念 ④ 當前的情緒與張力 ⑤ 劇情正往哪走（下一步的鉤子）。
- 只寫實際發生過的事，不要腦補沒出現的情節。
- 直接輸出小抄內容，不要前言、不要標題。`;

  const historyText = (scene.history ?? [])
    .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `章節：${act?.title ?? ''} › ${scene.title}
環境：${scene.setting || '（未設定）'}
${scene.plotGoal ? `本章張力：${scene.plotGoal}` : ''}

整章對話：
${historyText}

請輸出進度小抄：`;

  return { system, user };
}

/**
 * 增量壓縮：把「先前的小抄 + 新增的對話」合併更新成一份最新小抄。
 * 給自動壓縮 worker 用——不必每次重壓整章，token 恆定。
 */
export function buildIncrementalHandoffPrompts(scene, act, prevSummary, newMsgs) {
  const system = `你是小說的「章節進度交接員」。這是一段長場景的續寫：已有一份先前的進度小抄，再加上一批新對話。
請把兩者「合併更新」成一份新的、連貫的最新進度小抄（不是只寫新的那段，而是整合成完整的最新版）。
要求：
- 客觀第三人稱、條列重點，控制在 8～12 行內。
- 必須涵蓋：① 已發生的關鍵事件 ② 角色狀態與彼此關係變化 ③ 未解伏筆／懸念 ④ 當前情緒張力 ⑤ 劇情往哪走。
- 只寫實際發生過的事，不要腦補。
- 直接輸出小抄內容，不要前言、不要標題。`;

  const newText = (newMsgs ?? [])
    .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `章節：${act?.title ?? ''} › ${scene.title}
${prevSummary && prevSummary.trim() ? `先前的進度小抄：\n${prevSummary.trim()}\n` : '（先前尚無小抄）\n'}
新發生的對話：
${newText || '（無）'}

請輸出「合併後」的最新進度小抄：`;

  return { system, user };
}

// ── 角色狀態反思 ──────────────────────────────────────────────────────────────
export function buildReflectionPrompts(char, scene, act) {
  const system = `你是一位小說助理。根據以下場景對話，分析角色「${char.name}」在這段經歷後的心理與生理狀態變化。

輸出一到兩句話，格式：「第三人稱現在式」，描述角色此刻的：
  - 主要情緒（憤怒/恐懼/困惑/悲傷/希望…）
  - 身體狀況（受傷/疲憊/緊繃…，如果相關）
  - 心理包袱或新形成的信念/懷疑

只輸出那一到兩句話，不要有任何前言、標題、解釋或引號包裹。`;

  const histText = scene.history
    .slice(-20)
    .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `角色：${char.name}
現有狀態：${char.currentState || '（未設定）'}

場景（${act?.title ?? ''}・${scene.title}）發生的事：
${histText}

請輸出更新後的狀態描述：`;

  return { system, user };
}

/**
 * 反思 V2：一次輸出「新狀態 + 一件遭遇事件 + 選擇性的性格漂移」。
 * - state 更新 currentState（本就設計成動態欄位）
 * - event 追加進 encounteredEvents（角色卡的「遭遇事件」日誌，不覆蓋）
 * - drift 追加進 personalityDrift（細微漂移，corePersonality 永遠不動）
 * 傳入 visibleHist（已依單一視角過濾），確保反思也不是上帝視角。
 */
export function buildReflectionV2Prompts(char, scene, act, visibleHist) {
  const system = `你是小說角色心理分析師。根據角色「${char.name}」在這段場景中「親身經歷」的內容，輸出他的變化。
輸出純 JSON（不要 markdown、不要多餘文字）：
{"state":"更新後的當前狀態（第三人稱現在式，1-2 句：情緒＋身體＋新形成的想法）","event":"這段對他而言最關鍵的一件遭遇（一句話，之後他會一直記得）","drift":"若這段經歷讓他的性格出現細微鬆動就寫一句方向性描述，否則給空字串"}
規則：
- 只根據他在場、看得到的內容分析，不要用上帝視角，也不要引用他不在場時的事。
- drift 是細微、方向性的（例：「對權威更不信任了一點」「開始懷疑自己一直相信的說法」），不是翻轉人設；沒有明顯變化就給 ""。
- 嚴格輸出可被 JSON.parse 解析的物件。`;

  const histText = (visibleHist ?? [])
    .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `角色：${char.name}
核心性格（不可改變）：${char.corePersonality || '（未設定）'}
現有狀態：${char.currentState || '（未設定）'}

他在【${act?.title ?? ''}・${scene.title}】親身經歷的：
${histText || '（無）'}

請輸出 JSON：`;

  return { system, user };
}

// ── 輕量一致性檢查（生成後校驗，命中標紅，不自動改）───────────────────────────
/**
 * 檢查某角色的一句發言，是否和他的設定/已知事實/本章進度矛盾，
 * 或洩漏了他「不該知道」的資訊（上帝視角穿幫）。只標問題，不改稿。
 */
export function buildConsistencyCheckPrompts(char, msgText, scene) {
  const system = `你是小說連續性審查員。判斷角色「${char.name}」的這句發言，是否有以下問題：
① 和他的核心性格／已知事實／本章進度自相矛盾；
② 洩漏了他這個「單一視角」角色不該知道的資訊（上帝視角穿幫）；
③ 明顯 OOC（脫離人設）。
輸出純 JSON：{"ok":true 或 false,"issues":["具體問題（引用哪裡矛盾）"]}
只挑真正的矛盾或穿幫，用字風格不算問題。沒問題就 {"ok":true,"issues":[]}。`;

  const facts = [
    ...(char.knownFacts ?? []).map(x => `確定知道：${x}`),
    ...(char.falseBeliefs ?? []).map(x => `誤以為真：${x}`),
    ...(char.secretFacts ?? []).map(x => `隱藏秘密：${x}`),
  ].join('\n');

  const user = `角色：${char.name}
核心性格：${char.corePersonality || '（未設定）'}
當前狀態：${char.currentState || '（未設定）'}
私有知識：
${facts || '（無）'}
本章進度小抄：${scene.handoffSummary || '（無）'}

他剛說的這句：
${msgText}

請輸出 JSON：`;

  return { system, user };
}

// ── 關係矩陣自動演化（單場景）───────────────────────────────────────────────
export function buildRelationshipEvolutionPrompts(scene, characters, relationships) {
  const present = characters.filter(c => scene.presentCharacterIds.includes(c.id));
  const charList = present.map(c => `[${c.id}] ${c.name}`).join('\n');
  const relLines = [];
  for (let i = 0; i < present.length; i++) {
    for (let j = i + 1; j < present.length; j++) {
      const a = present[i];
      const b = present[j];
      const key = [a.id, b.id].sort().join('|');
      const rel = relationships[key] ?? { trust: 50, notes: '' };
      relLines.push(`${key}: trust=${rel.trust ?? 50}, notes=${rel.notes || ''}`);
    }
  }

  const system = `你是一個戲劇關係分析器。根據場景對話內容，推估角色間信任度變化。
請輸出純 JSON（不要 markdown）格式：
{"updates":[{"key":"idA|idB","trustDelta":-8,"note":"一句話原因"}]}

規則：
1) trustDelta 範圍僅允許 -12 到 +12 的整數。
2) 沒有明顯互動就不要更新。
3) note 要具體指向此場景中的事件。`;

  const historyText = scene.history
    .slice(-30)
    .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `場景：${scene.title}
在場角色：
${charList || '（無）'}

目前關係：
${relLines.join('\n') || '（尚無資料）'}

本場景對話：
${historyText}

請輸出 JSON：`;

  return { system, user };
}

// ── 幕結束批次反思（按角色）───────────────────────────────────────────────
export function buildActBatchReflectionPrompts(char, act, actScenes) {
  const snippets = actScenes
    .filter(s => s.presentCharacterIds.includes(char.id))
    .flatMap(s =>
      s.history.map(m =>
        m.isNarrator ? `[${s.title} 事件] ${m.text}` : `[${s.title}] ${m.speakerName}：${m.text}`,
      ),
    )
    .slice(-80)
    .join('\n');

  const system = `你是一位小說角色弧線分析師。請根據整幕內容，更新角色「當前狀態」。
輸出要求：
- 第三人稱現在式
- 2 句以內
- 要包含：主要情緒、新的信念/偏見、必要時的身體狀況
- 只輸出內容本身，不要標題`;

  const user = `幕：${act.title}
角色：${char.name}
核心性格：${char.corePersonality}
原本狀態：${char.currentState || '（未設定）'}

整幕與此角色相關的紀錄：
${snippets || '（無）'}

請輸出更新後狀態：`;

  return { system, user };
}

// ── 劇本轉散文 ───────────────────────────────────────────────────────────────
const PROSE_STYLES = {
  hardboiled:
    '冷硬派推理小說。文筆簡練犀利，大量感官細節，帶有疲憊與反諷語氣。' +
    '參考作家：雷蒙德·錢德勒、詹姆斯·艾爾羅伊。句子短，節奏快，留白多。',
  literary:
    '純文學風格。意象豐富、隱喻獨特，注重人物內心的細微波瀾。' +
    '文字帶有詩意與哲思，句子可以長而迂迴，允許時間跳接與意識流片段。',
  pov_first:
    '第一人稱限定視角。選場景中戲份最重的角色作為敘述者，直接以「我」呈現。' +
    '強調主觀感受、偏見、誤判與內心獨白。讀者只能知道「我」知道的事。',
  cinematic:
    '電影鏡頭感散文。精確的視覺化場景描述，切換鏡頭般的節奏。' +
    '大量外顯的行為與環境描寫，最小化心理旁白，像是電影分鏡稿改寫成散文。',
};

export function buildProsePrompts(scene, act, style) {
  const styleDesc = PROSE_STYLES[style] ?? PROSE_STYLES.hardboiled;

  const system = `你是一位專業小說作家。將下列「劇本式推演記錄」轉化為文學性的小說散文。

【寫作風格】：${styleDesc}

【轉化要求】
1. 大量加入環境的感官描寫（視覺細節、聲音、氣味、溫度）。
2. 在對話間插入人物的肢體語言、微表情與內心活動。
3. 對話自然融入敘述，避免「名字：台詞」的劇本格式。
4. 旁白/事件無縫融入場景敘述。
5. 字數 800～2500 字，根據原始素材豐富程度決定。
6. 直接輸出小說文本，不要加任何前言、後記或標題。`;

  const historyText = scene.history
    .map(m => (m.isNarrator ? `[旁白/事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `場景：${act?.title ?? ''} › ${scene.title}
環境描述：${scene.setting}
${scene.plotGoal ? `場景核心張力：${scene.plotGoal}` : ''}

劇本記錄：
${historyText}`;

  return { system, user };
}

/**
 * 長場景分段轉稿：只轉「這一段」對話，並承接前一段結尾。
 * 供 ProseModal 在對話過長時分段呼叫，避免單次 token 爆掉。
 */
export function buildProseChunkPrompts(scene, act, style, msgs, part) {
  const styleDesc = PROSE_STYLES[style] ?? PROSE_STYLES.hardboiled;
  const system = `你是一位專業小說作家。將「劇本式推演記錄」轉化為文學性的小說散文。

【寫作風格】：${styleDesc}

這是一個長場景的第 ${part.index}/${part.total} 段。${part.index > 1 ? '請自然承接前文的語氣與情境，不要重寫開頭、不要加任何小標題或「續前」字樣。' : ''}
【轉化要求】
1. 大量環境感官描寫（視覺、聲音、氣味、溫度）與人物肢體、微表情、內心活動。
2. 對話自然融入敘述，避免「名字：台詞」的劇本格式。
3. 旁白/事件無縫融入場景敘述。
4. 只輸出這一段的小說文本，不要前言、後記或標題。`;

  const historyText = (msgs ?? [])
    .map(m => (m.isNarrator ? `[旁白/事件] ${m.text}` : `${m.speakerName}：${m.text}`))
    .join('\n');

  const user = `場景：${act?.title ?? ''} › ${scene.title}
環境描述：${scene.setting}
${scene.plotGoal ? `場景核心張力：${scene.plotGoal}` : ''}
${part.prevTail ? `\n前一段的結尾（僅供承接，請勿重寫這段內容）：\n…${part.prevTail}\n` : ''}
本段劇本記錄：
${historyText}`;

  return { system, user };
}

// ── Imagen 配圖：英文提示（由 Gemini 從劇情組裝）──────────────────────────────

/** 供 api.js `buildEnglishImagePrompt` 使用的 system 指令 */
export const IMAGE_PROMPT_SYSTEM = `You write concise English prompts for Google's Imagen image generation (English only).
Rules:
- Output exactly one paragraph of plain text: the final prompt only.
- Describe subject, setting, lighting, camera feel, and art style (e.g. cinematic still, concept art, soft painterly).
- No readable text, letters, or watermarks in the scene unless the user explicitly needs signage (prefer no text).
- Avoid copyrighted character names; use generic descriptions if needed.`;

/**
 * 從當前場景與在場角色組裝給「英文生圖提示」用的中文脈絡（可含對白摘錄）。
 */
export function buildImageContextZh(scene, act, presentChars) {
  const lines = [];
  if (act?.title) lines.push(`【幕】${act.title}`);
  lines.push(`【場景】${scene?.title || ''}`);
  if (scene?.setting) lines.push(`【環境】${scene.setting}`);
  if (scene?.plotGoal) lines.push(`【場景目標】${scene.plotGoal}`);
  presentChars.forEach(c => {
    const bits = [
      c?.name,
      c?.background && `背景：${c.background}`,
      c?.corePersonality && `性格：${c.corePersonality}`,
      c?.currentState && `當前狀態：${c.currentState}`,
    ].filter(Boolean);
    if (bits.length) lines.push(`【角色】${bits.join('；')}`);
  });
  const hist = scene?.history || [];
  const tail = hist.slice(-8).map(m =>
    (m.isNarrator ? `[旁白] ${m.text}` : `${m.speakerName}：${m.text}`),
  );
  if (tail.length) lines.push(`【近期對白摘錄】\n${tail.join('\n')}`);
  return lines.join('\n');
}

/** 單一角色的生圖脈絡（角色肖像用，不夾場景對白） */
export function buildCharImageContextZh(char) {
  return [
    `【角色】${char?.name || ''}`,
    char?.background && `背景：${char.background}`,
    char?.corePersonality && `性格：${char.corePersonality}`,
    char?.currentState && `當前狀態：${char.currentState}`,
    char?.speakingStyle && `說話風格：${char.speakingStyle}`,
  ].filter(Boolean).join('\n');
}

// ── Brainstorming (Rough Draft Generator) ───────────────────────────────────

export function buildBrainstormSystemPrompt() {
  return `你是一位專業且極具創意的小說架構師。你的任務是協助作者將一個「模糊的想法」轉化為具備商業價值與文學深度的「小說雛形」。

請根據作者提供的概念，生成以下內容：
1. 核心衝突 (Primary Conflict)：定義故事最核心的動力。
2. 角色設定 (Key Characters)：提供 2-3 位核心角色，包含姓名、背景、核心性格，以及「單一視角」需要的私有知識（各給 1-2 條：確定知道的事、不會說的秘密、誤以為為真的事）。
3. 劇情大綱 (Plot Outline)：將故事分為「三幕式結構」(或起承轉合)，並在每一幕下列出 2-3 個關鍵場景 (Scenes)。

請使用 JSON 格式回傳，結構如下（僅輸出此一 JSON 物件，勿加 markdown 或說明文字）：
{
  "conflict": "...",
  "characters": [{ "name": "...", "background": "...", "personality": "...", "knownFacts": ["..."], "secretFacts": ["..."], "falseBeliefs": ["..."] }],
  "outline": [
    { "actTitle": "第一幕：...", "scenes": [{ "title": "...", "plotGoal": "...", "setting": "..." }] }
  ]
}

嚴格要求：必須是可用 JSON.parse 解析的標準 JSON——字串內的雙引號請改為 \\" 或改用單引號語意避免雙引號；陣列／物件最後一項後面不可有逗號；不要用尾隨逗號。
請確保內容有創意，且場景描述具體、有對比感、具備戲劇性。
語言：請使用繁體中文。`;
}

export function buildBrainstormUserPrompt(concept) {
  return `以下是我的初步構思，請以此為基礎幫我生成完整的小說架構：\n\n"${concept}"`;
}

// ── Enhance Outline（進行中的小說：把一句劇情走向拓展成場景卡）──────────────

export function buildEnhanceOutlineSystemPrompt() {
  return `你是一位專業的小說架構師。作者已經有一部進行中的小說，現在想沿著一個新的劇情走向「拓展」故事。
你的任務：把作者這句（可能很模糊的）走向，具體化成若干個「場景」，並確保與既有的故事結構、角色、氛圍相容、能自然銜接。

請使用 JSON 格式回傳（僅輸出此一 JSON 物件，勿加 markdown 或說明文字）：
{
  "outline": [
    { "actTitle": "第X幕：...", "scenes": [{ "title": "場景名", "plotGoal": "這場要推進什麼", "setting": "地點與氛圍（1-2句，具體有畫面感）" }] }
  ]
}

規則：
- 若作者要「加進現有的某一幕」，outline 只回一個元素，actTitle 用該幕名稱，scenes 放要新增的場景（2-4 個）。
- 若作者要「新增為新的一幕」，可回 1-2 個新幕，每幕 2-4 個場景。
- 場景要具體、有戲劇性與對比感，能接續既有劇情，不要重複已存在的場景。
- 嚴格標準 JSON：不可有尾隨逗號；字串內若需引號請用單引號語意，避免未跳脫的雙引號。
- 語言：繁體中文。`;
}

export function buildEnhanceOutlineUserPrompt({ direction, novelTitle, acts = [], characters = [], mode = 'new', targetActTitle = '' }) {
  const structure = acts.length
    ? acts.map(a => {
        const scenes = (a.scenes || [])
          .map(s => `    - ${s.title}${s.plotGoal ? `（${s.plotGoal}）` : ''}`)
          .join('\n');
        return `  ${a.title}\n${scenes || '    - （尚無場景）'}`;
      }).join('\n')
    : '  （目前還沒有任何幕）';
  const names = characters.map(c => c.name).filter(Boolean).join('、') || '（尚無角色）';
  const how = mode === 'new'
    ? '請新增為新的一幕（必要時可兩幕），延續整體故事。'
    : `請把新場景加進「${targetActTitle}」這一幕，延續其既有場景，不要重複。`;
  return `【現有故事脈絡】
故事名稱：${novelTitle || '（未命名）'}
現有結構：
${structure}
主要角色：${names}

【作者想拓展的走向】
${direction}

【產出方式】
${how}`;
}
