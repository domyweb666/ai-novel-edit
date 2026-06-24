import React, { useMemo, useState } from 'react';
import { GitBranch, Layers, ListTree } from 'lucide-react';
import { Modal } from './Modals';
import { useNovel } from './context';

/** 依父場景與 parentVersionId 判定分支點在父場景的版本語意 */
function resolveForkSource(parentScene, parentVersionId) {
  if (!parentScene) {
    return { badge: '未知', badgeClass: 'bg-stone-200 text-stone-700', detail: '' };
  }
  if (!parentVersionId) {
    return {
      badge: '主線',
      badgeClass: 'bg-stone-200 text-stone-700',
      detail: '未綁定版本快照（從父場景主時間線分支）',
    };
  }
  const v = (parentScene.versions ?? []).find(x => x.id === parentVersionId);
  const name = v?.name ?? '（未命名版本）';

  if (parentScene.canonVersionId === parentVersionId) {
    return {
      badge: '正式稿',
      badgeClass: 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/50',
      detail: name,
    };
  }
  if (parentScene.currentVersionId === parentVersionId) {
    return {
      badge: '載入',
      badgeClass: 'bg-sky-950/60 text-sky-300 border border-sky-800/45',
      detail: name,
    };
  }
  return {
    badge: '快照',
    badgeClass: 'bg-amber-950/55 text-amber-300 border border-amber-800/45',
    detail: name,
  };
}

function buildParentHint(scene, globalSceneById) {
  if (!scene.parentSceneId) return null;
  const p = globalSceneById.get(scene.parentSceneId);
  const parentTitle = p?.title ?? '（未知場景）';
  const meta = resolveForkSource(p, scene.parentVersionId);
  return {
    line: `自「${parentTitle}」分支`,
    meta,
  };
}

function depthInChain(scene, globalSceneById) {
  let d = 0;
  let cur = scene;
  const seen = new Set();
  while (cur?.parentSceneId && globalSceneById.has(cur.parentSceneId) && !seen.has(cur.sceneId)) {
    seen.add(cur.sceneId);
    d += 1;
    cur = globalSceneById.get(cur.parentSceneId);
  }
  return d;
}

function ActBranchTree({ act, currentSceneId, onSelectScene, globalSceneById, viewMode }) {
  const sceneById = useMemo(() => new Map(act.scenes.map(s => [s.sceneId, s])), [act.scenes]);

  const roots = useMemo(
    () => act.scenes.filter(s => !s.parentSceneId || !sceneById.has(s.parentSceneId)),
    [act.scenes, sceneById],
  );

  const childrenMap = useMemo(() => {
    const m = {};
    act.scenes.forEach(s => {
      if (!s.parentSceneId) return;
      if (!m[s.parentSceneId]) m[s.parentSceneId] = [];
      m[s.parentSceneId].push(s);
    });
    return m;
  }, [act.scenes]);

  const renderNode = (scene, depth) => {
    const hint = buildParentHint(scene, globalSceneById);
    const isActive = scene.sceneId === currentSceneId;
    return (
      <div key={scene.sceneId}>
        <button
          type="button"
          onClick={() => onSelectScene(act.actId, scene.sceneId)}
          className={`w-full text-left rounded-lg px-2 py-1.5 mb-0.5 transition-colors border border-transparent
            ${isActive ? 'bg-blue-600/20 text-blue-200 border-blue-500/30' : 'hover:bg-stone-100/80 text-stone-700'}`}
          style={{ paddingLeft: `${10 + depth * 16}px` }}
        >
          <div className="flex items-start gap-2 min-w-0">
            {depth > 0 ? (
              <GitBranch size={14} className="text-amber-500/90 shrink-0 mt-0.5" />
            ) : (
              <span className="w-3.5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{scene.title}</div>
              {hint && (
                <div className="mt-1 space-y-1">
                  <div className="text-sm text-stone-500 leading-snug">{hint.line}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-sm px-1.5 py-0.5 rounded font-medium ${hint.meta.badgeClass}`}>
                      {hint.meta.badge}
                    </span>
                    {hint.meta.detail ? (
                      <span className="text-sm text-stone-500 truncate max-w-[14rem]" title={hint.meta.detail}>
                        {hint.meta.detail}
                      </span>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>
        </button>
        {(childrenMap[scene.sceneId] ?? []).map(child => renderNode(child, depth + 1))}
      </div>
    );
  };

  if (viewMode === 'branches') {
    const only = act.scenes.filter(s => s.parentSceneId);
    if (!only.length) {
      return <p className="text-sm text-stone-600">此幕尚無分支場景。</p>;
    }
    const sorted = [...only].sort((a, b) => {
      const da = depthInChain(a, globalSceneById);
      const db = depthInChain(b, globalSceneById);
      if (da !== db) return da - db;
      return a.title.localeCompare(b.title, 'zh-Hant');
    });
    return (
      <div className="space-y-1.5">
        {sorted.map(scene => {
          const hint = buildParentHint(scene, globalSceneById);
          const isActive = scene.sceneId === currentSceneId;
          const d = depthInChain(scene, globalSceneById);
          return (
            <button
              key={scene.sceneId}
              type="button"
              onClick={() => onSelectScene(act.actId, scene.sceneId)}
              className={`w-full text-left rounded-lg px-2 py-1.5 transition-colors border
                ${isActive ? 'bg-blue-600/20 text-blue-200 border-blue-500/30' : 'hover:bg-stone-100/80 text-stone-700 border-stone-200'}`}
              style={{ paddingLeft: `${10 + Math.min(d, 8) * 12}px` }}
            >
              <div className="flex items-start gap-2 min-w-0">
                <GitBranch size={14} className="text-amber-500/90 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{scene.title}</div>
                  {hint && (
                    <div className="mt-1 space-y-1">
                      <div className="text-sm text-stone-500 leading-snug">{hint.line}</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-sm px-1.5 py-0.5 rounded font-medium ${hint.meta.badgeClass}`}>
                          {hint.meta.badge}
                        </span>
                        {hint.meta.detail ? (
                          <span className="text-sm text-stone-500 truncate max-w-[14rem]" title={hint.meta.detail}>
                            {hint.meta.detail}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  if (!roots.length) {
    return <p className="text-sm text-stone-600">此幕無場景。</p>;
  }

  return <div className="space-y-0.5">{roots.map(s => renderNode(s, 0))}</div>;
}

export function BranchMapModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { acts, currentSceneId } = state;
  const [viewMode, setViewMode] = useState('tree'); // tree | branches

  const globalSceneById = useMemo(() => {
    const m = new Map();
    acts.forEach(a => {
      a.scenes.forEach(s => m.set(s.sceneId, s));
    });
    return m;
  }, [acts]);

  const branchCount = useMemo(() => {
    let n = 0;
    acts.forEach(a => {
      a.scenes.forEach(s => {
        if (s.parentSceneId) n += 1;
      });
    });
    return n;
  }, [acts]);

  const onSelectScene = (actId, sceneId) => {
    dispatch({ type: 'SELECT_SCENE', actId, sceneId });
    onClose();
  };

  return (
    <Modal title="分支關係圖" onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-sm text-stone-500 mr-1">檢視</span>
        <button
          type="button"
          onClick={() => setViewMode('tree')}
          className={`inline-flex items-center gap-1.5 text-[13px] px-2.5 py-1 rounded-lg border transition-colors
            ${viewMode === 'tree'
              ? 'bg-emerald-50 text-stone-900 border-[#064e3b]/25 dark:bg-[color-mix(in_srgb,#064e3b_20%,#1e293b)] dark:text-[var(--ds-text)] dark:border-[#064e3b]/35'
              : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-300'}`}
        >
          <ListTree size={13} /> 完整樹狀
        </button>
        <button
          type="button"
          onClick={() => setViewMode('branches')}
          className={`inline-flex items-center gap-1.5 text-[13px] px-2.5 py-1 rounded-lg border transition-colors
            ${viewMode === 'branches'
              ? 'bg-emerald-50 text-stone-900 border-[#064e3b]/25 dark:bg-[color-mix(in_srgb,#064e3b_20%,#1e293b)] dark:text-[var(--ds-text)] dark:border-[#064e3b]/35'
              : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-300'}`}
        >
          <Layers size={13} /> 僅分支場景
        </button>
      </div>

      <p className="text-sm text-stone-500 leading-relaxed mb-4">
        依幕別顯示場景樹；子節點為從父場景分支出的場景。標籤表示分支當下父場景所依據的版本：
        <span className="text-emerald-500/90"> 正式稿</span>、
        <span className="text-sky-400/90"> 載入</span>（目前載入的版本）、
        <span className="text-amber-500/90"> 快照</span>（其他已存版本）、
        <span className="text-stone-500"> 主線</span>（未綁定版本 id）。
        點列可跳轉該場景。
        {branchCount === 0 && (
          <span className="block mt-2 text-amber-600/90">
            目前尚無分支場景；可在對話紀錄旁使用「分支」建立。
          </span>
        )}
      </p>

      <div className="space-y-6 max-h-[calc(92vh-10rem)] overflow-y-auto pr-1">
        {acts.map(act => (
          <div key={act.actId}>
            <div className="flex items-center gap-2 mb-2 pb-1 border-b border-stone-200">
              <span className="text-[13px] font-semibold text-stone-500 uppercase tracking-wider">{act.title}</span>
              <span className="text-sm text-stone-600 tabular-nums">{act.scenes.length} 場</span>
            </div>
            <ActBranchTree
              act={act}
              currentSceneId={currentSceneId}
              onSelectScene={onSelectScene}
              globalSceneById={globalSceneById}
              viewMode={viewMode}
            />
          </div>
        ))}
      </div>
    </Modal>
  );
}
