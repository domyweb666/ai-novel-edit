// ─────────────────────────────────────────────────────────────────────
// SceneConfig — 場景設定面板（標題 / 目標 / 環境 / 前情提要 / 在場角色），
// 從 SceneView 抽出。RichTextEditor（tiptap 全家桶）改為動態載入：
// 只有展開設定時才抓編輯器 chunk，主 bundle 不再背著 tiptap。
// ─────────────────────────────────────────────────────────────────────
import React, { lazy, Suspense } from 'react';
import { Settings2, ChevronDown, ChevronUp } from 'lucide-react';
import { useNovelStore } from './store';
import { PALETTE } from './colors';

const RichTextEditor = lazy(() => import('./RichTextEditor'));

// ── Strip HTML tags for plain-text display ──────────────────────────
const stripHtml = (html) => {
  if (!html) return '';
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent || '';
};

const editorFallback = <div className="py-4 text-sm text-stone-400">載入編輯器…</div>;

export default function SceneConfig({ scene, characters, dispatch, open, onToggle, act, variant = 'default' }) {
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
              <Suspense fallback={editorFallback}>
                <RichTextEditor
                  value={scene.plotGoal}
                  onChange={v => upd('plotGoal', v)}
                  placeholder="AI 會自然引導角色達成此目標..."
                  minHeight="140px"
                />
              </Suspense>
            </div>
          </div>

          <div className="sm:col-span-2 mt-2">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="w-1 h-3 bg-stone-300 dark:bg-stone-700 rounded-full" />
              <label className="text-sm text-stone-500 font-bold uppercase tracking-widest leading-none">場景描述 / 環境背景</label>
            </div>
            <div className="min-h-[12rem] w-full bg-white/40 dark:bg-stone-900/40 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500/40 transition-all p-5">
              <Suspense fallback={editorFallback}>
                <RichTextEditor
                  value={scene.setting}
                  onChange={v => upd('setting', v)}
                  placeholder="時間、地點、氣氛、環境細節…"
                  minHeight="160px"
                />
              </Suspense>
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
