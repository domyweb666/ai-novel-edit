import React, { useEffect, useRef, useState } from 'react';
import { useNovelStore } from './store';
import { callGemini, isClaudeReady } from './api';
import { buildMemorySummaryPrompts } from './prompts';

export default function AutoMemoryWorker() {
  const [processingState, setProcessingState] = useState(null);
  const processingRef = useRef(false);

  useEffect(() => {
    // Zustand subscribe allows us to watch for changes without re-rendering the component constantly.
    const unsubscribe = useNovelStore.subscribe((state) => {
      if (processingRef.current) return;
      if (!isClaudeReady()) return;

      const currentSceneId = state.currentSceneId;
      const characters = state.characters;

      let targetChar = null;
      let targetMem = null;

      // Find the first memory entry that needs compression
      for (const char of characters) {
        const mem = char.personalMemory.find(m => 
          m.sceneId !== currentSceneId && 
          (!m.summary || m.summary.trim() === '') && 
          m.entries && m.entries.length >= 4
        );
        if (mem) {
          targetChar = char;
          targetMem = mem;
          break;
        }
      }

      if (targetChar && targetMem) {
        processMemory(targetChar, targetMem, state.apiKey);
      }
    });

    return unsubscribe;
  }, []);

  const processMemory = async (char, mem, apiKey) => {
    processingRef.current = true;
    setProcessingState(`正在自動整理 [${char.name.split(' ')[0]}] 的回憶...`);
    try {
      const { system, user } = buildMemorySummaryPrompts(char, mem);
      // Give UI breathing room
      await new Promise(r => setTimeout(r, 1500));
      const summary = await callGemini(apiKey, system, user, 0.7);
      if (summary) {
        // Update store directly
        useNovelStore.getState().updateMemSummary(char.id, mem.sceneId, summary);
      }
    } catch (e) {
      console.warn('AutoMemoryWorker error:', e);
    } finally {
      setProcessingState(null);
      processingRef.current = false;
      // Because we updated the Zustand store, the subscriber will fire again and pick up the next item if available.
    }
  };

  if (!processingState) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[9999] bg-stone-900/80 dark:bg-stone-100/90 text-stone-100 dark:text-stone-900 text-[13px] px-3 py-1.5 rounded-full shadow-lg backdrop-blur flex items-center gap-2 pointer-events-none animate-in fade-in slide-in-from-bottom-2">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
      {processingState}
    </div>
  );
}
