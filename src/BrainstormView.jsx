import React, { useState } from 'react';
import { Sparkles, Save, Trash2, Layout, Users, Zap, Loader2 } from 'lucide-react';
import { useNovelStore } from './store';
import { callLLM, PLANNING_MODEL, isClaudeReady } from './api';
import { parseModelJsonObject } from './jsonExtract';
import { buildBrainstormSystemPrompt, buildBrainstormUserPrompt } from './prompts';
import { toast } from './Toast';

export default function BrainstormView() {
  const brainstorm = useNovelStore(s => s.brainstorm);
  const updateBrainstorm = useNovelStore(s => s.updateBrainstorm);
  const store = useNovelStore();

  const [loading, setLoading] = useState(false);

  const runBrainstorm = async () => {
    if (!brainstorm.concept.trim()) return;
    if (!isClaudeReady()) {
      toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入');
      return;
    }
    setLoading(true);
    try {
      const sys = buildBrainstormSystemPrompt();
      const user = buildBrainstormUserPrompt(brainstorm.concept);
      const res = await callLLM(sys, user, PLANNING_MODEL);

      const data = parseModelJsonObject(res);
      if (data && (data.conflict != null || data.characters != null || data.outline != null)) {
        updateBrainstorm({
          conflict: typeof data.conflict === 'string' ? data.conflict : data.conflict != null ? String(data.conflict) : '',
          characters: JSON.stringify(data.characters ?? [], null, 2),
          outline: JSON.stringify(data.outline ?? [], null, 2),
        });
      } else {
        updateBrainstorm({
          conflict: res.trim() || '（無法解析為 JSON，請見下方原文手動整理）',
          characters: '',
          outline: '',
        });
        toast.warn('AI 回傳格式無法自動解析，已將全文放在「核心衝突」；可再試一次或縮短概念描述。');
      }
    } catch (e) {
      toast.error('生成失敗: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const importToProject = () => {
    if (!window.confirm('這將會把生成的角色與大綱加入當前專案，是否確定？')) return;
    
    try {
      const charData = JSON.parse(brainstorm.characters || '[]');
      const actData = JSON.parse(brainstorm.outline || '[]');

      // Import Characters
      charData.forEach(c => {
        store.addChar();
        const chars = useNovelStore.getState().characters;
        const newCharId = chars[chars.length - 1].id;
        store.updateChar(newCharId, {
          name: c.name,
          background: c.background,
          corePersonality: c.personality,
          knownFacts: Array.isArray(c.knownFacts) ? c.knownFacts : [],
          secretFacts: Array.isArray(c.secretFacts) ? c.secretFacts : [],
          falseBeliefs: Array.isArray(c.falseBeliefs) ? c.falseBeliefs : [],
        });
      });

      // Import Acts & Scenes
      actData.forEach(a => {
        const actTitle = a.actTitle || '新幕';
        // The store logic is a bit rigid (addAct always appends), so we just use the existing actions
        store.addAct();
        const updatedActs = useNovelStore.getState().acts;
        const newAct = updatedActs[updatedActs.length - 1];
        store.updateAct(newAct.actId, { title: actTitle });

        (a.scenes || []).forEach(s => {
          store.addScene(newAct.actId);
          const afterSceneActs = useNovelStore.getState().acts;
          const targetAct = afterSceneActs.find(x => x.actId === newAct.actId);
          const newScene = targetAct.scenes[targetAct.scenes.length - 1];
          store.updateScene(newScene.sceneId, {
            title: s.title,
            plotGoal: s.plotGoal,
            setting: s.setting
          });
        });
      });

      toast.success('匯入完成！');
    } catch (e) {
      toast.error('匯入出錯，請確認格式是否正確: ' + e.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-stone-100/30 dark:bg-stone-950/20 p-6 sm:p-12">
      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Header */}
        <div className="text-center space-y-2 mb-12">
          <h2 className="text-3xl font-headline italic text-stone-900 dark:text-stone-100">靈感腦暴：粗稿生成器</h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">從一個模糊的想法開始，由 AI 協助構建完整的故事骨架</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          
          {/* Left: Input */}
          <div className="space-y-6">
            <section className="lumina-writer-card p-6 space-y-4">
              <label className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-[#064e3b] dark:text-emerald-500">
                <Zap size={14} />
                原創概念 / 模糊想法
              </label>
              <textarea
                value={brainstorm.concept}
                onChange={e => updateBrainstorm({ concept: e.target.value })}
                placeholder="例如：一個能夠預見死亡的偵探，在調查自己的謀殺案時，愛上了唯一的嫌疑人..."
                className="w-full h-48 bg-transparent border-none focus:ring-0 text-stone-800 dark:text-stone-200 leading-relaxed font-headline italic text-lg resize-none p-0"
              />
              <div className="border-t border-stone-200 dark:border-stone-800 pt-4 flex justify-between items-center">
                <span className="text-sm text-stone-400">由 Gemini Pro 提供專業故事架構支援</span>
                <button
                  onClick={runBrainstorm}
                  disabled={loading || !brainstorm.concept.trim()}
                  className="btn-primary-editorial px-6 py-2.5 rounded-xl font-bold uppercase text-sm tracking-widest flex items-center gap-2 disabled:opacity-40"
                >
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  開始腦暴生成
                </button>
              </div>
            </section>
          </div>

          {/* Right: Results */}
          <div className="space-y-6">
            <section className="lumina-writer-card p-6 min-h-[400px] flex flex-col">
              <div className="flex justify-between items-center mb-6">
                <label className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-stone-500">
                  <Layout size={14} />
                  生成結果預覽
                </label>
                {brainstorm.outline && (
                  <button
                    onClick={importToProject}
                    className="flex items-center gap-1.5 text-emerald-600 hover:text-emerald-700 font-bold uppercase text-sm tracking-widest transition-colors"
                  >
                    <Save size={14} />
                    套用至專案資產
                  </button>
                )}
              </div>

              {!brainstorm.conflict && !loading && (
                <div className="flex-1 flex flex-col items-center justify-center text-stone-400 opacity-50 space-y-4 py-20 border-2 border-dashed border-stone-200 dark:border-stone-800 rounded-2xl">
                   <Sparkles size={32} />
                   <p className="text-sm uppercase tracking-widest">在左側輸入想法後點擊生成</p>
                </div>
              )}

              {loading && (
                <div className="flex-1 flex flex-col items-center justify-center space-y-4 py-20">
                   <Loader2 size={32} className="animate-spin text-emerald-500" />
                   <p className="text-sm text-stone-500 animate-pulse font-label uppercase tracking-widest">AI 正在編織故事經緯...</p>
                </div>
              )}

              {(brainstorm.conflict || brainstorm.characters || brainstorm.outline) && !loading && (
                <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
                  <div className="space-y-2">
                    <h4 className="text-sm font-bold uppercase tracking-widest text-emerald-800 dark:text-emerald-400">核心衝突</h4>
                    <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed italic border-l-2 border-emerald-500 pl-4 bg-emerald-500/5 py-2 rounded-r-lg">
                      {brainstorm.conflict}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h4 className="text-sm font-bold uppercase tracking-widest text-stone-500 flex items-center gap-1.5"><Users size={12}/> 角色</h4>
                      <pre className="text-[13px] font-mono p-3 bg-stone-50 dark:bg-stone-900/50 rounded-xl max-h-48 overflow-y-auto border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400 whitespace-pre-wrap">
                        {brainstorm.characters}
                      </pre>
                    </div>
                    <div className="space-y-3">
                      <h4 className="text-sm font-bold uppercase tracking-widest text-stone-500 flex items-center gap-1.5"><Layout size={12}/> 大綱</h4>
                      <pre className="text-[13px] font-mono p-3 bg-stone-50 dark:bg-stone-900/50 rounded-xl max-h-48 overflow-y-auto border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400 whitespace-pre-wrap">
                        {brainstorm.outline}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

        </div>
      </div>
    </div>
  );
}
