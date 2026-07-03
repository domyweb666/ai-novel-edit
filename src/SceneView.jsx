import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import {
  Play, RefreshCw, BookOpen, Sparkles, Brain, Feather,
  GitBranch, Settings2, Settings, ChevronDown, ChevronUp, Users, Archive, Link2, Flag, Save, Columns3, Crown, Workflow, SlidersHorizontal, Zap, Layers, Check, RotateCcw,
  Image as ImageIcon, X, Download, BarChart3,
} from 'lucide-react';
import { useNovel } from './context';
import { callLLM, callLLMCached, buildEnglishImagePrompt, generateImagenImage, isClaudeReady } from './api';
import { useNovelStore } from './store';
import RichTextEditor from './RichTextEditor';
import {
  buildStableSystemPrompt,
  buildVolatileContext,
  buildUserMessage,
  buildReflectionV2Prompts,
  buildMemorySummaryPrompts,
  buildRelationshipEvolutionPrompts,
  buildActBatchReflectionPrompts,
  buildImageContextZh,
  buildHandoffPrompts,
  buildConsistencyCheckPrompts,
  visibleHistory,
} from './prompts';
import { RAG_TOPK } from './constants';
import { putImage, getImageURL, deleteImage } from './imageStore';
import { isAutoReflectOn, setAutoReflect } from './autoReflectFlag';
import ImageThumb from './ImageThumb';
import { PALETTE, getColor } from './colors';
import { toast } from './Toast';

// 世界觀檢索：RAG 命中就用命中；沒命中、沒 key 或出錯都退回「全量 lorebook 走關鍵字匹配」，
// 絕不變成空（舊版沒 key 時 lore 會整個消失）。
async function resolveLore({ key, loreMode, lorebook, scene, history }) {
  if (loreMode !== 'rag' || !lorebook?.length) return lorebook;
  if (!key) return lorebook; // 沒 Gemini key → 交給 lorebookInjection 的關鍵字匹配分支
  try {
    const { retrieveRelevantLore } = await import('./rag.js');
    const contextText = [scene.setting, scene.plotGoal, ...(history ?? []).slice(-10).map(h => h.text)].join(' ');
    const hits = await retrieveRelevantLore(key, contextText, lorebook, RAG_TOPK, (id, vec) => {
      useNovelStore.getState().updateLorebookEmbedding(id, vec);
    });
    return hits && hits.length ? hits : lorebook;
  } catch (err) {
    console.warn('RAG error, fallback to keyword lorebook', err);
    return lorebook;
  }
}


// ── Strip HTML tags for plain-text display ──────────────────────────
const stripHtml = (html) => {
  if (!html) return '';
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent || '';
};

// ── Render text: *action* → italic ───────────────────────────────────
function renderText(text) {
  return text.split(/(\*[^*\n]+\*)/).map((part, i) =>
    part.startsWith('*') && part.endsWith('*') ? (
      <em
        key={i}
        className="text-stone-500 dark:text-stone-500 not-italic text-[0.95em] leading-[1.75] font-normal"
      >
        {part.slice(1, -1)}
      </em>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** 單行內：敘述較淡、「」內對話加粗加深（依範本層級） */
function renderLineSegments(line) {
  const segments = String(line).split(/(「[\s\S]*?」)/g);
  return segments.map((segment, i) => {
    if (!segment) return null;
    const isDialogue = segment.startsWith('「') && segment.endsWith('」');
    const inner = renderText(segment);
    if (isDialogue) {
      return (
        <span key={i} className="font-semibold text-stone-900 dark:text-stone-50">
          {inner}
        </span>
      );
    }
    return (
      <span key={i} className="font-normal text-stone-600 dark:text-stone-400">
        {inner}
      </span>
    );
  });
}

function renderParagraphInline(para) {
  const lines = String(para).split('\n');
  return lines.map((line, li) => (
    <React.Fragment key={li}>
      {li > 0 ? <br /> : null}
      {renderLineSegments(line)}
    </React.Fragment>
  ));
}

/** 場景訊息正文：段落間距 + 對話／敘述對比 */
function renderStoryMessageBody(text) {
  if (!text?.trim()) return null;
  return text
    .split(/\n\s*\n/)
    .filter(p => p.trim())
    .map((para, pi) => (
      <p key={pi} className={`text-pretty leading-[1.88]${pi > 0 ? ' mt-6' : ''}`}>
        {renderParagraphInline(para)}
      </p>
    ));
}

// ─────────────────────────────────────────────────────────────────────
const SceneView = forwardRef(function SceneView(
  {
    onOpenProse,
    onOpenStats = () => {},
    onOpenCharCoach = () => {},
    sidebarCollapsed = false,
  },
  ref,
) {
  const { state, dispatch } = useNovel();
  const { characters, acts, relationships, lorebook, apiKey, currentSceneId, loreMode } = state;

  // Resolve current scene + act
  const rawCurrentScene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
  const currentScene = rawCurrentScene?.workingDraft?.enabled
    ? {
        ...rawCurrentScene,
        setting: rawCurrentScene.workingDraft.setting,
        plotGoal: rawCurrentScene.workingDraft.plotGoal,
        presentCharacterIds: [...(rawCurrentScene.workingDraft.presentCharacterIds ?? [])],
        history: [...(rawCurrentScene.workingDraft.history ?? [])],
        proseOutput: rawCurrentScene.workingDraft.proseOutput || '',
      }
    : rawCurrentScene
      ? {
          ...rawCurrentScene,
          presentCharacterIds: Array.isArray(rawCurrentScene.presentCharacterIds)
            ? rawCurrentScene.presentCharacterIds
            : [],
          history: Array.isArray(rawCurrentScene.history) ? rawCurrentScene.history : [],
        }
      : null;
  const currentAct = currentScene ? acts.find(a => a.actId === currentScene.actId) : null;

  const [generating, setGenerating] = useState(false);
  const [generatingId, setGeneratingId] = useState(null);
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const streamingMessage = useNovelStore(s => s.streamingMessage);
  const [reflecting, setReflecting] = useState(null); // charId or null
  const [evolvingRel, setEvolvingRel] = useState(false);
  const [endingAct, setEndingAct] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [narratorInput, setNarratorInput] = useState('');
  // 單一視角：空 = 全體聽得到；非空 = 只有這些角色（＋發話者）聽得到（悄悄話／內心 OS）
  const [audienceIds, setAudienceIds] = useState([]);
  const [autoReflectUI, setAutoReflectUI] = useState(isAutoReflectOn());
  const [checkingConsistency, setCheckingConsistency] = useState(false);
  const [flaggedMsgs, setFlaggedMsgs] = useState({}); // { [msgId]: issues[] }
  const [actRunning, setActRunning] = useState(false); // book-level 自動編排本幕
  // Auto-collapse config when scene already has setting & characters filled in
  const sceneReady = rawCurrentScene?.setting?.trim() && (rawCurrentScene?.presentCharacterIds ?? []).length > 0;
  const [configOpen, setConfigOpen] = useState(!sceneReady);
  const [autoRounds, setAutoRounds] = useState(4);
  const [autoMode, setAutoMode] = useState('round_robin'); // round_robin | random
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoNarratorEvery, setAutoNarratorEvery] = useState(0); // 0 = off
  const [autoNarratorTemplate, setAutoNarratorTemplate] = useState('局勢突然出現新變化，空氣變得更緊繃。');
  const [autoStopKeyword, setAutoStopKeyword] = useState('');
  const [autoFromCanon, setAutoFromCanon] = useState(true);
  const [autoMetrics, setAutoMetrics] = useState([]);
  const autoStopRef = useRef(false);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [diffA, setDiffA] = useState('');
  const [diffB, setDiffB] = useState('');
  const [showDiff, setShowDiff] = useState(false);
  /** 收合自動推演、版本、次要動作，讓主畫面更聚焦（參考簡潔寫作介面） */
  const [dockExpanded, setDockExpanded] = useState(false);
  const [isExpertMode, setIsExpertMode] = useState(false);

  /** Imagen 配圖預覽（Gemini 組英文 prompt → Imagen 出圖） */
  const [imgModal, setImgModal] = useState(null); // { dataUrl, kind, promptEn }
  const [imgLoading, setImgLoading] = useState(false);
  const chatEndRef = useRef(null);

  useImperativeHandle(ref, () => ({
    openSceneConfig: () => {
      setConfigOpen(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    toggleAdvancedDock: () => setDockExpanded(v => !v),
  }));

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentScene?.history, generating]);

  // 換場景時把「聽眾」重置為全體，避免上一場的悄悄話設定殘留
  useEffect(() => { setAudienceIds([]); }, [currentSceneId]);

  const runImageGen = useCallback(
    async kind => {
      const key = apiKey.trim();
      if (!key) {
        toast.warn('請先在「⋯ 更多」中設定 Gemini API Key');
        return;
      }
      if (!currentScene) return;
      const pcs = characters.filter(c => (currentScene.presentCharacterIds ?? []).includes(c.id));
      setImgLoading(true);
      try {
        const ctx = buildImageContextZh(currentScene, currentAct, pcs);
        const en = await buildEnglishImagePrompt(kind, ctx);
        const aspectRatio = kind === 'character' ? '3:4' : '16:9';
        const dataUrl = await generateImagenImage(key, en, { aspectRatio });
        // 持久化：blob 進 imageStore，場景只存輕量 imageId 引用（不塞 base64 進 persist）
        let imageId = null;
        try {
          imageId = await putImage(dataUrl);
          useNovelStore.getState().addSceneImage(currentScene.sceneId, { id: imageId, kind, promptEn: en, createdAt: Date.now() });
        } catch (err) {
          console.warn('persist image failed', err);
        }
        setImgModal({ dataUrl, kind, promptEn: en, imageId });
      } catch (e) {
        toast.error('生圖失敗：' + e.message);
      } finally {
        setImgLoading(false);
      }
    },
    [apiKey, currentScene, currentAct, characters],
  );

  const downloadImage = async (im) => {
    if (!im) return;
    const url = im.dataUrl || await getImageURL(im.imageId);
    if (!url) { toast.error('找不到圖片檔'); return; }
    const a = document.createElement('a');
    a.href = url;
    a.download = `novel-${im.kind || 'image'}-${Date.now()}.png`;
    a.click();
  };

  // ── Generate character response ─────────────────────────────────
  const generateOne = useCallback(async (char, historyOverride = null, sceneOverride = null) => {
    const key = apiKey.trim();
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請確認後端視窗已啟動，且已用 claude 登入'); return; }
    if (!currentScene) return;
    try {
      const sceneInput = sceneOverride ?? currentScene;
      const historyInput = historyOverride ?? sceneInput.history;

      const relevantLore = await resolveLore({ key, loreMode, lorebook, scene: sceneInput, history: historyInput });

      // Context Caching：穩定部分快取，變動部分每次送
      const stablePrompt = buildStableSystemPrompt({
        char, characters, relationships, lorebook: relevantLore, scene: sceneInput, loreMode, history: historyInput,
      });
      const volatileCtx = buildVolatileContext({ scene: sceneInput, act: currentAct });
      const user = buildUserMessage({ char, scene: sceneInput, act: currentAct, history: historyInput });
      const fullUser = volatileCtx + '\n\n' + user;
      const text = await callLLMCached(stablePrompt, fullUser);
      return text || '（角色沉默不語……）';
    } catch (e) {
      toast.error('生成失敗：' + e.message);
      return null;
    }
  }, [apiKey, currentScene, currentAct, characters, relationships, lorebook, dispatch]);

  const generate = useCallback(async (char) => {
    if (!ensureSceneWritable()) return;
    setGenerating(true);
    setGeneratingId(char.id);
    const key = apiKey.trim();
    if (!isClaudeReady()) {
      toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入');
      setGenerating(false); setGeneratingId(null);
      return;
    }
    try {
      const sceneInput = currentScene;
      const historyInput = sceneInput.history;

      const relevantLore = await resolveLore({ key, loreMode, lorebook, scene: sceneInput, history: historyInput });

      // Context Caching：穩定部分快取，變動部分每次送
      const stablePrompt = buildStableSystemPrompt({
        char, characters, relationships, lorebook: relevantLore, scene: sceneInput, loreMode, history: historyInput,
      });
      const volatileCtx = buildVolatileContext({ scene: sceneInput, act: currentAct });
      const user = buildUserMessage({ char, scene: sceneInput, act: currentAct, history: historyInput });
      const fullUser = volatileCtx + '\n\n' + user;

      const fullText = (await callLLMCached(stablePrompt, fullUser)).trim();
      if (!fullText) {
        toast.warn('生成結果為空（模型未回傳文字）。請再試一次，或檢查場景／在場角色設定。');
        return;
      }

      dispatch({
        type: 'ADD_MSG',
        sceneId: currentScene.sceneId,
        message: {
          id: Date.now().toString(),
          speakerId: char.id,
          speakerName: char.name,
          text: fullText,
          isNarrator: false,
          ...(audienceIds.length ? { audience: [...audienceIds] } : {}),
        },
      });
    } catch (e) {
      toast.error('生成失敗：' + e.message);
    } finally {
      setGenerating(false);
      setGeneratingId(null);
      useNovelStore.getState().setStreamingMessage(null);
    }
  }, [apiKey, currentScene, currentAct, characters, relationships, lorebook, dispatch, audienceIds]);

  const runAuto = async () => {
    if (!ensureSceneWritable()) return;
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentScene) return;
    const actors = presentChars;
    if (!actors.length) { toast.warn('請先設定在場角色'); return; }
    const rounds = Math.max(1, Math.min(20, Number(autoRounds) || 1));
    const narratorEvery = Math.max(0, Math.min(20, Number(autoNarratorEvery) || 0));
    const stopKeyword = autoStopKeyword.trim();

    autoStopRef.current = false;
    setAutoRunning(true);
    setDockExpanded(true);
    setGenerating(true);
    setAutoMetrics([]);
    let baseScene = currentScene;
    if (autoFromCanon && currentScene.canonVersionId) {
      const canonVer = getVersion(currentScene.canonVersionId);
      if (canonVer) {
        baseScene = {
          ...currentScene,
          setting: canonVer.snapshot.setting,
          plotGoal: canonVer.snapshot.plotGoal,
          presentCharacterIds: [...(canonVer.snapshot.presentCharacterIds ?? currentScene.presentCharacterIds)],
          history: [...(canonVer.snapshot.history ?? [])],
          proseOutput: canonVer.snapshot.proseOutput || '',
        };
      }
    }

    let virtualHistory = [...baseScene.history];
    const evalRound = (msgText, historyNow) => {
      const last = historyNow.filter(m => !m.isNarrator).slice(-2);
      const prevText = last.length > 1 ? (last[last.length - 2]?.text || '') : '';
      const overlap = (() => {
        const a = new Set(prevText.split(/[\s，。！？、,.!?]/).filter(Boolean));
        const b = new Set(msgText.split(/[\s，。！？、,.!?]/).filter(Boolean));
        if (!a.size || !b.size) return 0;
        let inter = 0;
        b.forEach(x => { if (a.has(x)) inter++; });
        return inter / b.size;
      })();
      const repetition = Math.max(0, Math.min(100, Math.round((1 - overlap) * 100)));
      const goalWords = (baseScene.plotGoal || '').split(/[\s，。！？、,.!?]/).filter(w => w.length > 1);
      const hit = goalWords.length ? goalWords.filter(w => msgText.includes(w)).length / goalWords.length : 0.5;
      const goalAlign = Math.max(0, Math.min(100, Math.round(hit * 100)));
      const progression = Math.max(0, Math.min(100, Math.round((msgText.length / 220) * 100)));
      const ooc = /AI|語言模型|無法|我不能/.test(msgText) ? 20 : 95;
      return { repetition, goalAlign, progression, ooc };
    };
    try {
      for (let i = 0; i < rounds; i++) {
        if (autoStopRef.current) break;
        const actor =
          autoMode === 'random'
            ? actors[Math.floor(Math.random() * actors.length)]
            : actors[i % actors.length];
        setGeneratingId(actor.id);
        const text = await generateOne(actor, virtualHistory, baseScene);
        if (!text) break;
        const msg = {
          id: `${Date.now()}_${i}`,
          speakerId: actor.id,
          speakerName: actor.name,
          text,
          isNarrator: false,
        };
        virtualHistory = [...virtualHistory, msg];
        dispatch({ type: 'ADD_MSG', sceneId: currentScene.sceneId, message: msg });
        const m = evalRound(msg.text, virtualHistory);
        setAutoMetrics(prev => [...prev, { round: i + 1, ...m, speaker: actor.name }]);

        // Stop condition: keyword hit in latest generated text
        if (stopKeyword && msg.text.includes(stopKeyword)) {
          dispatch({
            type: 'ADD_MSG',
            sceneId: currentScene.sceneId,
            message: {
              id: `${Date.now()}_stop_${i}`,
              speakerId: 'narrator',
              speakerName: '旁白 / 事件',
              text: `── 命中停止條件「${stopKeyword}」，AutoRun 已停止 ──`,
              isNarrator: true,
            },
          });
          break;
        }

        // Every N rounds inject narrator event to avoid idle chatting
        if (narratorEvery > 0 && (i + 1) % narratorEvery === 0 && i + 1 < rounds) {
          const narrText = autoNarratorTemplate.trim() || '局勢突然出現新變化，空氣變得更緊繃。';
          const nmsg = {
            id: `${Date.now()}_narr_${i}`,
            speakerId: 'narrator',
            speakerName: '旁白 / 事件',
            text: narrText,
            isNarrator: true,
          };
          virtualHistory = [...virtualHistory, nmsg];
          dispatch({ type: 'ADD_MSG', sceneId: currentScene.sceneId, message: nmsg });
        }

        await new Promise(r => setTimeout(r, 250));
      }
    } finally {
      setGenerating(false);
      setGeneratingId(null);
      setAutoRunning(false);
    }
  };

  const stopAuto = () => {
    autoStopRef.current = true;
  };

  // 為「指定場景」生一句（book-level 編排會跨多個場景，不能只綁 currentScene）
  const genLineForScene = async (char, scene, act, history) => {
    const key = apiKey.trim();
    const relevantLore = await resolveLore({ key, loreMode, lorebook, scene, history });
    const stablePrompt = buildStableSystemPrompt({ char, characters, relationships, lorebook: relevantLore, scene, loreMode, history });
    const volatileCtx = buildVolatileContext({ scene, act });
    const user = buildUserMessage({ char, scene, act, history });
    const text = await callLLMCached(stablePrompt, volatileCtx + '\n\n' + user);
    return (text || '').trim();
  };

  // Book-level 自動編排：從當前場景起，連續推演本幕剩餘場景 →壓縮進度 →帶入下一場
  const runActAuto = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentAct || !currentScene) return;
    const rounds = Math.max(1, Math.min(20, Number(autoRounds) || 1));
    if (!window.confirm(`自動連續推演「${currentAct.title}」從目前場景起的所有場景？\n每場跑 ${rounds} 輪，跑完自動壓縮進度並帶入下一場。可隨時按停止。`)) return;

    autoStopRef.current = false;
    setActRunning(true);
    setAutoRunning(true);
    setGenerating(true);
    try {
      const actId = currentAct.actId;
      const sceneOrder = currentAct.scenes.map(s => s.sceneId);
      const startIdx = Math.max(0, sceneOrder.indexOf(currentScene.sceneId));

      for (let si = startIdx; si < sceneOrder.length; si++) {
        if (autoStopRef.current) break;
        const freshAct = useNovelStore.getState().acts.find(a => a.actId === actId);
        const sc = freshAct?.scenes.find(x => x.sceneId === sceneOrder[si]);
        if (!sc || sc.canonLocked) continue;
        const actors = characters.filter(c => (sc.presentCharacterIds ?? []).includes(c.id));
        if (!actors.length) continue;

        dispatch({ type: 'SELECT_SCENE', actId, sceneId: sc.sceneId });

        let virtualHistory = [...(sc.history ?? [])];
        for (let i = 0; i < rounds; i++) {
          if (autoStopRef.current) break;
          const actor = autoMode === 'random'
            ? actors[Math.floor(Math.random() * actors.length)]
            : actors[i % actors.length];
          setGeneratingId(actor.id);
          let text;
          try { text = await genLineForScene(actor, sc, freshAct, virtualHistory); }
          catch (e) { toast.error('生成失敗：' + e.message); autoStopRef.current = true; break; }
          if (!text) break;
          const msg = { id: `${Date.now()}_${si}_${i}`, speakerId: actor.id, speakerName: actor.name, text, isNarrator: false };
          virtualHistory = [...virtualHistory, msg];
          dispatch({ type: 'ADD_MSG', sceneId: sc.sceneId, message: msg });
          await new Promise(r => setTimeout(r, 200));
        }

        if (autoStopRef.current) break;
        // 壓縮本場進度並橋接到下一場
        try {
          const { system, user } = buildHandoffPrompts({ ...sc, history: virtualHistory }, freshAct);
          const summary = await callLLM(system, user);
          if (summary?.trim()) {
            useNovelStore.getState().setSceneHandoff(sc.sceneId, summary.trim(), virtualHistory.length);
            const nextId = sceneOrder[si + 1];
            if (nextId) useNovelStore.getState().setSceneIncoming(nextId, summary.trim());
          }
        } catch (e) { console.warn('act-auto handoff failed', e); }
      }
      toast.success('本幕自動編排結束。');
    } finally {
      setGenerating(false);
      setGeneratingId(null);
      setAutoRunning(false);
      setActRunning(false);
    }
  };

  // 手動把上一場的進度帶進本場「前情提要」（換場不失憶）
  const bridgeFromPrev = () => {
    if (!currentScene) return;
    const allScenes = acts.flatMap(a => a.scenes);
    const idx = allScenes.findIndex(s => s.sceneId === currentScene.sceneId);
    const prev = idx > 0 ? allScenes[idx - 1] : null;
    if (!prev) { toast.info('這是第一場，沒有上一場可帶入。'); return; }
    let ctx = (prev.handoffSummary || '').trim();
    if (!ctx) {
      ctx = (prev.history ?? []).slice(-8)
        .map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`)).join('\n');
    }
    if (!ctx) { toast.info('上一場沒有可帶入的內容（可先在上一場壓縮進度）。'); return; }
    useNovelStore.getState().setSceneIncoming(currentScene.sceneId, ctx);
    toast.success(`已把「${prev.title}」的進度帶入本場前情提要。`);
  };

  // 輕量一致性檢查：檢查最新一句角色發言是否矛盾/穿幫，命中就標紅（不自動改）
  const consistencyCheckLast = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    const hist = currentScene?.history ?? [];
    const last = [...hist].reverse().find(m => !m.isNarrator);
    if (!last) { toast.info('沒有可檢查的角色發言。'); return; }
    const char = characters.find(c => c.id === last.speakerId);
    if (!char) { toast.info('找不到這句的角色設定。'); return; }
    setCheckingConsistency(true);
    try {
      const { system, user } = buildConsistencyCheckPrompts(char, last.text, currentScene);
      const raw = await callLLM(system, user);
      const data = parseJSONSafe(raw);
      if (data && data.ok === false && Array.isArray(data.issues) && data.issues.length) {
        setFlaggedMsgs(prev => ({ ...prev, [last.id]: data.issues }));
        toast.warn(`可能有連續性問題：${data.issues[0]}`);
      } else {
        setFlaggedMsgs(prev => { const n = { ...prev }; delete n[last.id]; return n; });
        toast.success('最新一句沒有明顯矛盾或穿幫。');
      }
    } catch (e) {
      toast.error('一致性檢查失敗：' + e.message);
    } finally {
      setCheckingConsistency(false);
    }
  };

  const ensureSceneWritable = () => {
    if (!currentScene?.canonLocked) return true;
    toast.warn('此場景已啟用「正式稿鎖定」，請先解除鎖定或從版本開分支。');
    return false;
  };

  const saveSceneVersion = () => {
    if (!currentScene) return;
    const verNo = (currentScene.versions?.length ?? 0) + 1;
    const name = window.prompt('版本名稱（可留空自動命名）', `${currentScene.title} V${verNo}`) ?? '';
    const note = window.prompt('版本備註（可選）', '') ?? '';
    dispatch({ type: 'SAVE_SCENE_VERSION', sceneId: currentScene.sceneId, name: name.trim(), note: note.trim() });
  };

  const getVersion = (id) => (currentScene?.versions ?? []).find(v => v.id === id) ?? null;

  const buildHistoryLines = (history = []) =>
    history.map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`));

  const computeDiffSummary = () => {
    const a = getVersion(diffA);
    const b = getVersion(diffB);
    if (!a || !b) return null;

    const ah = a.snapshot.history ?? [];
    const bh = b.snapshot.history ?? [];
    const aLines = buildHistoryLines(ah);
    const bLines = buildHistoryLines(bh);
    const max = Math.max(aLines.length, bLines.length);
    let changed = 0;
    for (let i = 0; i < max; i++) {
      if ((aLines[i] ?? '') !== (bLines[i] ?? '')) changed++;
    }

    const aSet = new Set(aLines);
    const bSet = new Set(bLines);
    const added = bLines.filter(line => !aSet.has(line)).slice(0, 20);
    const removed = aLines.filter(line => !bSet.has(line)).slice(0, 20);

    const countBySpeaker = (history) => {
      const m = {};
      history.filter(x => !x.isNarrator).forEach(x => {
        m[x.speakerName] = (m[x.speakerName] || 0) + 1;
      });
      return m;
    };
    const ratioA = countBySpeaker(ah);
    const ratioB = countBySpeaker(bh);
    const speakers = [...new Set([...Object.keys(ratioA), ...Object.keys(ratioB)])];
    const ratioDiff = speakers.map(name => ({
      name,
      a: ratioA[name] || 0,
      b: ratioB[name] || 0,
      delta: (ratioB[name] || 0) - (ratioA[name] || 0),
    }));

    return {
      a,
      b,
      settingChanged: (a.snapshot.setting ?? '') !== (b.snapshot.setting ?? ''),
      goalChanged: (a.snapshot.plotGoal ?? '') !== (b.snapshot.plotGoal ?? ''),
      castChanged:
        JSON.stringify(a.snapshot.presentCharacterIds ?? []) !== JSON.stringify(b.snapshot.presentCharacterIds ?? []),
      aCount: ah.length,
      bCount: bh.length,
      changedLines: changed,
      aLast: aLines[aLines.length - 1] ?? '（無）',
      bLast: bLines[bLines.length - 1] ?? '（無）',
      added,
      removed,
      ratioDiff,
    };
  };

  const setCanonFromDiff = () => {
    const d = computeDiffSummary();
    if (!d) return;
    dispatch({ type: 'SET_SCENE_CANON_VERSION', sceneId: currentScene.sceneId, versionId: d.b.id });
    toast.success(`已將「${d.b.name}」設為此場景正式稿主線版本。`);
  };

  const loadSceneVersion = () => {
    if (!currentScene || !selectedVersionId) return;
    if (currentScene.canonLocked) {
      toast.warn('此場景已啟用正式稿鎖定，請先解除鎖定後再載入版本。');
      return;
    }
    if (!window.confirm('載入版本會覆蓋目前場景內容，確定要繼續嗎？')) return;
    dispatch({ type: 'LOAD_SCENE_VERSION', sceneId: currentScene.sceneId, versionId: selectedVersionId });
  };

  const forkFromVersion = () => {
    if (!currentScene || !selectedVersionId) return;
    const ver = (currentScene.versions ?? []).find(v => v.id === selectedVersionId);
    if (!ver) return;
    dispatch({
      type: 'FORK_SCENE_FROM_VERSION',
      sceneId: currentScene.sceneId,
      versionId: selectedVersionId,
      title: `${currentScene.title}（${ver.name} 分支）`,
    });
  };

  const returnToCanon = () => {
    if (!currentScene?.canonVersionId) return;
    if (currentScene.canonLocked) {
      toast.warn('此場景已啟用正式稿鎖定，請先解除鎖定後再回到正式稿。');
      return;
    }
    if (!window.confirm('要回到正式稿主線版本嗎？目前未保存內容將被覆蓋。')) return;
    dispatch({
      type: 'LOAD_SCENE_VERSION',
      sceneId: currentScene.sceneId,
      versionId: currentScene.canonVersionId,
    });
  };

  const enableWorkingDraft = () => {
    if (!rawCurrentScene) return;
    dispatch({ type: 'ENABLE_WORKING_DRAFT', sceneId: rawCurrentScene.sceneId });
  };
  const disableWorkingDraft = () => {
    if (!rawCurrentScene) return;
    dispatch({ type: 'DISABLE_WORKING_DRAFT', sceneId: rawCurrentScene.sceneId });
  };
  const promoteWorkingToCanon = () => {
    if (!rawCurrentScene?.workingDraft?.enabled) return;
    if (!window.confirm('將草稿提升為正式稿主線？')) return;
    dispatch({ type: 'PROMOTE_WORKING_TO_CANON', sceneId: rawCurrentScene.sceneId });
  };
  const resetWorkingFromCanon = () => {
    if (!rawCurrentScene?.workingDraft?.enabled) return;
    if (!window.confirm('重置草稿為正式稿版本內容？')) return;
    dispatch({ type: 'RESET_WORKING_FROM_CANON', sceneId: rawCurrentScene.sceneId });
  };

  const forkFromCanon = () => {
    if (!currentScene?.canonVersionId) {
      toast.warn('此場景尚未設定 Canon 版本。');
      return;
    }
    const canonVer = getVersion(currentScene.canonVersionId);
    if (!canonVer) {
      toast.error('找不到 Canon 版本資料。');
      return;
    }
    const branchTitle = window.prompt(
      '分支場景名稱',
      `${currentScene.title}（${canonVer.name} 工作分支）`,
    ) ?? '';
    dispatch({
      type: 'FORK_SCENE_FROM_VERSION',
      sceneId: currentScene.sceneId,
      versionId: currentScene.canonVersionId,
      title: (branchTitle || `${currentScene.title}（${canonVer.name} 工作分支）`).trim(),
    });
  };

  // ── Add narrator event ──────────────────────────────────────────
  const addNarrator = e => {
    e.preventDefault();
    if (!ensureSceneWritable()) return;
    if (!narratorInput.trim() || !currentScene) return;
    dispatch({
      type: 'ADD_MSG',
      sceneId: currentScene.sceneId,
      message: {
        id: Date.now().toString(),
        speakerId: 'narrator',
        speakerName: '旁白 / 事件',
        text: narratorInput.trim(),
        isNarrator: true,
        ...(audienceIds.length ? { audience: [...audienceIds] } : {}),
      },
    });
    setNarratorInput('');
  };

  // ── AI 角色反思 V2：更新狀態 + 追加遭遇事件 + 記性格漂移（單一視角，不覆蓋核心）──
  const reflectState = async (char) => {
    if (!isClaudeReady() || !currentScene?.history.length) return;
    setReflecting(char.id);
    try {
      const visible = visibleHistory(currentScene.history, char.id);
      const { system, user } = buildReflectionV2Prompts(char, currentScene, currentAct, visible);
      const raw = await callLLM(system, user);
      const data = parseJSONSafe(raw);
      const now = new Date().toISOString();
      const store = useNovelStore.getState();
      if (data && (data.state || data.event)) {
        if (data.state?.trim()) dispatch({ type: 'UPDATE_CHAR', id: char.id, changes: { currentState: data.state.trim() } });
        if (data.event?.trim()) store.appendCharEvent(char.id, { ts: now, sceneId: currentScene.sceneId, sceneTitle: currentScene.title, text: data.event.trim() });
        if (data.drift && data.drift.trim()) store.appendCharDrift(char.id, { ts: now, note: data.drift.trim() });
        store.setCharReflectMark(char.id, currentScene.sceneId, visible.length);
        toast.success(`已更新 ${char.name.split(' ')[0]} 的狀態${data.event?.trim() ? '，並記下一筆遭遇事件' : ''}${data.drift?.trim() ? '＋性格漂移' : ''}。`);
      } else if (raw?.trim()) {
        // 後援：AI 沒吐 JSON 就當純狀態文字用
        dispatch({ type: 'UPDATE_CHAR', id: char.id, changes: { currentState: raw.trim() } });
      }
    } catch (e) {
      toast.error('狀態反思失敗：' + e.message);
    } finally {
      setReflecting(null);
    }
  };

  // ── AI memory consolidation (summarise past scene for a character) ──
  const consolidateMemory = async (char) => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }

    // Find all past scenes the character has memories for (not current scene)
    const pastMems = char.personalMemory.filter(
      m => m.sceneId !== currentScene?.sceneId && !m.summary && m.entries.length > 3,
    );
    if (!pastMems.length) {
      toast.info(`${char.name} 沒有可壓縮的過去場景記憶（需要超過 3 條對話且尚未壓縮）`);
      return;
    }

    setReflecting(char.id);
    let count = 0;
    try {
      for (const mem of pastMems) {
        const { system, user } = buildMemorySummaryPrompts(char, mem);
        const summary = await callLLM(system, user);
        if (summary) {
          dispatch({ type: 'UPDATE_MEM_SUMMARY', charId: char.id, sceneId: mem.sceneId, summary });
          count++;
        }
      }
      toast.success(`已完成！為 ${char.name} 壓縮了 ${count} 個場景的記憶摘要，後續生成將更精準且省 token。`);
    } catch (e) {
      toast.error('記憶壓縮失敗：' + e.message);
    } finally {
      setReflecting(null);
    }
  };

  // ── Fork scene from a message index ────────────────────────────
  const fork = (upToIndex) => {
    if (!currentScene) return;
    if (window.confirm('從這裡建立一個分支場景？（原場景不會被修改）')) {
      dispatch({ type: 'FORK_SCENE', sceneId: currentScene.sceneId, upToIndex });
    }
  };

  const parseJSONSafe = (raw) => {
    try {
      const cleaned = raw.replace(/```json\s*/g, '').replace(/```/g, '').trim();
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  };

  // ── 章節進度 handoff：壓縮本章稍早內容，維持長章連續性 ──────────────
  const compressHandoff = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentScene) return;
    if ((currentScene.history ?? []).length < 8) { toast.info('本章對話還短，暫時不需要壓縮進度。'); return; }
    setCompressing(true);
    try {
      const { system, user } = buildHandoffPrompts(currentScene, currentAct);
      const summary = await callLLM(system, user);
      if (summary && summary.trim()) {
        useNovelStore.getState().setSceneHandoff(currentScene.sceneId, summary.trim(), (currentScene.history ?? []).length);
        toast.success('本章進度小抄已更新：之後續寫會記得前面的劇情。');
      } else {
        toast.warn('沒有產生有效的進度摘要。');
      }
    } catch (e) {
      toast.error('壓縮進度失敗：' + e.message);
    } finally {
      setCompressing(false);
    }
  };

  // ── Relationship auto-evolution by current scene ────────────────────
  const evolveRelationships = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentScene?.history?.length) { toast.warn('此場景尚無對話可分析'); return; }
    setEvolvingRel(true);
    try {
      const { system, user } = buildRelationshipEvolutionPrompts(currentScene, characters, relationships);
      const raw = await callLLM(system, user);
      const parsed = parseJSONSafe(raw);
      const updates = Array.isArray(parsed?.updates) ? parsed.updates : [];
      if (!updates.length) {
        toast.info('本場景沒有明顯關係變化，未更新。');
        return;
      }

      let applied = 0;
      updates.forEach((u) => {
        if (!u?.key || typeof u.trustDelta !== 'number') return;
        const curr = relationships[u.key]?.trust ?? 50;
        const next = Math.max(0, Math.min(100, curr + Math.round(u.trustDelta)));
        const oldNotes = relationships[u.key]?.notes ?? '';
        const note = (u.note || '').trim();
        const nextNote = note ? [oldNotes, note].filter(Boolean).join('；') : oldNotes;
        dispatch({ type: 'UPDATE_REL', key: u.key, changes: { trust: next, notes: nextNote } });
        applied++;
      });

      toast.success(`關係矩陣已自動演化：更新 ${applied} 條關係。`);
    } catch (e) {
      toast.error('關係演化失敗：' + e.message);
    } finally {
      setEvolvingRel(false);
    }
  };

  // ── End current act: batch reflect all involved characters ──────────
  const endCurrentAct = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentAct) return;
    if (!window.confirm(`要結束「${currentAct.title}」並批次更新本幕角色狀態嗎？`)) return;

    const actScenes = currentAct.scenes ?? [];
    const charIds = [...new Set(actScenes.flatMap(s => s.presentCharacterIds || []))];
    const involved = characters.filter(c => charIds.includes(c.id));
    if (!involved.length) {
      toast.warn('這一幕沒有可更新的角色。');
      return;
    }

    setEndingAct(true);
    try {
      let count = 0;
      for (const char of involved) {
        const { system, user } = buildActBatchReflectionPrompts(char, currentAct, actScenes);
        const nextState = await callLLM(system, user);
        if (nextState?.trim()) {
          dispatch({ type: 'UPDATE_CHAR', id: char.id, changes: { currentState: nextState.trim() } });
          useNovelStore.getState().appendCharEvent(char.id, {
            ts: new Date().toISOString(), sceneId: null, sceneTitle: currentAct.title,
            text: `「${currentAct.title}」告一段落：${nextState.trim().slice(0, 50)}`,
          });
          count++;
        }
      }

      // Auto-jump to the first scene of the next act
      const actIdx = acts.findIndex(a => a.actId === currentAct.actId);
      const nextAct = actIdx >= 0 ? acts[actIdx + 1] : null;
      if (nextAct?.scenes?.length) {
        const firstScene = nextAct.scenes[0];
        dispatch({ type: 'SELECT_SCENE', actId: nextAct.actId, sceneId: firstScene.sceneId });
        dispatch({
          type: 'ADD_MSG',
          sceneId: firstScene.sceneId,
          message: {
            id: Date.now().toString(),
            speakerId: 'narrator',
            speakerName: '旁白 / 事件',
            text: `── ${nextAct.title} 開始 ──`,
            isNarrator: true,
          },
        });
        toast.success(`本幕批次反思完成：已更新 ${count} 位角色狀態，並切換到「${nextAct.title}」的第一場。`);
      } else if (nextAct && (!nextAct.scenes || nextAct.scenes.length === 0)) {
        dispatch({ type: 'ADD_SCENE', actId: nextAct.actId });
        toast.success(`本幕批次反思完成：已更新 ${count} 位角色狀態。下一幕尚無場景，已自動建立第一場並切換。`);
      } else {
        toast.success(`本幕批次反思完成：已更新 ${count} 位角色狀態。已經是最後一幕，未切換場景。`);
      }
    } catch (e) {
      toast.error('幕結束批次反思失敗：' + e.message);
    } finally {
      setEndingAct(false);
    }
  };

  if (!currentScene) {
    return (
      <div className="flex min-h-[calc(100dvh-3.5rem)] w-full flex-col items-center justify-center gap-4 bg-[var(--surface)] px-6 text-center text-[var(--on-surface-variant)] select-none">
        <BookOpen size={52} className="text-stone-400 dark:text-[color-mix(in_srgb,var(--ds-primary)_55%,transparent)]" />
        <p className="max-w-md text-base leading-relaxed text-stone-600 dark:text-stone-400">
          左側為劇本結構，可用頂欄按鈕收合；下方推演與旁白輸入區預設顯示。請先建立或選擇一場場景。
        </p>
      </div>
    );
  }

  const presentChars = characters.filter(c =>
    (currentScene.presentCharacterIds ?? []).includes(c.id),
  );

  // 私密訊息的聽眾標籤（給對話泡泡顯示「只有 X 聽得到」）
  const audienceLabel = (msg) => {
    if (!msg.audience || !msg.audience.length) return null;
    const names = characters.filter(c => msg.audience.includes(c.id)).map(c => c.name.split(' ')[0]);
    return names.length ? `🔒 只有 ${names.join('、')} 聽得到` : '🔒 私密';
  };

  const toggleAudience = (id) =>
    setAudienceIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  return (
    <div className="relative flex w-full min-w-0 flex-1 flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <div className="flex w-full min-w-0 justify-center px-4 pt-6 pb-[clamp(18rem,40vh,32rem)]">
        <article className="lumina-writer-card writing-canvas-shadow mb-10 min-h-[85vh] min-w-0 w-full max-w-4xl overflow-x-hidden rounded-2xl px-6 py-10 text-[1.3125rem] leading-[1.88] tracking-[0.02em] antialiased sm:px-12 sm:py-16 sm:text-[1.375rem]">

      {/* ── Scene Config Header ─────────────────────────────────────── */}
      <SceneConfig
        variant="lumina"
        scene={currentScene}
        characters={characters}
        dispatch={dispatch}
        open={configOpen}
        onToggle={() => setConfigOpen(v => !v)}
        act={currentAct}
      />

      {/* ── 場景配圖（持久化，代入情境） ─────────────────────────────── */}
      <SceneImagesPanel scene={currentScene} onPreview={(im) => setImgModal({ imageId: im.id, kind: im.kind, promptEn: im.promptEn })} />

      {/* ── Dialogue Canvas ──────────────────────────────────────────── */}
      <div className="min-h-[12rem] space-y-12 px-1 py-6 pb-14 sm:space-y-14 sm:px-4 sm:pb-20">
        {(currentScene.history ?? []).length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-stone-600 gap-3 select-none">
            <BookOpen size={44} className="text-stone-700" />
            <p className="text-center text-base leading-relaxed text-stone-600 dark:text-stone-400">
              在上方設定好場景後，<br />點擊下方按鈕讓角色開始行動
            </p>
          </div>
        ) : (
          (currentScene.history ?? []).map((msg, idx) => {
            if (msg.isNarrator) {
              return (
                <div
                  key={msg.id}
                  className="group my-10 flex w-full min-w-0 items-center gap-2 sm:gap-4 animate-appear"
                  style={{ '--delay': `${Math.min(idx * 0.03, 0.3)}s` }}
                >
                  <div className="relative flex min-w-0 flex-1 justify-center py-1">
                    <div
                      className="pointer-events-none absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-stone-200 dark:bg-stone-600/90"
                      aria-hidden
                    />
                    {editingMsgId === msg.id ? (
                      <div className="relative z-[1] flex w-full max-w-lg flex-col items-stretch gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-[0_4px_18px_rgba(15,23,42,0.08)] dark:border-stone-600 dark:bg-[#1a2332] dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)]">
                        <input
                          className="w-full rounded-xl border border-stone-200 bg-stone-50/80 px-4 py-2 text-center text-sm italic text-stone-700 outline-none focus:border-[#064e3b]/40 dark:border-stone-600 dark:bg-stone-900/40 dark:text-stone-200"
                          value={editDraft}
                          onChange={e => setEditDraft(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              useNovelStore.getState().editMsg(currentScene.sceneId, msg.id, editDraft.trim());
                              setEditingMsgId(null);
                            } else if (e.key === 'Escape') setEditingMsgId(null);
                          }}
                          autoFocus
                        />
                        <div className="flex justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingMsgId(null)}
                            className="text-sm text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p
                        onDoubleClick={() => {
                          setEditingMsgId(msg.id);
                          setEditDraft(msg.text);
                        }}
                        className="relative z-[1] mx-auto max-w-[min(36rem,calc(100%-1rem))] cursor-text rounded-full border border-stone-200/90 bg-white px-6 py-3 text-center text-[1.125rem] italic leading-[1.85] text-stone-600 shadow-[0_4px_16px_rgba(15,23,42,0.07)] transition-colors hover:bg-stone-50/90 sm:text-[1.1875rem] dark:border-stone-600/70 dark:bg-[#1e293b] dark:text-stone-300 dark:shadow-[0_4px_18px_rgba(0,0,0,0.35)] dark:hover:bg-[#243146]"
                        title="點擊兩下編輯"
                      >
                        {msg.text}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end justify-center gap-1 pr-0.5">
                    {audienceLabel(msg) && (
                      <span className="whitespace-nowrap rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600">{audienceLabel(msg)}</span>
                    )}
                    {editingMsgId !== msg.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditDraft(msg.text);
                        }}
                        className="whitespace-nowrap text-[13px] text-stone-400 opacity-80 transition-opacity hover:text-stone-600 group-hover:opacity-100 dark:text-stone-500 dark:hover:text-stone-300"
                      >
                        編輯
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fork(idx)}
                      className="rounded-md p-1 text-stone-400 opacity-80 transition-all hover:bg-stone-100 hover:text-[#064e3b] group-hover:opacity-100 dark:hover:bg-white/5 dark:hover:text-[var(--ds-primary-fg)]"
                      title="從這裡建立分支"
                    >
                      <GitBranch size={14} />
                    </button>
                  </div>
                </div>
              );
            }

            const color = getColor(msg.speakerId, characters);
            return (
              <div key={msg.id} className="group relative w-full min-w-0 max-w-full animate-appear" style={{ '--delay': `${Math.min(idx * 0.03, 0.3)}s` }}>
                <div className="mb-2.5 flex w-full items-start justify-between gap-3">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${color.text}`}>
                      {msg.speakerName}
                    </span>
                    {audienceLabel(msg) && (
                      <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600">{audienceLabel(msg)}</span>
                    )}
                    {flaggedMsgs[msg.id] && (
                      <span className="shrink-0 cursor-help rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] text-red-600" title={flaggedMsgs[msg.id].join('；')}>⚠ 可能矛盾</span>
                    )}
                  </span>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {editingMsgId !== msg.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditDraft(msg.text);
                        }}
                        className="text-[13px] text-stone-400 opacity-0 transition-opacity hover:text-stone-600 group-hover:opacity-100 dark:text-stone-500 dark:hover:text-stone-300"
                      >
                        編輯
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fork(idx)}
                      className="rounded-md p-0.5 text-stone-400 opacity-0 transition-all hover:bg-stone-100 hover:text-[#064e3b] group-hover:opacity-100 dark:hover:bg-white/5 dark:hover:text-[var(--ds-primary-fg)]"
                      title="從這裡建立分支場景"
                    >
                      <GitBranch size={14} />
                    </button>
                  </div>
                </div>
                {editingMsgId === msg.id ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      className="min-h-[10rem] w-full resize-y rounded-2xl border-2 border-stone-200 bg-white px-7 py-6 text-[1.25rem] leading-[1.85] text-stone-800 outline-none transition-colors focus:border-[#064e3b]/45 sm:text-[1.3125rem] dark:border-stone-600 dark:bg-[#1e293b] dark:text-stone-100 dark:focus:border-[var(--ds-primary-fg)]/50"
                      value={editDraft}
                      onChange={e => setEditDraft(e.target.value)}
                      autoFocus
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          useNovelStore.getState().editMsg(currentScene.sceneId, msg.id, editDraft.trim());
                          setEditingMsgId(null);
                        }}
                        className="rounded-xl bg-[#064e3b] px-3 py-1.5 text-sm font-semibold text-white transition-all hover:opacity-90 active:scale-[0.98] dark:bg-[var(--ds-primary-fg)] dark:text-black"
                      >
                        儲存修改
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="rounded-xl px-3 py-1.5 text-sm text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-white/5"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onDoubleClick={() => {
                      setEditingMsgId(msg.id);
                      setEditDraft(msg.text);
                    }}
                    className="w-full min-w-0 cursor-text break-words rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_9%,#ffffff)] px-8 py-7 text-[1.3125rem] leading-[1.88] tracking-[0.02em] text-stone-800 shadow-[0_4px_18px_rgba(6,78,59,0.07)] transition-shadow hover:shadow-[0_6px_22px_rgba(6,78,59,0.1)] sm:text-[1.375rem] dark:border-white/10 dark:bg-[#1e293b] dark:text-stone-200 dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)] dark:hover:shadow-[0_4px_22px_rgba(0,0,0,0.45)]"
                    title="點擊兩下編輯對話"
                  >
                    {renderStoryMessageBody(msg.text)}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Streaming active message indicator */}
        {streamingMessage && (() => {
          const color = getColor(streamingMessage.speakerId, characters);
          return (
            <div className="group relative w-full min-w-0 max-w-full">
              <div className="mb-2.5 flex w-full min-w-0 items-start justify-between gap-3">
                <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${color.text}`}>
                  {characters.find(c => c.id === streamingMessage.speakerId)?.name || ''}
                </span>
              </div>
              <div className="w-full min-w-0 break-words rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_9%,#ffffff)] px-8 py-7 text-[1.3125rem] leading-[1.88] tracking-[0.02em] text-stone-800 shadow-[0_4px_18px_rgba(6,78,59,0.07)] sm:text-[1.375rem] dark:border-white/10 dark:bg-[#1e293b] dark:text-stone-200 dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)]">
                {renderStoryMessageBody(streamingMessage.text)}
                <span className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-px animate-pulse bg-stone-500 align-middle dark:bg-stone-400" />
              </div>
            </div>
          );
        })()}

        {/* Generating skeleton indicator */}
        {generating && !streamingMessage && (
          <div className="relative w-full min-w-0 max-w-full animate-appear">
            {generatingId && (
              <div className="mb-2.5 flex items-center gap-2">
                <div className={`h-7 w-7 rounded-full ${getColor(generatingId, characters).bg} opacity-60 animate-pulse`} />
                <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${getColor(generatingId, characters).text}`}>
                  {characters.find(c => c.id === generatingId)?.name}
                </span>
              </div>
            )}
            <div className="space-y-2.5 rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_5%,#ffffff)] px-6 py-5 shadow-[0_4px_18px_rgba(6,78,59,0.07)] dark:border-white/10 dark:bg-[#1e293b] dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)]">
              <div className="h-3.5 w-4/5 rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" />
              <div className="h-3.5 w-full rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" style={{ animationDelay: '0.15s' }} />
              <div className="h-3.5 w-3/5 rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" style={{ animationDelay: '0.3s' }} />
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* ── Prose output panel ─────────────────────────────────── */}
      {(currentScene?.proseOutput ?? '').trim() && (
        <details className="group mt-8 rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/60 via-white/80 to-stone-50/60 dark:from-amber-950/20 dark:via-stone-900/60 dark:to-stone-950/40 shadow-sm overflow-hidden">
          <summary className="flex cursor-pointer items-center gap-2.5 px-5 py-3.5 text-sm font-semibold text-amber-800 dark:text-amber-400 select-none hover:bg-amber-100/40 dark:hover:bg-amber-900/20 transition-colors list-none [&::-webkit-details-marker]:hidden">
            <Feather size={15} className="shrink-0 text-amber-600 dark:text-amber-500" />
            <span>散文稿</span>
            <span className="ml-1 text-[13px] font-normal text-stone-400 dark:text-stone-500">
              （{(currentScene.proseOutput || '').replace(/<[^>]*>/g, '').length} 字）
            </span>
            <ChevronDown size={14} className="ml-auto transition-transform group-open:rotate-180 text-stone-400" />
          </summary>
          <div className="border-t border-amber-200/40 dark:border-amber-800/30 px-6 py-5">
            <div className="prose-panel prose prose-stone dark:prose-invert max-w-none text-base leading-relaxed" dangerouslySetInnerHTML={{ __html: currentScene.proseOutput }} />
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const text = (currentScene.proseOutput || '').replace(/<[^>]*>/g, '');
                  await navigator.clipboard.writeText(text);
                  toast.success('散文已複製到剪貼板');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white/60 dark:bg-stone-800/60 px-3 py-1.5 text-sm text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-100 dark:hover:bg-stone-700"
              >
                <Archive size={13} /> 複製散文
              </button>
              <button
                type="button"
                onClick={onOpenProse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/60 dark:border-amber-700/40 bg-amber-50/60 dark:bg-amber-900/20 px-3 py-1.5 text-sm text-amber-700 dark:text-amber-400 transition-colors hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                <Feather size={13} /> 重新生成
              </button>
            </div>
          </div>
        </details>
      )}

      {/* Scroll to bottom button */}
      {(currentScene?.history?.length ?? 0) > 8 && (
        <button
          type="button"
          onClick={() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
          className="fixed bottom-24 right-6 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-white/80 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 shadow-lg backdrop-blur text-stone-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
          title="捲到底部"
        >
          <ChevronDown size={18} />
        </button>
      )}

        </article>
      </div>

      {presentChars.length > 0 && (
        <div className="pointer-events-none fixed right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-3">
          <div className="glass-panel flex flex-col gap-3 rounded-2xl border border-[var(--outline-variant)] bg-[color-mix(in_srgb,var(--surface-container-lowest)_82%,transparent)] p-2 dark:bg-[color-mix(in_srgb,var(--ds-secondary)_75%,transparent)]">
            {presentChars.map(char => {
              const initials = (char.name || '?').trim().slice(0, 2);
              const color = getColor(char.id, characters);
              return (
                <div key={char.id} className="group relative" title={char.name}>
                  <div
                    className={`relative flex h-10 w-10 cursor-default items-center justify-center overflow-hidden rounded-xl border-2 border-stone-200/80 bg-stone-100 text-[13px] font-semibold text-stone-700 shadow-sm transition-all group-hover:border-[#064e3b]/50 dark:border-[var(--ds-border)] dark:bg-[#1e293b] dark:text-[#f9fafb] dark:group-hover:border-[#064e3b]/60`}
                  >
                    <span className={`absolute left-1 top-1 h-1.5 w-1.5 rounded-full ${color.dot}`} aria-hidden />
                    <span className="relative z-[1]">{initials}</span>
                  </div>
                  <span className="pointer-events-none absolute right-full top-1/2 mr-3 hidden -translate-y-1/2 rounded bg-[var(--ds-secondary)] px-2 py-1 text-sm font-medium uppercase tracking-widest text-[var(--ds-primary-fg)] opacity-0 transition-opacity group-hover:opacity-100 xl:block">
                    {char.name.split(' ')[0]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div 
        className={`pointer-events-none fixed bottom-0 right-0 z-40 flex justify-center px-4 pb-6 pt-1 transition-[left] duration-200 ease-out 
          ${sidebarCollapsed ? 'left-0' : 'left-[min(18rem,85vw)]'}`}
      >
        <div className="pointer-events-auto flex w-full max-w-4xl flex-col gap-2 rounded-t-[2rem] border border-stone-200/50 bg-stone-100/90 shadow-[0_-20px_40px_rgba(0,0,0,0.06)] dark:border-stone-700/30 dark:bg-stone-800/80 dark:shadow-[0_-20px_40px_rgba(0,0,0,0.5)] px-5 pb-5 pt-5 backdrop-blur-3xl transition-all">
        <div className="mx-auto max-h-[min(52vh,26rem)] w-full space-y-3 overflow-y-auto px-0.5 pb-1 pt-1 no-scrollbar">
          {/* Lumina Action Chips Row */}
          <div className="flex items-center justify-between px-2 pb-3 border-b border-stone-200/30 dark:border-stone-700/30">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenCharCoach?.()}
                className="bg-emerald-900/10 dark:bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 rounded-full px-4 py-1.5 flex items-center gap-2 text-[13px] font-label hover:bg-emerald-900/20 dark:hover:bg-emerald-600/20 transition-all"
              >
                <Brain size={12} />
                AI Muse
              </button>
              <button
                type="button"
                onClick={() => onOpenStats?.()}
                className="text-stone-500 dark:text-stone-400 px-4 py-1.5 flex items-center gap-2 text-[13px] font-label hover:text-stone-700 dark:hover:text-stone-200 transition-colors"
              >
                <BarChart3 size={12} />
                場景分析
              </button>
            </div>
          </div>

          {/* 單一視角：誰聽得到（悄悄話 / 內心 OS 用；只影響手動發言與旁白，自動推演維持公開） */}
          {presentChars.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-stone-400 uppercase tracking-wider shrink-0 font-semibold">誰聽得到</span>
              <button
                type="button"
                onClick={() => setAudienceIds([])}
                className={`px-2.5 py-1 rounded-full text-[13px] border transition-colors ${audienceIds.length === 0 ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400' : 'border-stone-200 dark:border-stone-700 text-stone-500 hover:text-stone-700'}`}
              >
                全體
              </button>
              {presentChars.map(c => {
                const on = audienceIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleAudience(c.id)}
                    className={`px-2.5 py-1 rounded-full text-[13px] border transition-colors ${on ? 'border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400' : 'border-stone-200 dark:border-stone-700 text-stone-500 hover:text-stone-700'}`}
                  >
                    {c.name.split(' ')[0]}
                  </button>
                );
              })}
              {audienceIds.length > 0 && (
                <span className="text-[13px] text-amber-600">🔒 只有選中角色（＋發話者）聽得到，其他在場角色不會知道</span>
              )}
            </div>
          )}

          {/* Character action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-stone-400 uppercase tracking-wider shrink-0 font-semibold">推演</span>
            {presentChars.map(char => {
              const isThis = generating && generatingId === char.id;
              const color = getColor(char.id, characters);
              return (
                <button
                  key={char.id}
                  onClick={() => generate(char)}
                  disabled={generating || currentScene.canonLocked}
                  title={`當前狀態：${char.currentState || '未設定'}`}
                  className={`
                    flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all
                    ${generating
                      ? 'cursor-not-allowed border border-[var(--outline-variant)] bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] dark:bg-[#1e293b] dark:text-[var(--ds-text-muted)]'
                      : 'btn-primary-editorial border border-[color-mix(in_srgb,var(--primary-to)_40%,transparent)] text-[#f9fafb] active:scale-95 dark:text-[var(--ds-on-primary)]'
                    }
                    ${isThis ? 'ring-2 ring-[#064e3b]/50 ring-offset-2 ring-offset-white dark:ring-[var(--ds-primary-fg)]/40 dark:ring-offset-[var(--ds-bg)]' : ''}
                  `}
                >
                  <div className={`w-1.5 h-1.5 rounded-full ${color.dot}`} />
                  {isThis ? (
                    <Sparkles size={11} className="animate-spin" />
                  ) : (
                    <Play size={11} />
                  )}
                  {char.name.split(' ')[0]}
                </button>
              );
            })}
            {presentChars.length === 0 && (
              <span className="text-[13px] text-stone-600 flex items-center gap-1">
                <Users size={11} /> 請在場景設定中選擇在場角色
              </span>
            )}
          </div>

          {/* Input Area: Compose Styled Narrator */}
          <form onSubmit={addNarrator} className="flex items-center gap-3 px-1 h-12 mt-1">
            <div className="flex-1 bg-stone-200/50 dark:bg-stone-900/50 rounded-xl px-4 py-2.5 flex items-center gap-3">
              <Sparkles size={16} className="text-stone-400 dark:text-stone-500" />
              <input
                value={narratorInput}
                onChange={e => setNarratorInput(e.target.value)}
                placeholder="在此輸入旁白或劇情引導..."
                autoComplete="off"
                className="w-full border-none bg-transparent font-body text-[1.1875rem] leading-[1.75] text-stone-800 outline-none placeholder:text-stone-400 focus:ring-0 sm:text-[1.25rem] dark:text-stone-300 dark:placeholder:text-stone-600"
              />
            </div>
            <button
              type="submit"
              disabled={currentScene.canonLocked || !narratorInput.trim()}
              className="bg-gradient-to-br from-emerald-800 to-emerald-950 dark:from-emerald-700 dark:to-emerald-900 text-white px-6 py-2.5 rounded-xl text-sm font-label uppercase tracking-widest flex items-center gap-2 hover:opacity-90 transition-all shadow-lg active:scale-95 disabled:opacity-40 disabled:scale-100"
            >
              Compose
              <Play size={12} />
            </button>
          </form>

          {/* 一鍵配圖：Gemini 組英文提示 → Imagen（與文字模型同一支 API Key） */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-sm text-stone-400 dark:text-stone-500 uppercase tracking-wider shrink-0 font-semibold inline-flex items-center gap-1">
              <ImageIcon size={12} className="opacity-70" />
              配圖
            </span>
            {(['character', 'scene', 'moment']).map(k => {
              const label = k === 'character' ? '角色' : k === 'scene' ? '場景' : '互動';
              return (
                <button
                  key={k}
                  type="button"
                  disabled={imgLoading || currentScene.canonLocked}
                  onClick={() => runImageGen(k)}
                  className="px-2.5 py-1 rounded-lg text-[13px] font-medium border border-stone-200 dark:border-[var(--ds-border)] bg-stone-50 dark:bg-[var(--ds-surface)] text-stone-700 dark:text-[var(--ds-text)] hover:bg-stone-100 dark:hover:bg-[var(--ds-surface-elevated)] disabled:opacity-40 transition-colors"
                  title="先由 Gemini 將劇情轉成英文生圖提示，再呼叫 Imagen"
                >
                  {imgLoading ? <Sparkles size={11} className="inline animate-spin mr-1 opacity-70" /> : null}
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDockExpanded(v => !v)}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--outline-variant)] py-2 text-sm uppercase font-bold tracking-widest text-stone-500 transition-all hover:border-emerald-500/50 hover:bg-emerald-500/5 hover:text-emerald-600 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-400"
            >
              <SlidersHorizontal size={14} className="opacity-70" />
              {dockExpanded ? '收合進階排版工具' : '展開進階推演與版本工具'}
              {dockExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            <button
              onClick={() => setIsExpertMode(v => !v)}
              className={`text-sm px-2 py-1 rounded-lg font-bold uppercase tracking-wider transition-all border ${isExpertMode ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'border-stone-200 dark:border-stone-700 text-stone-400 hover:text-stone-600 dark:hover:text-stone-300'}`}
            >
              {isExpertMode ? '簡潔模式' : '進階模式'}
            </button>
          </div>

          {dockExpanded && (
          <div className="space-y-6 rounded-2xl border border-stone-200/60 bg-stone-50/30 p-5 dark:border-stone-800/60 dark:bg-stone-900/20">

          {/* Auto Run controls */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-widest text-stone-400">
                  <Zap size={12} className="text-emerald-500" />
                  自動推演
                </span>
                
                <div className="flex items-center gap-2 bg-white/50 dark:bg-stone-800/50 rounded-lg px-2 py-1 border border-stone-200 dark:border-stone-700">
                  <label className="text-sm font-bold text-stone-500 uppercase">輪數</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={autoRounds}
                    onChange={e => setAutoRounds(e.target.value)}
                    className="w-10 bg-transparent border-none text-sm font-bold text-emerald-600 focus:ring-0 p-0 text-center"
                  />
                </div>

                {!autoRunning ? (
                  <button
                    onClick={runAuto}
                    disabled={generating || endingAct || evolvingRel || currentScene.canonLocked}
                    className="btn-primary-editorial rounded-lg px-4 py-1.5 text-[13px] font-bold uppercase tracking-wider transition-all hover:scale-105 active:scale-95 disabled:opacity-40"
                  >
                    自動開始推演
                  </button>
                ) : (
                  <button
                    onClick={stopAuto}
                    className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-1.5 text-[13px] font-bold uppercase tracking-wider text-red-600 transition-all hover:bg-red-500/20"
                  >
                    停止推演
                  </button>
                )}
                {!autoRunning && (
                  <button
                    onClick={runActAuto}
                    disabled={generating || endingAct || evolvingRel || currentScene.canonLocked}
                    title="從目前場景起，連續推演本幕剩餘場景；每場跑完自動壓縮進度並帶入下一場（往「寫完一整幕」邁進）"
                    className="rounded-lg border border-emerald-500/30 bg-emerald-50 px-4 py-1.5 text-[13px] font-bold uppercase tracking-wider text-emerald-700 transition-all hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-400 dark:hover:bg-emerald-900/40"
                  >
                    {actRunning ? '本幕編排中…' : '自動寫本幕'}
                  </button>
                )}
              </div>

              <button 
                onClick={() => setIsExpertMode(!isExpertMode)}
                className={`text-sm font-bold uppercase tracking-widest transition-colors flex items-center gap-1 ${isExpertMode ? 'text-emerald-600' : 'text-stone-400 hover:text-stone-600'}`}
              >
                {isExpertMode ? <Settings size={12} /> : <Settings2 size={12} />}
                {isExpertMode ? '切換為基礎模式' : '開啟進階設定'}
              </button>
            </div>

            {isExpertMode && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-2 duration-300 bg-white/30 dark:bg-stone-800/20 p-4 rounded-xl border border-stone-200/50 dark:border-stone-700/50">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold uppercase text-stone-500">推演模式</label>
                    <select
                      value={autoMode}
                      onChange={e => setAutoMode(e.target.value)}
                      className="bg-transparent border-none text-[13px] text-stone-700 dark:text-stone-300 focus:ring-0 p-0 font-medium"
                    >
                      <option value="round_robin">角色輪流出手</option>
                      <option value="random">隨機挑選出手</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold uppercase text-stone-500">插入旁白頻率</label>
                    <div className="flex items-center gap-2">
                       <input
                        type="number"
                        min={0}
                        max={20}
                        value={autoNarratorEvery}
                        onChange={e => setAutoNarratorEvery(e.target.value)}
                        className="w-10 bg-transparent border-none text-[13px] text-stone-700 dark:text-stone-300 focus:ring-0 p-0 text-right"
                      />
                      <span className="text-sm text-stone-400">輪/次</span>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={autoNarratorTemplate}
                    onChange={e => setAutoNarratorTemplate(e.target.value)}
                    className="w-full bg-stone-100/50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 rounded-lg px-3 py-1.5 text-[13px] text-stone-600 dark:text-stone-400"
                    placeholder="自動旁白指令 (例如：觀察四周)"
                  />
                </div>
                <div className="space-y-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-bold uppercase text-stone-500">停止關鍵字 (由內容觸發)</label>
                    <input
                      type="text"
                      value={autoStopKeyword}
                      onChange={e => setAutoStopKeyword(e.target.value)}
                      className="w-full bg-stone-100/50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 rounded-lg px-3 py-1.5 text-[13px] text-stone-600 dark:text-stone-400"
                      placeholder="例如：[結束] 或 具體台詞"
                    />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer group">
                    <input
                      type="checkbox"
                      checked={autoFromCanon}
                      onChange={e => setAutoFromCanon(e.target.checked)}
                      className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-sm font-bold uppercase text-stone-500 group-hover:text-stone-700 transition-colors">從正式稿起跑 (忽視目前草稿區)</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {isExpertMode && (<>
          <div className="h-px bg-stone-200/50 dark:bg-stone-800/50" />

          {/* Scene version controls */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-widest text-stone-400">
                <Layers size={12} className="text-emerald-500" />
                場景版本管理
              </span>
              <div className="flex items-center gap-2">
                {!rawCurrentScene?.workingDraft?.enabled ? (
                  <button
                    onClick={enableWorkingDraft}
                    className="text-sm font-bold uppercase bg-stone-200/50 hover:bg-stone-200 text-stone-600 px-3 py-1 rounded-full transition-colors"
                  >
                    切換至草稿模式
                  </button>
                ) : (
                  <span className="flex items-center gap-1.5 text-sm font-bold uppercase text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 rounded-full border border-emerald-500/20">
                    <Zap size={10} className="animate-pulse" />
                    草稿編輯中
                  </span>
                )}
              </div>
            </div>

            {rawCurrentScene?.workingDraft?.enabled && (
               <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={promoteWorkingToCanon}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all shadow-lg shadow-emerald-500/10"
                >
                  <Check size={14} /> 套用至正式稿
                </button>
                <button
                  onClick={resetWorkingFromCanon}
                  className="flex items-center gap-1.5 bg-white/50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 hover:bg-white dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all"
                >
                  <RotateCcw size={14} /> 重置為正式版
                </button>
                <button
                  onClick={disableWorkingDraft}
                  className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-500 px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all"
                >
                  <X size={14} /> 停用工作草稿
                </button>
              </div>
            )}
          </div>


          {autoMetrics.length > 0 && (
            <div className="space-y-1 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3 text-[13px] dark:bg-[color-mix(in_srgb,var(--surface-container-high)_70%,transparent)]">
              <div className="text-[var(--on-surface)]">AutoRun 評測儀表板（最近 {autoMetrics.length} 輪）</div>
              <div className="text-[var(--on-surface-variant)]">
                平均：推進 {Math.round(autoMetrics.reduce((a, b) => a + b.progression, 0) / autoMetrics.length)}｜
                對齊 {Math.round(autoMetrics.reduce((a, b) => a + b.goalAlign, 0) / autoMetrics.length)}｜
                去重複 {Math.round(autoMetrics.reduce((a, b) => a + b.repetition, 0) / autoMetrics.length)}｜
                角色一致 {Math.round(autoMetrics.reduce((a, b) => a + b.ooc, 0) / autoMetrics.length)}
              </div>
              <div className="grid grid-cols-2 gap-1 md:grid-cols-4">
                {autoMetrics.slice(-8).map((m, i) => (
                  <div key={i} className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-2 py-1 text-[var(--on-surface-variant)] dark:bg-[var(--surface-container-lowest)]">
                    R{m.round} {m.speaker.split(' ')[0]}｜推進{m.progression} 對齊{m.goalAlign}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scene version controls */}
          <div className="flex flex-wrap items-center gap-2 gap-y-3 text-[13px]">
            <span className="text-[var(--on-surface-variant)] shrink-0 font-medium">場景版本：</span>
            {!rawCurrentScene?.workingDraft?.enabled ? (
              <button
                onClick={enableWorkingDraft}
                className="es-btn-slate"
                title="啟用草稿（編輯先在工作區進行）"
              >
                啟用草稿
              </button>
            ) : (
              <>
                <span className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2 py-1 text-[13px] text-[var(--on-surface-variant)] dark:bg-[var(--surface-container-high)]">草稿啟用中</span>
                <button
                  onClick={promoteWorkingToCanon}
                  className="btn-primary-editorial rounded-md px-2.5 py-1 text-sm"
                  title="把草稿升格為正式稿"
                >
                  {'套用至正式稿'}
                </button>
                <button
                  onClick={resetWorkingFromCanon}
                  className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
                  title="把草稿重置回正式稿"
                >
                  重置草稿
                </button>
                <button
                  onClick={disableWorkingDraft}
                  className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
                  title="停用草稿，回到主場景視圖"
                >
                  停用草稿
                </button>
              </>
            )}
            <label className="text-[var(--on-surface-variant)] inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={!!currentScene.canonLocked}
                onChange={e => dispatch({ type: 'SET_SCENE_CANON_LOCK', sceneId: currentScene.sceneId, locked: e.target.checked })}
              />
              正式稿鎖定
            </label>
            <button
              onClick={saveSceneVersion}
              className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
              title="保存當前場景為新版本"
            >
              <span className="inline-flex items-center gap-1"><Save size={11} /> 保存版本</span>
            </button>
            <select
              value={selectedVersionId}
              onChange={e => setSelectedVersionId(e.target.value)}
              className="es-input-ghost min-w-56"
            >
              <option value="">選擇版本...</option>
              {(currentScene.versions ?? []).map(v => (
                <option key={v.id} value={v.id}>
                  {v.name} {v.note ? `｜${v.note}` : ''}
                </option>
              ))}
            </select>
            <button
              onClick={loadSceneVersion}
              disabled={!selectedVersionId}
              className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)] disabled:opacity-40"
              title="載入選中版本"
            >
              載入版本
            </button>
            <button
              onClick={forkFromVersion}
              disabled={!selectedVersionId}
              className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)] disabled:opacity-40"
              title="從選中版本開新分支場景"
            >
              從版本開分支
            </button>
            <button
              onClick={returnToCanon}
              disabled={!currentScene.canonVersionId}
              className="es-btn-tertiary-soft inline-flex items-center gap-1 disabled:opacity-40"
              title="把當前場景還原到正式稿版本"
            >
              <Crown size={11} />
              回到正式稿
            </button>
            <button
              onClick={forkFromCanon}
              disabled={!currentScene.canonVersionId}
              className="es-btn-slate inline-flex items-center gap-1 disabled:opacity-40"
              title="從正式稿建立工作分支並切換"
            >
              <Workflow size={11} />
              從正式稿開工作分支
            </button>
            <button
              onClick={() => setShowDiff(v => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
              title="比較兩個場景版本差異"
            >
              <Columns3 size={11} />
              版本比較
            </button>
            {currentScene.canonVersionId && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--outline-variant)] bg-[color-mix(in_srgb,var(--primary-to)_10%,var(--surface-container-low))] px-2 py-1 text-[13px] text-[var(--primary-to)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_18%,var(--ds-secondary))] dark:text-[var(--ds-primary-fg)]">
                <Crown size={11} /> 正式稿已設定
              </span>
            )}
          </div>

          {showDiff && (
            <div className="space-y-2 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3 dark:bg-[color-mix(in_srgb,var(--surface-container-high)_75%,transparent)]">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="text-[var(--on-surface-variant)]">比較</span>
                <select
                  value={diffA}
                  onChange={e => setDiffA(e.target.value)}
                  className="es-input-ghost min-w-44"
                >
                  <option value="">版本 A...</option>
                  {(currentScene.versions ?? []).map(v => <option key={`a-${v.id}`} value={v.id}>{v.name}</option>)}
                </select>
                <span className="text-[var(--on-surface-variant)]">vs</span>
                <select
                  value={diffB}
                  onChange={e => setDiffB(e.target.value)}
                  className="es-input-ghost min-w-44"
                >
                  <option value="">版本 B...</option>
                  {(currentScene.versions ?? []).map(v => <option key={`b-${v.id}`} value={v.id}>{v.name}</option>)}
                </select>
              </div>

              {(() => {
                const d = computeDiffSummary();
                if (!d) return <div className="text-[13px] text-[var(--on-surface-variant)]">請先選擇兩個版本。</div>;
                return (
                  <div className="grid grid-cols-1 gap-2 text-[13px] md:grid-cols-2">
                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                      <div className="mb-1 font-medium text-[var(--on-surface)]">{d.a.name}</div>
                      <div className="text-[var(--on-surface-variant)]">對話條數：{d.aCount}</div>
                      <div className="text-[var(--on-surface-variant)]">最後一句：{d.aLast}</div>
                    </div>
                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                      <div className="mb-1 font-medium text-[var(--on-surface)]">{d.b.name}</div>
                      <div className="text-[var(--on-surface-variant)]">對話條數：{d.bCount}</div>
                      <div className="text-[var(--on-surface-variant)]">最後一句：{d.bLast}</div>
                    </div>
                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2 text-[var(--on-surface-variant)] md:col-span-2">
                      <div>設定差異：{d.settingChanged ? '有' : '無'} | 目標差異：{d.goalChanged ? '有' : '無'} | 在場角色差異：{d.castChanged ? '有' : '無'}</div>
                      <div>對話行差異估算：{d.changedLines} 行</div>
                    </div>

                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                      <div className="mb-1 text-[var(--on-surface)]">B 新增行（最多20）</div>
                      <div className="space-y-1 text-[var(--on-surface-variant)]">
                        {d.added.length ? d.added.map((line, i) => (
                          <div key={i} className="truncate">+ {line}</div>
                        )) : <div>（無）</div>}
                      </div>
                    </div>
                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                      <div className="mb-1 text-[var(--on-surface)]">A 被移除行（最多20）</div>
                      <div className="space-y-1 text-[var(--on-surface-variant)]">
                        {d.removed.length ? d.removed.map((line, i) => (
                          <div key={i} className="truncate">- {line}</div>
                        )) : <div>（無）</div>}
                      </div>
                    </div>

                    <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2 md:col-span-2">
                      <div className="mb-1 text-[var(--on-surface)]">角色發言比例差異（B - A）</div>
                      <div className="grid grid-cols-1 gap-1 text-[var(--on-surface-variant)] md:grid-cols-3">
                        {d.ratioDiff.map((r, i) => (
                          <div key={i}>
                            {r.name}：{r.a} → {r.b}（{r.delta >= 0 ? '+' : ''}{r.delta}）
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <button
                        onClick={setCanonFromDiff}
                        className="btn-primary-editorial inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[13px]"
                        title="將版本 B 標記為正式稿主線"
                      >
                        <Crown size={11} /> 將版本 B 設為正式稿主線
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          </>)}

          </div>
          )}

          {/* Secondary actions */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                if (!ensureSceneWritable()) return;
                if (window.confirm('清空此場景的所有推演記錄？')) {
                  dispatch({ type: 'CLEAR_HISTORY', sceneId: currentScene.sceneId });
                }
              }}
              className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-red-500 disabled:opacity-40 dark:hover:text-red-400"
              disabled={currentScene.canonLocked}
            >
              <RefreshCw size={11} /> 清空畫布
            </button>

            <div className="flex flex-wrap items-center gap-3">
              {/* 自動反思開關（預設關；開啟後角色每累積若干句自動反思、追加遭遇事件，較耗訂閱） */}
              <button
                type="button"
                onClick={() => { const v = !autoReflectUI; setAutoReflect(v); setAutoReflectUI(v); }}
                title="開啟後，角色每累積若干句他看得到的對話，就自動更新狀態並追加一筆遭遇事件（較耗 Claude 訂閱）"
                className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] transition-colors ${autoReflectUI ? 'border-sky-500/40 bg-sky-50 text-sky-600 dark:bg-sky-950/30 dark:text-sky-400' : 'border-stone-200 text-stone-400 hover:text-stone-600 dark:border-stone-700'}`}
              >
                <Brain size={11} /> 自動反思：{autoReflectUI ? '開' : '關'}
              </button>

              {/* Reflect state buttons per character */}
              {presentChars.map(char => (
                <button
                  key={char.id}
                  onClick={() => reflectState(char)}
                  disabled={!!reflecting || !(currentScene.history ?? []).length}
                  title={`AI 分析此場景，更新「${char.name}」的當前狀態`}
                  className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary-to)] disabled:opacity-40 dark:hover:text-[var(--ds-primary-fg)]"
                >
                  {reflecting === char.id ? (
                    <Sparkles size={11} className="animate-spin text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]" />
                  ) : (
                    <Brain size={11} />
                  )}
                  更新{char.name.split(' ')[0]}狀態
                </button>
              ))}

              {/* Memory consolidation buttons per character (expert only) */}
              {isExpertMode && presentChars.map(char => {
                const hasUnsummarised = char.personalMemory.some(
                  m => m.sceneId !== currentScene.sceneId && !m.summary && m.entries.length > 3,
                );
                if (!hasUnsummarised) return null;
                return (
                  <button
                    key={`mem-${char.id}`}
                    onClick={() => consolidateMemory(char)}
                    disabled={!!reflecting}
                    title={`AI 壓縮「${char.name}」的過去場景記憶，減少 token 消耗並提升記憶精準度`}
                    className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--secondary)] disabled:opacity-40 dark:hover:text-[#cbd5e1]"
                  >
                    {reflecting === char.id ? (
                      <Sparkles size={11} className="animate-spin text-[var(--secondary)] dark:text-[#cbd5e1]" />
                    ) : (
                      <Archive size={11} />
                    )}
                    壓縮{char.name.split(' ')[0]}記憶
                  </button>
                );
              })}

              {/* Prose conversion */}
              <button
                onClick={onOpenProse}
                disabled={!(currentScene.history ?? []).length}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary-to)] disabled:opacity-40 dark:hover:text-[var(--ds-primary-fg)]"
              >
                <Feather size={11} /> 轉化為散文
              </button>

              {/* 章節進度小抄（長章維持連續性）*/}
              <button
                onClick={compressHandoff}
                disabled={compressing || !(currentScene.history ?? []).length}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary)] disabled:opacity-40"
                title="把本章稍早的劇情壓成進度小抄，續寫時角色不會忘掉前面（適合長章或章節告一段落時）"
              >
                {compressing ? <Sparkles size={11} className="animate-spin text-[var(--primary)]" /> : <Archive size={11} />}
                {currentScene.handoffSummary ? '更新進度小抄' : '壓縮本章進度'}
              </button>

              {/* 跨場景交接：把上一場進度帶進本場前情提要 */}
              <button
                onClick={bridgeFromPrev}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary-to)] dark:hover:text-[var(--ds-primary-fg)]"
                title="把上一場的進度帶進本場「前情提要」，換場不失憶"
              >
                <Link2 size={11} /> 帶入前場進度
              </button>

              {/* 輕量一致性檢查（命中標紅，不自動改）*/}
              <button
                onClick={consistencyCheckLast}
                disabled={checkingConsistency || !(currentScene.history ?? []).length}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-amber-600 disabled:opacity-40"
                title="檢查最新一句是否與人設／已知事實／本章進度矛盾或穿幫（單一視角穿幫）；命中會標紅，不會自動改"
              >
                {checkingConsistency ? <Sparkles size={11} className="animate-spin text-amber-600" /> : <Flag size={11} />}
                一致性檢查
              </button>

              {/* Relationship evolution (expert only) */}
              {isExpertMode && (
              <button
                onClick={evolveRelationships}
                disabled={evolvingRel || endingAct || !(currentScene.history ?? []).length}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--tertiary)] disabled:opacity-40 dark:hover:text-[#c4a59a]"
                title="根據本場景對話，自動更新角色關係矩陣"
              >
                {evolvingRel ? <Sparkles size={11} className="animate-spin text-[var(--tertiary)] dark:text-[#c4a59a]" /> : <Link2 size={11} />}
                關係自動演化
              </button>
              )}

              {/* Act ending / batch reflection (expert only) */}
              {isExpertMode && (
              <button
                onClick={endCurrentAct}
                disabled={endingAct || evolvingRel}
                className="flex items-center gap-1 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[color-mix(in_srgb,#9f1239_88%,var(--on-surface))] disabled:opacity-40 dark:hover:text-[#fb7185]"
                title="結束本幕，批次更新本幕角色狀態"
              >
                {endingAct ? <Sparkles size={11} className="animate-spin text-[color-mix(in_srgb,#9f1239_88%,var(--on-surface))] dark:text-[#fb7185]" /> : <Flag size={11} />}
                結束本幕反思
              </button>
              )}
            </div>
          </div>

        </div>
        </div>
      </div>

      {imgModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="配圖預覽"
          onClick={() => setImgModal(null)}
        >
          <div
            className="hb-card max-w-4xl w-full max-h-[90vh] overflow-auto p-4 relative shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setImgModal(null)}
              className="absolute top-3 right-3 p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
              title="關閉"
            >
              <X size={18} />
            </button>
            <div className="text-sm uppercase tracking-wider text-[#064e3b] dark:text-[var(--ds-primary-fg)] mb-2 pr-10">
              {imgModal.kind === 'character' ? '角色' : imgModal.kind === 'scene' ? '場景' : '互動'} · Imagen
            </div>
            {imgModal.dataUrl
              ? <img src={imgModal.dataUrl} alt="" className="w-full rounded-xl border border-stone-200/80 dark:border-[var(--ds-border)]" />
              : <ImageThumb id={imgModal.imageId} alt="" className="w-full rounded-xl border border-stone-200/80 dark:border-[var(--ds-border)]" />}
            {imgModal.promptEn && (
              <p className="text-[13px] text-stone-500 dark:text-stone-400 mt-3 leading-relaxed font-mono break-words">
                {imgModal.promptEn}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadImage(imgModal)}
                className="btn-primary-editorial inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
              >
                <Download size={14} />
                下載 PNG
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(imgModal.promptEn).then(
                    () => toast.success('已複製英文提示到剪貼簿'),
                    () => toast.error('無法複製，請手動選取下方文字'),
                  );
                }}
                className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-[var(--ds-border)] text-sm text-stone-700 dark:text-[var(--ds-text)] hover:bg-stone-50 dark:hover:bg-[var(--ds-surface-elevated)]"
              >
                複製英文提示
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default SceneView;

// ── Scene Config Panel ────────────────────────────────────────────────
function SceneConfig({ scene, characters, dispatch, open, onToggle, act, variant = 'default' }) {
  const toggleChar = charId => {
    const curr = scene.presentCharacterIds ?? [];
    const next = curr.includes(charId)
      ? curr.filter(id => id !== charId)
      : [...curr, charId];
    dispatch({ type: 'UPDATE_SCENE', sceneId: scene.sceneId, changes: { presentCharacterIds: next } });
  };

  const upd = (field, value) =>
    dispatch({ type: 'UPDATE_SCENE', sceneId: scene.sceneId, changes: { [field]: value } });

  const presentDots = (
    <div className="ml-1 flex gap-1">
      {characters
        .filter(c => (scene.presentCharacterIds ?? []).includes(c.id))
        .map(c => (
          <div
            key={c.id}
            title={c.name}
            className={`h-2 w-2 rounded-full ${PALETTE[characters.findIndex(x => x.id === c.id) % PALETTE.length].dot}`}
          />
        ))}
    </div>
  );

  return (
    <div
      className={
        variant === 'lumina'
          ? 'mb-8 border-b border-[var(--outline-variant)] pb-8'
          : 'scene-config-bar'
      }
    >
      {variant === 'lumina' ? (
        <header className="px-0">
          <div className="font-label text-sm uppercase tracking-[0.3em] text-emerald-600 dark:text-emerald-500 mb-4">
            {act?.title || 'Chapter'}
          </div>
          <h2 className="font-headline mt-2 text-4xl sm:text-5xl font-light leading-tight tracking-tight text-stone-900 dark:text-stone-100">
            {scene.title}
          </h2>
          <div className="mt-6 flex flex-wrap gap-3">
            {scene.plotGoal ? (
              <span className="rounded-full border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-3 py-1.5 text-sm font-medium normal-case leading-snug tracking-normal text-[var(--on-surface)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_14%,var(--ds-secondary))] dark:text-[var(--ds-text)]">
                {(() => { const t = stripHtml(scene.plotGoal); return t.length > 48 ? `${t.slice(0, 48)}…` : t; })()}
              </span>
            ) : null}
            <span className="rounded-full border border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-3 py-1.5 text-sm font-medium uppercase tracking-wider text-[var(--on-surface-variant)] dark:bg-[color-mix(in_srgb,var(--tertiary)_22%,var(--ds-secondary))] dark:text-[#f9fafb]/90">
              場景
            </span>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {presentDots}
              {!open && (scene.presentCharacterIds ?? []).length > 0 && (
                <span className="text-sm text-stone-400 dark:text-stone-500">
                  {(scene.presentCharacterIds ?? []).length} 位角色
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onToggle}
              className="flex shrink-0 items-center gap-0.5 text-[13px] text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary-to)] dark:hover:text-[var(--ds-primary-fg)]"
            >
              <Settings2 size={13} />
              {open ? '收合設定' : '場景設定'}
              {open ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            </button>
          </div>
        </header>
      ) : (
        <>
          <div className="flex items-center gap-3 px-4 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {act && (
                <span className="hidden shrink-0 text-[13px] text-stone-500 dark:text-stone-400 sm:inline">
                  {act.title} ›
                </span>
              )}
              <span className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{scene.title}</span>
              {scene.plotGoal && (
                <span className="hidden max-w-[40%] items-center gap-1 truncate text-[13px] text-[#064e3b] dark:text-[var(--ds-primary-fg)] lg:flex">
                  <span>🎯</span>
                  <span className="truncate">{stripHtml(scene.plotGoal)}</span>
                </span>
              )}
              {presentDots}
            </div>
            <button
              type="button"
              onClick={onToggle}
              className="flex shrink-0 items-center gap-0.5 text-[13px] text-stone-500 transition-colors hover:text-stone-800 dark:text-[var(--ds-text-muted)] dark:hover:text-[var(--ds-text)]"
            >
              <Settings2 size={13} />
              {open ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            </button>
          </div>
        </>
      )}

      {/* Expanded config */}
      {open && (
        <div className="grid grid-cols-1 gap-6 border-t border-stone-200/60 dark:border-stone-800/60 px-0 pb-6 pt-6 sm:grid-cols-2 animate-in fade-in slide-in-from-top-4 duration-500">
          
          {/* Title column */}
          <div className="flex flex-col min-h-[150px] h-auto group">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="w-1 h-3 bg-stone-300 dark:bg-stone-700 rounded-full transition-colors group-focus-within:bg-emerald-500" />
              <label className="text-sm text-stone-500 font-bold uppercase tracking-widest leading-none">場景標題</label>
            </div>
            <div className="flex-1 bg-white/40 dark:bg-stone-900/40 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500/40 transition-all overflow-hidden flex items-center px-6">
              <input
                value={scene.title}
                onChange={e => upd('title', e.target.value)}
                placeholder="輸入場景標題..."
                className="w-full bg-transparent border-none focus:ring-0 text-3xl font-headline italic text-stone-900 dark:text-stone-100 p-0"
              />
            </div>
          </div>

          {/* Goal column */}
          <div className="flex flex-col min-h-[150px] h-auto group">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="w-1 h-3 bg-emerald-300/50 dark:bg-emerald-700/50 rounded-full transition-colors group-focus-within:bg-emerald-500" />
              <label className="text-sm text-emerald-700 dark:text-emerald-500 font-bold uppercase tracking-widest leading-none">
                🎯 場景目標 (導演系統)
              </label>
            </div>
            <div className="min-h-[12rem] w-full bg-white/40 dark:bg-stone-900/40 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500/40 transition-all p-5">
              <RichTextEditor
                value={scene.plotGoal}
                onChange={v => upd('plotGoal', v)}
                placeholder="AI 會自然引導角色達成此目標..."
                minHeight="140px"
              />
            </div>
          </div>

          <div className="sm:col-span-2 mt-2">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="w-1 h-3 bg-stone-300 dark:bg-stone-700 rounded-full" />
              <label className="text-sm text-stone-500 font-bold uppercase tracking-widest leading-none">場景描述 / 環境背景</label>
            </div>
            <div className="min-h-[12rem] w-full bg-white/40 dark:bg-stone-900/40 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500/40 transition-all p-5">
              <RichTextEditor
                value={scene.setting}
                onChange={v => upd('setting', v)}
                placeholder="時間、地點、氣氛、環境細節…"
                minHeight="160px"
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="w-1 h-3 bg-stone-300 dark:bg-stone-700 rounded-full" />
              <label className="text-sm text-stone-500 font-bold uppercase tracking-widest leading-none">前情提要（換場帶入，會注入角色）</label>
            </div>
            <textarea
              value={scene.incomingContext ?? ''}
              onChange={e => upd('incomingContext', e.target.value)}
              rows={3}
              placeholder="上一場的收尾／角色記得的前情。新場景會自動帶入上一場的進度小抄；也可用下方工具列『帶入前場進度』重新拉取。留空則不注入。"
              className="w-full resize-none rounded-2xl border border-stone-200 bg-white/40 px-4 py-3 text-sm leading-relaxed text-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-stone-800 dark:bg-stone-900/40 dark:text-stone-300"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-2 px-1">
              <label className="text-sm text-stone-500 block uppercase tracking-wider font-bold">
                這場戲的世界觀檢索方式
              </label>
              <div className="flex bg-stone-100 dark:bg-stone-800 rounded-lg p-0.5 border border-stone-200 dark:border-stone-700">
                <button 
                  onClick={() => useNovelStore.getState().setLoreMode('auto')}
                  className={`px-3 py-1 text-sm font-bold rounded-md transition-all ${useNovelStore.getState().loreMode === 'auto' ? 'bg-white dark:bg-stone-700 text-emerald-600 shadow-sm' : 'text-stone-400'}`}
                >
                  自動 (全量載入)
                </button>
                <button 
                  onClick={() => useNovelStore.getState().setLoreMode('rag')}
                  className={`px-3 py-1 text-sm font-bold rounded-md transition-all ${useNovelStore.getState().loreMode === 'rag' ? 'bg-white dark:bg-stone-700 text-emerald-600 shadow-sm' : 'text-stone-400'}`}
                >
                  進階 (RAG 向量)
                </button>
              </div>
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="text-sm text-stone-500 block mb-1.5 uppercase tracking-wider">
              在場角色（擁有局部記憶）
            </label>
            <div className="flex flex-wrap gap-2">
              {characters.map((c, i) => {
                const active = (scene.presentCharacterIds ?? []).includes(c.id);
                const color = PALETTE[i % PALETTE.length];
                return (
                  <button
                    key={c.id}
                    onClick={() => toggleChar(c.id)}
                    title={active ? `移除 ${c.name}` : `加入 ${c.name}`}
                    className={`
                      flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm border transition-all
                      ${active
                        ? `border-[var(--outline-variant)] bg-[color-mix(in_srgb,var(--primary-to)_10%,var(--surface-container-low))] text-[var(--on-surface)] dark:bg-[color-mix(in_srgb,#064e3b_20%,#1e293b)] dark:text-[var(--ds-text)]`
                        : 'border-[var(--outline-variant)] bg-transparent text-[var(--on-surface-variant)] hover:border-[color-mix(in_srgb,var(--primary-to)_28%,transparent)] dark:text-[var(--ds-text-muted)]'}
                    `}
                  >
                    <div className={`w-2 h-2 rounded-full ${active ? color.dot : 'bg-stone-300'}`} />
                    {c.name.split(' ')[0]}
                  </button>
                );
              })}
              {characters.length === 0 && (
                <span className="text-[13px] text-stone-600">（請先新增角色）</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── 場景配圖面板（封面 + 縮圖列，blob 存 imageStore，這裡只吃引用）───────────
const KIND_LABEL = { character: '角色', scene: '場景', moment: '互動' };

function SceneImagesPanel({ scene, onPreview }) {
  const images = scene.images ?? [];
  if (!images.length) return null;
  const coverId = scene.coverImageId || images[0].id;

  const setCover = (id) => useNovelStore.getState().setSceneCover(scene.sceneId, id);
  const removeImage = async (id) => {
    if (!window.confirm('刪除這張配圖？')) return;
    useNovelStore.getState().deleteSceneImage(scene.sceneId, id);
    try { await deleteImage(id); } catch { /* ignore */ }
  };
  const download = async (im) => {
    const url = await getImageURL(im.id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `novel-${im.kind || 'image'}-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="mb-8 border-b border-[var(--outline-variant)] pb-8">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-stone-400">
        <ImageIcon size={13} /> 場景配圖 <span className="text-stone-400/70 normal-case">（{images.length} 張）</span>
      </div>
      {coverId && (
        <button
          type="button"
          onClick={() => onPreview(images.find(i => i.id === coverId) || images[0])}
          className="block w-full"
          title="放大預覽"
        >
          <ImageThumb id={coverId} className="max-h-72 w-full rounded-2xl border border-stone-200 object-cover dark:border-stone-800" />
        </button>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {images.map(im => (
          <div key={im.id} className="group relative">
            <button
              type="button"
              onClick={() => onPreview(im)}
              title="預覽"
              className={`block h-16 w-16 overflow-hidden rounded-lg border-2 ${im.id === coverId ? 'border-emerald-500' : 'border-stone-200 dark:border-stone-700'}`}
            >
              <ImageThumb id={im.id} className="h-full w-full object-cover" />
            </button>
            <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/55 px-1 text-[10px] text-white">
              {KIND_LABEL[im.kind] || '圖'}
            </span>
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 rounded-b-lg bg-black/50 py-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button" onClick={() => setCover(im.id)} title="設為封面" className="text-white/90 hover:text-emerald-300"><Crown size={12} /></button>
              <button type="button" onClick={() => download(im)} title="下載" className="text-white/90 hover:text-sky-300"><Download size={12} /></button>
              <button type="button" onClick={() => removeImage(im.id)} title="刪除" className="text-white/90 hover:text-red-300"><X size={12} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
