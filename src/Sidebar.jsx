import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronRight, ChevronDown, Film, BookMarked,
  Plus, Trash2, Edit2, GripVertical, Crown,
} from 'lucide-react';
import { dispatch } from './context';
import { useNovelStore } from './store';

// ── drag-and-drop helpers ─────────────────────────────────────────────
const DND_ACT   = 'dnd/act';
const DND_SCENE = 'dnd/scene';

export default function Sidebar({ embedded = false }) {
  // 只訂閱側欄真正用到的三個切片，串流/打字時不再跟著整包重繪。
  const acts = useNovelStore(s => s.acts);
  const novelTitle = useNovelStore(s => s.novelTitle);
  const currentSceneId = useNovelStore(s => s.currentSceneId);

  const [expanded, setExpanded] = useState(() => {
    const m = {};
    acts.forEach(a => { m[a.actId] = true; });
    return m;
  });

  const [scrollState, setScrollState] = useState({ top: false, bottom: false });
  const scrollRef = useRef(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const check = () => {
      setScrollState({
        top: el.scrollTop > 8,
        bottom: el.scrollHeight - el.scrollTop - el.clientHeight > 8,
      });
    };
    check();
    el.addEventListener('scroll', check);
    return () => el.removeEventListener('scroll', check);
  }, []);

  // Auto-expand newly added acts
  useEffect(() => {
    acts.forEach(a => {
      if (expanded[a.actId] === undefined) {
        setExpanded(prev => ({ ...prev, [a.actId]: true }));
      }
    });
  }, [acts]);

  const toggle = actId => setExpanded(prev => ({ ...prev, [actId]: !prev[actId] }));

  // ── Act drag-and-drop ──────────────────────────────────────────────
  const [dragActIdx, setDragActIdx] = useState(null);
  const [dragOverActIdx, setDragOverActIdx] = useState(null);

  const onActDragStart = (e, idx) => {
    setDragActIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DND_ACT, idx.toString());
  };
  const onActDragOver = (e, idx) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverActIdx(idx);
  };
  const onActDrop = (e, toIdx) => {
    e.preventDefault();
    const fromIdx = parseInt(e.dataTransfer.getData(DND_ACT), 10);
    if (!isNaN(fromIdx) && fromIdx !== toIdx) {
      dispatch({ type: 'REORDER_ACTS', fromIdx, toIdx });
    }
    setDragOverActIdx(null);
    setDragActIdx(null);
  };
  const onActDragEnd = () => {
    setDragOverActIdx(null);
    setDragActIdx(null);
  };

  return (
    <aside
      className={
        embedded
          ? 'flex h-full w-full flex-col overflow-hidden bg-stone-50 dark:bg-stone-900 border-r border-stone-200/50 dark:border-stone-800/50 text-stone-900 dark:text-stone-100'
          : 'hb-sidebar w-64 flex shrink-0 flex-col overflow-hidden border-r border-stone-200/50 dark:border-stone-800/50'
      }
    >
      {/* Novel Title */}
      <div
        className={`px-3 py-3 border-b border-[var(--outline-variant)]`}
      >
        <div className="flex items-center gap-2 mb-1.5">
          <span
            className="text-sm font-label font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-500"
          >
            Manuscript
          </span>
        </div>
        <input
          value={novelTitle}
          onChange={e => dispatch({ type: 'SET_TITLE', v: e.target.value })}
          className="w-full truncate border-b border-transparent bg-transparent text-base font-headline italic text-stone-900 focus:outline-none dark:text-stone-100 focus:border-emerald-500/30 transition-all"
          placeholder="小說標題"
        />
      </div>

      {/* Acts / Scenes Tree */}
      <div className="relative flex-1 min-h-0">
        {scrollState.top && (
          <div className="pointer-events-none absolute left-0 right-0 top-0 h-6 bg-gradient-to-b from-[var(--surface-container-low)] to-transparent z-10" />
        )}
        <div ref={scrollRef} className="h-full overflow-y-auto py-2">
          <div className="flex items-center justify-between px-3 mb-1">
            <span className="text-[12px] font-semibold uppercase tracking-widest text-[var(--on-surface-variant)]">劇本結構</span>
            <button
              onClick={() => dispatch({ type: 'ADD_ACT' })}
              className="text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary-to)] dark:hover:text-[var(--ds-primary-fg)]"
              title="新增幕"
            >
              <Plus size={13} />
            </button>
          </div>

          {acts.length === 0 && (
            <div className="text-center py-8 px-3">
              <p className="text-stone-600 text-sm mb-2">尚無幕別</p>
              <button
                onClick={() => dispatch({ type: 'ADD_ACT' })}
                className="text-[#064e3b] hover:text-[#065f46] text-sm font-medium dark:text-[var(--ds-primary-fg)]"
              >
                + 新增第一幕
              </button>
            </div>
          )}

          {acts.map((act, actIdx) => (
            <div
              key={act.actId}
              draggable
              onDragStart={e => onActDragStart(e, actIdx)}
              onDragOver={e => onActDragOver(e, actIdx)}
              onDrop={e => onActDrop(e, actIdx)}
              onDragEnd={onActDragEnd}
              className={`transition-all ${dragOverActIdx === actIdx && dragActIdx !== actIdx ? 'border-t-2 border-[#064e3b]' : ''}`}
            >
              <ActItem
                act={act}
                isExpanded={!!expanded[act.actId]}
                onToggle={() => toggle(act.actId)}
                currentSceneId={currentSceneId}
                dispatch={dispatch}
              />
            </div>
          ))}
        </div>
        {scrollState.bottom && (
          <div className="pointer-events-none absolute left-0 right-0 bottom-0 h-6 bg-gradient-to-t from-[var(--surface-container-low)] to-transparent z-10" />
        )}
      </div>
    </aside>
  );
}

// ── Act Item ──────────────────────────────────────────────────────────
function ActItem({ act, isExpanded, onToggle, currentSceneId, dispatch }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(act.title);

  const sceneById = new Map(act.scenes.map(s => [s.sceneId, s]));
  const roots = act.scenes.filter(s => !s.parentSceneId || !sceneById.has(s.parentSceneId));
  const childrenMap = {};
  act.scenes.forEach(s => {
    if (!s.parentSceneId) return;
    if (!childrenMap[s.parentSceneId]) childrenMap[s.parentSceneId] = [];
    childrenMap[s.parentSceneId].push(s);
  });

  const save = () => {
    dispatch({ type: 'UPDATE_ACT', actId: act.actId, changes: { title: draft } });
    setEditing(false);
  };

  const renderNode = (scene, depth = 0) => (
    <div key={scene.sceneId}>
      <SceneItem
        scene={scene}
        act={act}
        depth={depth}
        isActive={scene.sceneId === currentSceneId}
        dispatch={dispatch}
      />
      {(childrenMap[scene.sceneId] ?? []).map(child => renderNode(child, depth + 1))}
    </div>
  );

  return (
    <div>
      {/* Act header row */}
      <div className="group flex items-center gap-1.5 px-2 py-2 mx-1 rounded hover:bg-stone-100/90 transition-colors cursor-grab active:cursor-grabbing">
        <GripVertical size={13} className="text-stone-600 group-hover:text-stone-500 shrink-0 transition-colors" />
        <button onClick={onToggle} className="text-stone-500 p-0.5 shrink-0">
          {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <Film size={13} className="text-stone-500 shrink-0" />

        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
            className="flex-1 min-w-0 bg-white border border-stone-200 text-stone-900 text-sm rounded-lg px-1.5 py-0.5 focus:outline-none focus:ring-2 focus:ring-[#064e3b]/25 dark:bg-[#1e293b] dark:border-[var(--ds-border)] dark:text-[var(--ds-text)] dark:focus:ring-[#064e3b]/30"
          />
        ) : (
          <span
            className="flex-1 min-w-0 text-[14px] text-stone-700 font-medium truncate cursor-default"
            onDoubleClick={() => { setDraft(act.title); setEditing(true); }}
          >
            {act.title}
          </span>
        )}

        <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            onClick={() => { setDraft(act.title); setEditing(true); }}
            className="text-stone-400 hover:text-[#064e3b] p-0.5 dark:hover:text-[var(--ds-primary-fg)]"
            title="重命名"
          >
            <Edit2 size={10} />
          </button>
          <button
            onClick={() => dispatch({ type: 'ADD_SCENE', actId: act.actId })}
            className="p-0.5 text-[var(--on-surface-variant)] hover:text-[var(--primary-to)]"
            title="新增場景"
          >
            <Plus size={10} />
          </button>
          <button
            onClick={() => window.confirm(`刪除「${act.title}」及其所有場景？`) && dispatch({ type: 'DELETE_ACT', actId: act.actId })}
            className="text-stone-400 hover:text-red-500 p-0.5"
            title="刪除此幕"
          >
            <Trash2 size={10} />
          </button>
        </div>
      </div>

      {/* Scenes */}
      {isExpanded && roots.map(scene => renderNode(scene, 0))}

      {isExpanded && act.scenes.length === 0 && (
        <div
          onClick={() => dispatch({ type: 'ADD_SCENE', actId: act.actId })}
          className="ml-8 mr-2 mb-1 text-[13px] text-stone-500 hover:text-stone-800 cursor-pointer py-1 px-2 border border-dashed border-stone-300 hover:border-[#064e3b]/50 rounded-lg transition-colors dark:hover:text-[var(--ds-text)]"
        >
          + 新增場景
        </div>
      )}
    </div>
  );
}

// ── Scene Item ────────────────────────────────────────────────────────
function SceneItem({ scene, act, isActive, dispatch, depth = 0 }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(scene.title);

  const save = () => {
    dispatch({ type: 'UPDATE_SCENE', sceneId: scene.sceneId, changes: { title: draft } });
    setEditing(false);
  };

  const select = () =>
    dispatch({ type: 'SELECT_SCENE', actId: act.actId, sceneId: scene.sceneId });

  return (
    <div
      onClick={!editing ? select : undefined}
      className={`
        group flex items-center gap-2 py-2 pr-2 mx-1 rounded-lg text-[14px] transition-colors
        ${isActive
          ? 'cursor-default bg-[color-mix(in_srgb,var(--primary-to)_9%,var(--surface-container-low))] text-[var(--on-surface)] ring-1 ring-[color-mix(in_srgb,var(--primary-to)_22%,transparent)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_14%,var(--ds-secondary))] dark:text-[var(--ds-text)] dark:ring-[color-mix(in_srgb,var(--ds-primary)_20%,transparent)]'
          : 'cursor-pointer text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-lowest)] hover:text-[var(--on-surface)] dark:text-[var(--ds-text-muted)] dark:hover:bg-[color-mix(in_srgb,var(--ds-surface-elevated)_75%,var(--ds-bg))] dark:hover:text-[var(--ds-text)]'
        }
      `}
      style={{ paddingLeft: `${18 + depth * 14}px` }}
    >
      {depth > 0 ? <span className="text-stone-600">└</span> : <GripVertical size={13} className="text-stone-600 group-hover:text-stone-500 shrink-0 transition-colors" />}

      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
          onClick={e => e.stopPropagation()}
          className="flex-1 min-w-0 bg-white border border-stone-200 text-stone-900 text-sm rounded-lg px-1.5 py-0.5 focus:outline-none focus:ring-2 focus:ring-[#064e3b]/25 dark:bg-[#1e293b] dark:border-[var(--ds-border)] dark:text-[var(--ds-text)] dark:focus:ring-[#064e3b]/30"
        />
      ) : (
        <span className="flex-1 min-w-0 truncate inline-flex items-center gap-1">
          <span className="truncate">{scene.title}</span>
          {scene.canonVersionId && (
            <span title="此場景已設定正式稿版本" className="inline-flex items-center text-[var(--primary-to)] opacity-90 dark:text-[var(--ds-primary-fg)]">
              <Crown size={10} />
            </span>
          )}
        </span>
      )}

      {scene.history.length > 0 && !editing && (
        <span className="text-[13px] text-stone-400 shrink-0 tabular-nums">{scene.history.length}</span>
      )}

      <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" onClick={e => e.stopPropagation()}>
        <button
          onClick={() => { setDraft(scene.title); setEditing(true); }}
          className="text-stone-400 hover:text-[#064e3b] p-0.5 dark:hover:text-[var(--ds-primary-fg)]"
        >
          <Edit2 size={9} />
        </button>
        <button
          onClick={() => window.confirm(`刪除場景「${scene.title}」？`) && dispatch({ type: 'DELETE_SCENE', sceneId: scene.sceneId, actId: act.actId })}
          className="text-stone-400 hover:text-red-500 p-0.5"
        >
          <Trash2 size={9} />
        </button>
      </div>
    </div>
  );
}
