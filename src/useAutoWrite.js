// ─────────────────────────────────────────────────────────────────────
// useAutoWrite — 自動推演（單場景 AutoRun）與 book-level「自動寫本幕」的
// 全部狀態與流程，從 SceneView 抽出。SceneView 只負責把回傳值接到 UI。
// ─────────────────────────────────────────────────────────────────────
import { useState, useRef, useCallback } from 'react';
import { callLLM, callLLMCached, UTILITY_MODEL, WRITING_MODEL, isClaudeReady } from './api';
import {
  buildStableSystemPrompt, buildVolatileContext, buildUserMessage, buildHandoffPrompts,
} from './prompts';
import { resolveLore } from './resolveLore';
import { useNovelStore } from './store';
import { isAutoReflectOn } from './autoReflectFlag';
import { toast } from './Toast';

export function useAutoWrite({
  currentScene, currentAct, characters, relationships, lorebook, apiKey, loreMode,
  dispatch, ensureSceneWritable, getVersion,
  setGenerating, setGeneratingId,
  onAutoStart = () => {},
}) {
  const [autoRounds, setAutoRounds] = useState(4);
  const [autoMode, setAutoMode] = useState('round_robin'); // round_robin | random
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoNarratorEvery, setAutoNarratorEvery] = useState(0); // 0 = off
  const [autoNarratorTemplate, setAutoNarratorTemplate] = useState('局勢突然出現新變化，空氣變得更緊繃。');
  const [autoStopKeyword, setAutoStopKeyword] = useState('');
  const [autoFromCanon, setAutoFromCanon] = useState(true);
  const [autoMetrics, setAutoMetrics] = useState([]);
  const [actRunning, setActRunning] = useState(false); // book-level 自動編排本幕
  const autoStopRef = useRef(false);

  // ── Generate character response（自動推演用；錯誤吞掉回 null）──────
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
      const text = await callLLMCached(stablePrompt, fullUser, WRITING_MODEL);
      return text || '（角色沉默不語……）';
    } catch (e) {
      toast.error('生成失敗：' + e.message);
      return null;
    }
  }, [apiKey, currentScene, currentAct, characters, relationships, lorebook, loreMode]);

  // roundsOverride：外部（如空畫布「讓故事開始」）可指定輪數，不吃 UI 設定
  const runAuto = async (roundsOverride) => {
    if (!ensureSceneWritable()) return;
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentScene) return;
    const actors = characters.filter(c => (currentScene.presentCharacterIds ?? []).includes(c.id));
    if (!actors.length) { toast.warn('請先設定在場角色'); return; }
    const rounds = Math.max(1, Math.min(20, Number(roundsOverride ?? autoRounds) || 1));

    // 省心模式：自動推演前自動存一份版本快照，跑壞了隨時可還原
    if (isAutoReflectOn() && (currentScene.history ?? []).length > 0) {
      dispatch({ type: 'SAVE_SCENE_VERSION', sceneId: currentScene.sceneId, name: `${currentScene.title}（AutoRun 前快照）`, note: '省心模式自動快照' });
    }
    const narratorEvery = Math.max(0, Math.min(20, Number(autoNarratorEvery) || 0));
    const stopKeyword = autoStopKeyword.trim();

    autoStopRef.current = false;
    setAutoRunning(true);
    onAutoStart();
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
    const text = await callLLMCached(stablePrompt, volatileCtx + '\n\n' + user, WRITING_MODEL);
    return (text || '').trim();
  };

  // Book-level 自動編排：從當前場景起，連續推演本幕剩餘場景 →壓縮進度 →帶入下一場
  const runActAuto = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!currentAct || !currentScene) return;
    const rounds = Math.max(1, Math.min(20, Number(autoRounds) || 1));
    if (!window.confirm(`自動連續推演「${currentAct.title}」從目前場景起的所有場景？\n每場跑 ${rounds} 輪，跑完自動壓縮進度並帶入下一場。可隨時按停止。`)) return;

    // 省心模式：起跑前為當前場景存快照
    if (isAutoReflectOn() && (currentScene.history ?? []).length > 0) {
      dispatch({ type: 'SAVE_SCENE_VERSION', sceneId: currentScene.sceneId, name: `${currentScene.title}（本幕編排前快照）`, note: '省心模式自動快照' });
    }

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
          const summary = await callLLM(system, user, UTILITY_MODEL);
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

  return {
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
  };
}
