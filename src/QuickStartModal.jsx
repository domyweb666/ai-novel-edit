import React, { useState, useEffect } from 'react';
import { Sparkles, ArrowRight, Loader2, BookOpen, X, CheckCircle2 } from 'lucide-react';
import { useNovelStore } from './store';
import { callLLM, PLANNING_MODEL, isClaudeReady } from './api';
import { parseModelJsonObject } from './jsonExtract';
import { buildBrainstormSystemPrompt, buildBrainstormUserPrompt } from './prompts';
import { toast } from './Toast';

const EXAMPLE_CHIPS = [
  '都市懸疑推理',
  '異世界冒險',
  '校園青春戀愛',
  '末日生存',
];

export default function QuickStartModal({ onClose }) {
  const store = useNovelStore();

  const [step, setStep] = useState(1);
  const [concept, setConcept] = useState('');
  const [loading, setLoading] = useState(false);
  const [parsedData, setParsedData] = useState(null); // { conflict, characters, outline }
  const [rawCharacters, setRawCharacters] = useState('');
  const [rawOutline, setRawOutline] = useState('');

  // Auto-close after step 3
  useEffect(() => {
    if (step === 3) {
      const timer = setTimeout(() => onClose(), 2000);
      return () => clearTimeout(timer);
    }
  }, [step, onClose]);

  const handleGenerate = async () => {
    if (!concept.trim()) return;
    if (!isClaudeReady()) {
      toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入');
      return;
    }
    setLoading(true);
    try {
      const sys = buildBrainstormSystemPrompt();
      const user = buildBrainstormUserPrompt(concept);
      const res = await callLLM(sys, user, PLANNING_MODEL);

      const data = parseModelJsonObject(res);
      if (data && (data.conflict != null || data.characters != null || data.outline != null)) {
        setParsedData(data);
        setRawCharacters(JSON.stringify(data.characters ?? [], null, 2));
        setRawOutline(JSON.stringify(data.outline ?? [], null, 2));
        setStep(2);
      } else {
        toast.error('AI 回傳格式無法解析，請重試或縮短描述');
      }
    } catch (e) {
      toast.error('生成失敗: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleImport = () => {
    try {
      const charData = parsedData.characters || [];
      const actData = parsedData.outline || [];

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
            setting: s.setting,
          });
        });
      });

      toast.success('匯入完成！');
      setStep(3);
    } catch (e) {
      toast.error('匯入出錯: ' + e.message);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="relative bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 w-full max-w-lg mx-4 overflow-hidden">

        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors z-10"
        >
          <X size={16} />
        </button>

        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-2 mb-1">
            <BookOpen size={18} className="text-emerald-600" />
            <h2 className="text-lg font-headline italic text-stone-900 dark:text-stone-100">Quick Start</h2>
          </div>
          <p className="text-sm text-stone-500 dark:text-stone-400">從一個想法開始，快速建立您的小說專案</p>

          {/* Step indicator */}
          <div className="flex items-center gap-2 mt-4">
            {[1, 2, 3].map(n => (
              <div key={n} className="flex items-center gap-2">
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${
                  step >= n
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-200 dark:bg-stone-700 text-stone-400'
                }`}>
                  {step > n ? <CheckCircle2 size={14} /> : n}
                </div>
                {n < 3 && (
                  <div className={`w-8 h-0.5 rounded transition-colors ${
                    step > n ? 'bg-emerald-500' : 'bg-stone-200 dark:bg-stone-700'
                  }`} />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="p-6">

          {/* Step 1: Input Concept */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-300">
              <label className="block text-sm font-bold uppercase tracking-widest text-[#064e3b] dark:text-emerald-500">
                故事概念
              </label>
              <textarea
                value={concept}
                onChange={e => setConcept(e.target.value)}
                placeholder="用 1-3 句話描述您的故事概念..."
                className="w-full h-28 bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-xl px-4 py-3 text-sm text-stone-800 dark:text-stone-200 leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
              />

              {/* Example chips */}
              <div className="space-y-2">
                <span className="text-sm text-stone-400 uppercase tracking-widest">靈感提示</span>
                <div className="flex flex-wrap gap-2">
                  {EXAMPLE_CHIPS.map(chip => (
                    <button
                      key={chip}
                      onClick={() => setConcept(prev => prev ? prev + '，' + chip : chip)}
                      className="px-3 py-1.5 text-sm rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Generate button */}
              <div className="flex justify-end pt-2">
                <button
                  onClick={handleGenerate}
                  disabled={loading || !concept.trim()}
                  className="btn-primary-editorial px-6 py-2.5 rounded-xl font-bold uppercase text-sm tracking-widest flex items-center gap-2 disabled:opacity-40"
                >
                  {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  生成大綱
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Preview Outline */}
          {step === 2 && parsedData && (
            <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-500">

              {/* Conflict */}
              {parsedData.conflict && (
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold uppercase tracking-widest text-emerald-800 dark:text-emerald-400">核心衝突</h4>
                  <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed italic border-l-2 border-emerald-500 pl-3 bg-emerald-500/5 py-2 rounded-r-lg">
                    {parsedData.conflict}
                  </p>
                </div>
              )}

              {/* Characters */}
              <div className="space-y-1.5">
                <h4 className="text-sm font-bold uppercase tracking-widest text-stone-500">角色</h4>
                <pre className="text-[13px] font-mono p-3 bg-stone-50 dark:bg-stone-900/50 rounded-xl max-h-32 overflow-y-auto border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400 whitespace-pre-wrap">
                  {rawCharacters}
                </pre>
              </div>

              {/* Outline */}
              <div className="space-y-1.5">
                <h4 className="text-sm font-bold uppercase tracking-widest text-stone-500">大綱</h4>
                <pre className="text-[13px] font-mono p-3 bg-stone-50 dark:bg-stone-900/50 rounded-xl max-h-32 overflow-y-auto border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-400 whitespace-pre-wrap">
                  {rawOutline}
                </pre>
              </div>

              {/* Actions */}
              <div className="flex justify-between items-center pt-2">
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
                  <ArrowRight size={14} />
                  匯入專案
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Done */}
          {step === 3 && (
            <div className="flex flex-col items-center justify-center py-8 space-y-4 animate-in fade-in zoom-in-95 duration-500">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center">
                <CheckCircle2 size={32} className="text-emerald-600" />
              </div>
              <h3 className="text-lg font-headline italic text-stone-900 dark:text-stone-100">專案建立完成！</h3>
              <p className="text-sm text-stone-500">即將自動關閉...</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
