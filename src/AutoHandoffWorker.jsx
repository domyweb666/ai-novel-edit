import React, { useEffect, useRef, useState } from 'react';
import { useNovelStore } from './store';
import { callLLM, UTILITY_MODEL, isClaudeReady } from './api';
import { buildIncrementalHandoffPrompts } from './prompts';
import { HANDOFF_MIN_LEN, HANDOFF_STEP } from './constants';

/**
 * 自動章節壓縮：長場景一超過視窗（~20 條）就開始失憶，過去只能靠手動按「壓縮本章進度」。
 * 這個 worker 監看當前場景對話長度，超過門檻且距上次壓縮又累積夠多，就**增量**更新進度小抄
 * （舊小抄 + 新對話 → 合併，不重壓整章，token 恆定）。這是「後面章節崩盤」的主要解法。
 */
export default function AutoHandoffWorker() {
  const [status, setStatus] = useState(null);
  const busy = useRef(false);

  useEffect(() => {
    const unsub = useNovelStore.subscribe((state) => {
      if (busy.current || !isClaudeReady()) return;
      const { acts, currentSceneId } = state;
      const scene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
      if (!scene) return;
      const runtime = scene.workingDraft?.enabled ? scene.workingDraft : scene;
      const history = runtime.history ?? [];
      const covered = scene.handoffCoveredCount ?? 0;
      if (history.length < HANDOFF_MIN_LEN) return;
      if (history.length - covered < HANDOFF_STEP) return;
      const act = acts.find(a => a.actId === scene.actId);
      run(scene, act, history, covered);
    });
    return unsub;
  }, []);

  const run = async (scene, act, history, covered) => {
    busy.current = true;
    setStatus('正在自動更新本章進度小抄…');
    try {
      const prevSummary = scene.handoffSummary || '';
      const newMsgs = history.slice(covered);
      // 給 UI 一點喘息，避免和使用者操作搶
      await new Promise(r => setTimeout(r, 1200));
      const { system, user } = buildIncrementalHandoffPrompts(scene, act, prevSummary, newMsgs);
      const summary = await callLLM(system, user, UTILITY_MODEL);
      if (summary && summary.trim()) {
        useNovelStore.getState().setSceneHandoff(scene.sceneId, summary.trim(), history.length);
      }
    } catch (e) {
      console.warn('AutoHandoffWorker error:', e);
    } finally {
      setStatus(null);
      busy.current = false;
    }
  };

  if (!status) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[9999] bg-stone-900/80 dark:bg-stone-100/90 text-stone-100 dark:text-stone-900 text-[13px] px-3 py-1.5 rounded-full shadow-lg backdrop-blur flex items-center gap-2 pointer-events-none animate-in fade-in slide-in-from-bottom-2">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
      {status}
    </div>
  );
}
