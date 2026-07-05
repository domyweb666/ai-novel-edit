import React, { useState } from 'react';
import { useNovel } from './context';
import { callLLMStream, UTILITY_MODEL, isClaudeReady } from './api';
import { X, UserPlus, Play, MessageSquare, Trash2, ShieldAlert } from 'lucide-react';
import { toast } from './Toast';

export function AudienceSimulatorModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { personas, acts, currentSceneId } = state;

  const currentScene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
  const textContent = currentScene?.proseOutput?.trim() || currentScene?.history?.map(h => (h.isNarrator ? h.text : `${h.speakerName}：${h.text}`)).join('\n');

  const [feedbacks, setFeedbacks] = useState({});
  const [loadingIds, setLoadingIds] = useState(new Set());

  const handleSimulate = async (persona) => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!textContent) { toast.warn('當前場景尚未撰寫任何內容，讀者無從評論！'); return; }

    setLoadingIds(prev => new Set([...prev, persona.id]));
    setFeedbacks(prev => ({ ...prev, [persona.id]: '' }));

    const systemPrompt = `你是一個正在追更網路小說的真實人類讀者。
【你的讀者人設】
暱稱：${persona.name}
偏好特徵：${persona.traits}

【任務】
閱讀作者剛寫出的最新小說片段，並按照你的「讀者人設」給出 1~3 句最真實的留言或吐槽。
- 語氣必須絕對像活人網友（可用 PTT、Dcard 或網路流行語口吻）。
- 若劇情漏洞百出就無情批評，若寫得好就激動敲碗。
- 切勿像 AI 客服般禮貌且有條理，請盡展現強烈的個人偏好！`;

    try {
      let fullText = '';
      for await (const chunk of callLLMStream(systemPrompt, `請閱讀以下最新章節片段並給予留言：\n\n${textContent}`, UTILITY_MODEL)) {
        fullText += chunk;
        setFeedbacks(prev => ({ ...prev, [persona.id]: fullText }));
      }
    } catch (err) {
      toast.error(`模擬失敗：${err.message}`);
    } finally {
      setLoadingIds(prev => {
        const next = new Set(prev);
        next.delete(persona.id);
        return next;
      });
    }
  };

  const simulateAll = async () => {
    for (const p of personas || []) {
      handleSimulate(p);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="hb-card w-full max-w-2xl bg-[var(--surface-container-lowest)] dark:bg-[var(--ds-background)] shadow-xl flex flex-col max-h-[85vh]">
        {/* Header: Lumina Scribe Styled */}
        <div className="flex items-center justify-between border-b border-stone-200/30 dark:border-stone-800/50 px-6 py-5 bg-stone-100/50 dark:bg-stone-900/50 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-4">
            <div className="p-2.5 bg-emerald-900/10 dark:bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 rounded-2xl shadow-inner">
              <MessageSquare size={22} />
            </div>
            <div>
              <h2 className="text-xl font-headline italic text-stone-900 dark:text-stone-100">Audience Simulator</h2>
              <p className="text-sm uppercase font-label tracking-widest text-emerald-600 dark:text-emerald-500/80 mt-1 font-bold">The Silent Pulse of your Readers</p>
            </div>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 p-2 rounded-full transition-colors hover:bg-stone-200/50 dark:hover:bg-stone-800/50">
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-stone-50/50 dark:bg-black/10">
          {(!personas || personas.length === 0) && (
            <div className="text-center py-8 text-stone-500 flex flex-col items-center">
              <ShieldAlert size={32} className="mb-3 opacity-30" />
              <p>尚未建立任何目標讀者人設。</p>
            </div>
          )}

          <div className="space-y-4">
            {(personas || []).map((persona) => {
              const isLoading = loadingIds.has(persona.id);
              const feedback = feedbacks[persona.id];
              
              return (
                <div key={persona.id} className="bg-white dark:bg-stone-900 border border-[var(--outline-variant)] dark:border-stone-800 rounded-2xl overflow-hidden shadow-sm transition-all hover:border-[var(--primary)] dark:hover:border-stone-700">
                  <div className="p-4 flex flex-col gap-3">
                    <div className="flex justify-between items-start">
                      <div className="flex-1 mr-4">
                        <input
                          type="text"
                          value={persona.name}
                          onChange={(e) => dispatch({ type: 'UPDATE_PERSONA', id: persona.id, changes: { name: e.target.value } })}
                          className="font-bold text-sm text-[var(--on-surface)] dark:text-[var(--ds-text)] bg-transparent border-none p-0 focus:ring-0 w-full mb-1"
                          placeholder="讀者類型名稱 (如：考據老粉)"
                        />
                        <textarea
                          value={persona.traits}
                          onChange={(e) => dispatch({ type: 'UPDATE_PERSONA', id: persona.id, changes: { traits: e.target.value } })}
                          className="text-sm text-[var(--on-surface-variant)] dark:text-[var(--ds-text-muted)] bg-transparent border border-stone-100 dark:border-stone-800 rounded-lg p-2 focus:border-[var(--primary)] w-full resize-none h-16"
                          placeholder="描述這位讀者的偏好、地雷與留言口吻..."
                        />
                      </div>
                      <div className="flex flex-col gap-2 shrink-0 items-end">
                        <button onClick={() => handleSimulate(persona)} disabled={isLoading} className="bg-emerald-800 dark:bg-emerald-700 text-white py-1.5 px-4 text-sm font-label uppercase tracking-widest flex items-center gap-2 rounded-xl shadow-lg hover:opacity-90 active:scale-95 transition-all">
                          {isLoading ? <span className="animate-spin text-sm">🌀</span> : <Play size={10} fill="currentColor" />}
                          Simulate
                        </button>
                        <button onClick={() => dispatch({ type: 'DELETE_PERSONA', id: persona.id })} className="text-sm uppercase font-label font-bold text-red-500/70 hover:text-red-600 dark:text-red-400/70 p-1.5 transition-colors">
                          Remove
                        </button>
                      </div>
                    </div>
                    
                    {/* Feedback Area */}
                    {(feedback || isLoading) && (
                      <div className="mt-2 bg-stone-100 dark:bg-stone-950 px-4 py-3 rounded-xl border-l-4 border-pink-500 dark:border-pink-600">
                        <p className="text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap leading-relaxed">
                          {feedback}
                          {isLoading && <span className="animate-pulse ml-1 opacity-50">▌</span>}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button onClick={() => dispatch({ type: 'ADD_PERSONA' })} className="w-full py-3 flex items-center justify-center gap-2 border-2 border-dashed border-[var(--outline-variant)] dark:border-stone-800 rounded-xl text-stone-500 hover:text-[var(--primary)] hover:border-[var(--primary)] transition-colors text-sm font-medium">
            <UserPlus size={16} /> 新增假想讀者
          </button>
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--outline-variant)] dark:border-stone-800 px-6 py-4 flex justify-between bg-[var(--surface-container-low)] dark:bg-[var(--ds-surface)]">
          <button onClick={simulateAll} disabled={!personas || personas.length === 0} className="px-4 py-2 bg-stone-800 text-white dark:bg-stone-200 dark:text-black rounded-xl text-sm font-medium hover:bg-stone-700 transition-colors flex items-center gap-2">
            <Play size={14} fill="currentColor" /> 全部發送試閱
          </button>
          <button onClick={onClose} className="px-5 py-2 text-sm font-medium text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800 rounded-xl transition-colors">
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
