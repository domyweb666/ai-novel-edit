import React, { useEffect, useRef, useState } from 'react';
import { useNovelStore } from './store';
import { callLLM, UTILITY_MODEL, isClaudeReady } from './api';
import { buildReflectionV2Prompts, visibleHistory } from './prompts';
import { REFLECT_STEP } from './constants';
import { parseModelJsonObject } from './jsonExtract';
import { isAutoReflectOn } from './autoReflectFlag';

// 預設「關閉」——自動反思會持續呼叫後端、較燒訂閱，交給使用者在進階區自行開啟。
/**
 * 自動角色反思：角色每累積 REFLECT_STEP 條「他看得到的」新對話，就自動反思一次，
 * 更新 currentState、追加一條遭遇事件、（必要時）記一筆性格漂移。
 * 用「單一視角過濾後」的對話數當觸發依據，符合「角色只知道自己看到的」。
 */
export default function AutoReflectWorker() {
  const [status, setStatus] = useState(null);
  const busy = useRef(false);

  useEffect(() => {
    const unsub = useNovelStore.subscribe((state) => {
      if (busy.current || !isAutoReflectOn() || !isClaudeReady()) return;
      const { acts, currentSceneId, characters } = state;
      const scene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
      if (!scene) return;
      const runtime = scene.workingDraft?.enabled ? scene.workingDraft : scene;
      const history = runtime.history ?? [];
      if (!history.length) return;
      const act = acts.find(a => a.actId === scene.actId);
      for (const c of characters) {
        if (!(scene.presentCharacterIds ?? []).includes(c.id)) continue;
        const visible = visibleHistory(history, c.id);
        const mark = (c.reflectMarks ?? {})[scene.sceneId] ?? 0;
        if (visible.length - mark >= REFLECT_STEP) {
          run(c, scene, act, visible);
          break;
        }
      }
    });
    return unsub;
  }, []);

  const run = async (char, scene, act, visible) => {
    busy.current = true;
    setStatus(`正在自動反思 [${char.name.split(' ')[0]}] 的狀態…`);
    const store = useNovelStore.getState();
    try {
      await new Promise(r => setTimeout(r, 1500));
      const { system, user } = buildReflectionV2Prompts(char, scene, act, visible);
      const raw = await callLLM(system, user, UTILITY_MODEL);
      const data = parseModelJsonObject(raw);
      const now = new Date().toISOString();
      if (data && (data.state || data.event)) {
        if (data.state?.trim()) store.updateChar(char.id, { currentState: data.state.trim() });
        if (data.event?.trim()) store.appendCharEvent(char.id, { ts: now, sceneId: scene.sceneId, sceneTitle: scene.title, text: data.event.trim() });
        if (data.drift && data.drift.trim()) store.appendCharDrift(char.id, { ts: now, note: data.drift.trim() });
      }
    } catch (e) {
      console.warn('AutoReflectWorker error:', e);
    } finally {
      // 無論成敗都推進標記，避免同一批對話反覆觸發、狂打後端
      store.setCharReflectMark(char.id, scene.sceneId, visible.length);
      setStatus(null);
      busy.current = false;
    }
  };

  if (!status) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[9999] bg-stone-900/80 dark:bg-stone-100/90 text-stone-100 dark:text-stone-900 text-[13px] px-3 py-1.5 rounded-full shadow-lg backdrop-blur flex items-center gap-2 pointer-events-none animate-in fade-in slide-in-from-bottom-2">
      <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
      {status}
    </div>
  );
}
