import React, { useState } from 'react';
import { Sparkles, Loader2, X, ArrowRight } from 'lucide-react';
import { useNovelStore } from './store';
import { callLLM, PLANNING_MODEL, isClaudeReady } from './api';
import { parseModelJsonObject } from './jsonExtract';
import { buildEnhanceOutlineSystemPrompt, buildEnhanceOutlineUserPrompt } from './prompts';
import { toast } from './Toast';

/**
 * 看板上的「AI 拓展情節」：作者打一句（可以很模糊的）劇情走向，
 * AI 帶著既有故事脈絡把它具體化成場景卡，可選新增一幕或塞進現有某一幕。
 * 重用 Quick Start 的 outline JSON 形狀與匯入流程。
 */
export default function EnhanceOutlineModal({ onClose }) {
  const store = useNovelStore();
  const { acts, characters, novelTitle } = store;

  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState('');
  const [target, setTarget] = useState('new'); // 'new' | actId
  const [loading, setLoading] = useState(false);
  const [outline, setOutline] = useState(null); // [{ actTitle, scenes:[{title,plotGoal,setting}] }]

  const targetActTitle = target === 'new' ? '' : (acts.find(a => a.actId === target)?.title || '');
  const sceneCount = outline ? outline.reduce((n, a) => n + (a.scenes?.length || 0), 0) : 0;

  const handleGenerate = async () => {
    if (!direction.trim()) { toast.warn('請先輸入你想拓展的劇情走向'); return; }
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    setLoading(true);
    try {
      const sys = buildEnhanceOutlineSystemPrompt();
      const user = buildEnhanceOutlineUserPrompt({
        direction: direction.trim(),
        novelTitle,
        acts,
        characters,
        mode: target === 'new' ? 'new' : 'act',
        targetActTitle,
      });
      const res = await callLLM(sys, user, PLANNING_MODEL);
      const data = parseModelJsonObject(res);
      const list = Array.isArray(data?.outline)
        ? data.outline.filter(a => a && Array.isArray(a.scenes) && a.scenes.length)
        : [];
      if (!list.length) { toast.error('AI 回傳格式無法解析，請重試或換個說法'); return; }
      setOutline(list);
      setStep(2);
    } catch (e) {
      toast.error('生成失敗：' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleImport = () => {
    try {
      if (target === 'new') {
        outline.forEach(a => {
          store.addAct();
          const as = useNovelStore.getState().acts;
          const newAct = as[as.length - 1];
          store.updateAct(newAct.actId, { title: a.actTitle || '新幕' });
          (a.scenes || []).forEach(s => {
            store.addScene(newAct.actId);
            const cur = useNovelStore.getState().acts.find(x => x.actId === newAct.actId);
            const newScene = cur.scenes[cur.scenes.length - 1];
            store.updateScene(newScene.sceneId, { title: s.title || '新場景', plotGoal: s.plotGoal || '', setting: s.setting || '' });
          });
        });
      } else {
        const flat = outline.flatMap(a => a.scenes || []);
        flat.forEach(s => {
          store.addScene(target);
          const cur = useNovelStore.getState().acts.find(x => x.actId === target);
          const newScene = cur.scenes[cur.scenes.length - 1];
          store.updateScene(newScene.sceneId, { title: s.title || '新場景', plotGoal: s.plotGoal || '', setting: s.setting || '' });
        });
      }
      toast.success(`已加入 ${sceneCount} 個場景`);
      onClose();
    } catch (e) {
      toast.error('匯入出錯：' + e.message);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-full max-w-lg mx-4 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors z-10"
        >
          <X size={16} />
        </button>

        <div className="px-6 pt-6 pb-4 border-b border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles size={18} className="text-emerald-600" />
            <h2 className="text-lg font-headline italic text-stone-900 dark:text-stone-100">AI 拓展情節</h2>
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">打一句模糊的劇情走向，AI 幫你變成一張張場景卡。</p>
        </div>

        <div className="p-6">
          {step === 1 && (
            <div className="space-y-4">
              <textarea
                value={direction}
                onChange={e => setDirection(e.target.value)}
                placeholder="例如：主角發現委託人其實是幕後黑手，兩人在雨夜天橋上攤牌…"
                className="w-full h-28 bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-800 dark:text-stone-200 leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
              />
              <div className="space-y-1.5">
                <span className="text-sm text-stone-400 uppercase tracking-widest">加到哪裡</span>
                <select
                  value={target}
                  onChange={e => setTarget(e.target.value)}
                  className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl px-3 py-2.5 text-sm text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                >
                  <option value="new">＋ 新增為新的一幕</option>
                  {acts.map(a => (
                    <option key={a.actId} value={a.actId}>加進：{a.title}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  onClick={handleGenerate}
                  disabled={loading || !direction.trim()}
                  className="btn-primary-editorial px-6 py-2.5 rounded-xl font-bold uppercase text-sm tracking-widest flex items-center gap-2 disabled:opacity-40"
                >
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  生成場景
                </button>
              </div>
            </div>
          )}

          {step === 2 && outline && (
            <div className="space-y-4">
              <div className="text-sm text-stone-500">
                共 {sceneCount} 個場景{target === 'new' ? `，${outline.length} 個新幕` : `，加進「${targetActTitle}」`}：
              </div>
              <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                {outline.map((a, ai) => (
                  <div key={ai} className="space-y-1.5">
                    {target === 'new' && (
                      <div className="text-sm font-bold text-emerald-800 dark:text-emerald-400">{a.actTitle}</div>
                    )}
                    {a.scenes.map((s, si) => (
                      <div key={si} className="rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/50 p-3">
                        <div className="text-sm font-semibold text-stone-800 dark:text-stone-200">{s.title}</div>
                        {s.plotGoal && <div className="text-[13px] text-stone-500 mt-0.5">目標：{s.plotGoal}</div>}
                        {s.setting && <div className="text-[13px] text-stone-500 mt-0.5">場景：{s.setting}</div>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div className="flex justify-between items-center pt-1">
                <button
                  onClick={() => setStep(1)}
                  className="text-sm text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition-colors"
                >
                  返回修改
                </button>
                <button
                  onClick={handleImport}
                  className="btn-primary-editorial px-6 py-2.5 rounded-xl font-bold uppercase text-sm tracking-widest flex items-center gap-2"
                >
                  <ArrowRight size={14} /> 加入看板
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
