import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import {
  Play, RefreshCw, BookOpen, Sparkles, Brain, Feather,
  Settings2, Settings, ChevronDown, ChevronUp, Users, Archive, Link2, Flag, SlidersHorizontal, Zap, Check,
  Image as ImageIcon, X, Download, BarChart3,
} from 'lucide-react';
import { useNovel } from './context';
import { callLLM, callLLMCached, UTILITY_MODEL, WRITING_MODEL, buildEnglishImagePrompt, generateImagenImage, isClaudeReady } from './api';
import { useNovelStore } from './store';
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
import { resolveLore } from './resolveLore';
import { useAutoWrite } from './useAutoWrite';
import { putImage, getImageURL } from './imageStore';
import { isAutoReflectOn, setAutoReflect } from './autoReflectFlag';
import ImageThumb from './ImageThumb';
import MessageList from './MessageList';
import SceneConfig from './SceneConfig';
import SceneImagesPanel from './SceneImagesPanel';
import VersionDock from './VersionDock';
import { getColor } from './colors';
import { toast } from './Toast';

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
  const [finishingScene, setFinishingScene] = useState(false); // 「完成本場」一鍵收尾進行中
  const [maintOpen, setMaintOpen] = useState(false); // 維護工具列（低頻手動操作）收合
  // Auto-collapse config when scene already has setting & characters filled in
  const sceneReady = rawCurrentScene?.setting?.trim() && (rawCurrentScene?.presentCharacterIds ?? []).length > 0;
  const [configOpen, setConfigOpen] = useState(!sceneReady);
  /** 收合自動推演、版本、次要動作，讓主畫面更聚焦（參考簡潔寫作介面） */
  const [dockExpanded, setDockExpanded] = useState(false);
  const [isExpertMode, setIsExpertMode] = useState(false);

  /** Imagen 配圖預覽（Gemini 組英文 prompt → Imagen 出圖） */
  const [imgModal, setImgModal] = useState(null); // { dataUrl, kind, promptEn }
  const [imgLoading, setImgLoading] = useState(false);
  const chatEndRef = useRef(null);

  const ensureSceneWritable = () => {
    if (!currentScene?.canonLocked) return true;
    toast.warn('此場景已啟用「正式稿鎖定」，請先解除鎖定或從版本開分支。');
    return false;
  };

  const getVersion = (id) => (currentScene?.versions ?? []).find(v => v.id === id) ?? null;

  // 自動推演（單場景 AutoRun）＋ book-level「自動寫本幕」：狀態與流程都在 hook 裡
  const {
    autoRounds, setAutoRounds,
    autoMode, setAutoMode,
    autoRunning,
    autoNarratorEvery, setAutoNarratorEvery,
    autoNarratorTemplate, setAutoNarratorTemplate,
    autoStopKeyword, setAutoStopKeyword,
    autoFromCanon, setAutoFromCanon,
    autoMetrics,
    actRunning,
    runAuto, stopAuto, runActAuto,
  } = useAutoWrite({
    currentScene, currentAct, characters, relationships, lorebook, apiKey, loreMode,
    dispatch, ensureSceneWritable, getVersion,
    setGenerating, setGeneratingId,
    onAutoStart: () => setDockExpanded(true),
  });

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

  // ── 手動讓某角色接一句 ─────────────────────────────────────────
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

      const fullText = (await callLLMCached(stablePrompt, fullUser, WRITING_MODEL)).trim();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, currentScene, currentAct, characters, relationships, lorebook, loreMode, dispatch, audienceIds]);

  // ── 一鍵「繼續」：自動挑下一位發言者（接在上一位之後輪流），不用想該誰說話 ──
  const continueNext = () => {
    if (!presentChars.length) { toast.warn('請先在場景設定中選擇在場角色'); return; }
    const hist = currentScene?.history ?? [];
    const lastSpeakerId = [...hist].reverse().find(m => !m.isNarrator)?.speakerId;
    const idx = presentChars.findIndex(c => c.id === lastSpeakerId);
    const next = presentChars[(idx + 1) % presentChars.length]; // 找不到（-1）就從第一位開始
    generate(next);
  };

  // ── 一鍵「完成本場」：壓縮小抄 → 關係演化 → 反思在場角色 → 帶入下一場並跳轉 ──
  const finishScene = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentScene || !currentAct) return;
    const histLen = (currentScene.history ?? []).length;
    if (histLen < 4) { toast.info('本場對話還太短，再推進幾句再收尾吧。'); return; }
    if (!window.confirm(`完成「${currentScene.title}」？\n將自動：壓縮進度小抄 → 更新角色關係與狀態 → 帶入下一場並跳轉。`)) return;
    setFinishingScene(true);
    try {
      toast.info('1/4 壓縮本場進度…');
      const { system, user } = buildHandoffPrompts(currentScene, currentAct);
      const summary = ((await callLLM(system, user, UTILITY_MODEL)) || '').trim();
      if (summary) useNovelStore.getState().setSceneHandoff(currentScene.sceneId, summary, histLen);

      toast.info('2/4 更新角色關係…');
      try { await evolveRelationships(); } catch { /* 關係演化失敗不擋收尾 */ }

      toast.info('3/4 更新角色狀態…');
      for (const char of presentChars) {
        try { await reflectState(char, { silent: true }); } catch { /* 單角失敗不擋收尾 */ }
      }

      toast.info('4/4 準備下一場…');
      const scenesInAct = currentAct.scenes ?? [];
      const idx = scenesInAct.findIndex(s => s.sceneId === currentScene.sceneId);
      const nextScene = idx >= 0 ? scenesInAct[idx + 1] : null;
      if (nextScene) {
        if (summary) useNovelStore.getState().setSceneIncoming(nextScene.sceneId, summary);
        dispatch({ type: 'SELECT_SCENE', actId: currentAct.actId, sceneId: nextScene.sceneId });
        toast.success(`本場完成！已切換到「${nextScene.title}」並帶入前情。`);
      } else {
        // ADD_SCENE 會自動把這場剛壓好的小抄帶進新場景的前情提要
        dispatch({ type: 'ADD_SCENE', actId: currentAct.actId });
        toast.success('本場完成！已建立下一場並帶入前情。');
      }
    } catch (e) {
      toast.error('完成本場失敗：' + e.message);
    } finally {
      setFinishingScene(false);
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
      const raw = await callLLM(system, user, UTILITY_MODEL);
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
  // opts.silent：批次呼叫（完成本場）時不逐角跳成功 toast
  const reflectState = async (char, opts = {}) => {
    if (!isClaudeReady() || !currentScene?.history.length) return;
    setReflecting(char.id);
    try {
      const visible = visibleHistory(currentScene.history, char.id);
      const { system, user } = buildReflectionV2Prompts(char, currentScene, currentAct, visible);
      const raw = await callLLM(system, user, UTILITY_MODEL);
      const data = parseJSONSafe(raw);
      const now = new Date().toISOString();
      const store = useNovelStore.getState();
      if (data && (data.state || data.event)) {
        if (data.state?.trim()) dispatch({ type: 'UPDATE_CHAR', id: char.id, changes: { currentState: data.state.trim() } });
        if (data.event?.trim()) store.appendCharEvent(char.id, { ts: now, sceneId: currentScene.sceneId, sceneTitle: currentScene.title, text: data.event.trim() });
        if (data.drift && data.drift.trim()) store.appendCharDrift(char.id, { ts: now, note: data.drift.trim() });
        store.setCharReflectMark(char.id, currentScene.sceneId, visible.length);
        if (!opts.silent) toast.success(`已更新 ${char.name.split(' ')[0]} 的狀態${data.event?.trim() ? '，並記下一筆遭遇事件' : ''}${data.drift?.trim() ? '＋性格漂移' : ''}。`);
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
        const summary = await callLLM(system, user, UTILITY_MODEL);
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
  const fork = useCallback((upToIndex) => {
    if (!currentSceneId) return;
    if (window.confirm('從這裡建立一個分支場景？（原場景不會被修改）')) {
      dispatch({ type: 'FORK_SCENE', sceneId: currentSceneId, upToIndex });
    }
  }, [currentSceneId, dispatch]);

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
      const summary = await callLLM(system, user, UTILITY_MODEL);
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
      const raw = await callLLM(system, user, UTILITY_MODEL);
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
        const nextState = await callLLM(system, user, UTILITY_MODEL);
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
      <MessageList
        sceneId={currentScene.sceneId}
        history={currentScene.history}
        characters={characters}
        flaggedMsgs={flaggedMsgs}
        onFork={fork}
        generating={generating}
        generatingId={generatingId}
        endRef={chatEndRef}
        onKickstart={presentChars.length > 0 && !currentScene.canonLocked && !generating ? () => runAuto(3) : undefined}
      />

      {/* 對話夠長且還沒轉稿：浮出明顯的轉散文 CTA（最終產出不該藏在小字裡） */}
      {(currentScene.history ?? []).length >= 15 && !(currentScene.proseOutput ?? '').trim() && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={onOpenProse}
            className="inline-flex items-center gap-2 rounded-full border border-amber-300/70 bg-amber-50/80 px-6 py-2.5 text-sm font-semibold text-amber-800 shadow-sm transition-all hover:bg-amber-100 hover:shadow dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-400 dark:hover:bg-amber-900/40"
          >
            <Feather size={15} /> 這場戲差不多了？一鍵轉成散文
          </button>
        </div>
      )}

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
            {/* 一鍵繼續：自動接棒下一位角色，最高頻操作放最前面 */}
            {presentChars.length > 0 && (
              <button
                onClick={continueNext}
                disabled={generating || currentScene.canonLocked}
                title="自動輪到下一位角色接話，不用想該誰說"
                className={`flex items-center gap-1.5 rounded-full px-5 py-1.5 text-sm font-bold tracking-wide transition-all
                  ${generating
                    ? 'cursor-not-allowed border border-[var(--outline-variant)] bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] dark:bg-[#1e293b] dark:text-[var(--ds-text-muted)]'
                    : 'bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-lg shadow-emerald-900/20 hover:opacity-90 active:scale-95 dark:from-emerald-600 dark:to-emerald-800'}`}
              >
                {generating ? <Sparkles size={13} className="animate-spin" /> : <Play size={13} />}
                繼續
              </button>
            )}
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

          {isExpertMode && (
            <VersionDock
              scene={currentScene}
              rawScene={rawCurrentScene}
              dispatch={dispatch}
              autoMetrics={autoMetrics}
            />
          )}

          </div>
          )}

          {/* Secondary actions：日常只留「完成本場」，低頻維護動作收進「維護」下拉 */}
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

            <div className="flex items-center gap-2">
              {/* 一鍵收尾：壓縮小抄→關係→反思→帶入下一場，取代一串手動步驟 */}
              <button
                onClick={finishScene}
                disabled={finishingScene || generating || !(currentScene.history ?? []).length}
                title="自動：壓縮進度小抄 → 更新角色關係與狀態 → 帶入下一場並跳轉"
                className="flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-50 px-4 py-1.5 text-[13px] font-bold text-emerald-700 transition-all hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-400 dark:hover:bg-emerald-900/40"
              >
                {finishingScene ? <Sparkles size={12} className="animate-spin" /> : <Check size={12} />}
                {finishingScene ? '收尾中…' : '完成本場'}
              </button>
              <button
                onClick={() => setMaintOpen(v => !v)}
                className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition-colors ${maintOpen ? 'border-stone-300 bg-stone-100 text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200' : 'border-stone-200 text-stone-400 hover:text-stone-600 dark:border-stone-700 dark:hover:text-stone-300'}`}
                title="低頻手動操作：狀態反思、記憶壓縮、一致性檢查等"
              >
                維護 {maintOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>
          </div>

          {maintOpen && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200/60 bg-stone-50/40 p-3 dark:border-stone-800/60 dark:bg-stone-900/30">
              {/* 省心模式（預設關）：自動反思 worker ＋ 自動推演前自動存版本快照，較耗訂閱 */}
              <button
                type="button"
                onClick={() => { const v = !autoReflectUI; setAutoReflect(v); setAutoReflectUI(v); }}
                title="開啟後全自動維護連續性：角色每累積若干句對話自動反思更新狀態；自動推演前自動存版本快照，跑壞了隨時可還原（較耗 Claude 訂閱）"
                className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] transition-colors ${autoReflectUI ? 'border-sky-500/40 bg-sky-50 text-sky-600 dark:bg-sky-950/30 dark:text-sky-400' : 'border-stone-200 text-stone-400 hover:text-stone-600 dark:border-stone-700'}`}
              >
                <Brain size={11} /> 省心模式：{autoReflectUI ? '開' : '關'}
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
          )}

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
