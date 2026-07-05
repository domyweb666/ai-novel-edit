import React, { useState } from 'react';
import { useNovel } from './context';
import { Plus, GripVertical, Clapperboard, Users, Sparkles } from 'lucide-react';
import EnhanceOutlineModal from './EnhanceOutlineModal';

const DND_TYPE = 'scene-card';

export default function StoryboardView({ onSelectScene }) {
  const { state, dispatch } = useNovel();
  const { acts, characters } = state;

  const [draggedScene, setDraggedScene] = useState(null);
  const [dragOverAct, setDragOverAct] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [enhanceOpen, setEnhanceOpen] = useState(false);

  const getCharColor = (charId) => {
    const idx = characters.findIndex(c => c.id === charId);
    if (idx === -1) return 'bg-gray-200';
    const colors = ['bg-rose-500', 'bg-blue-500', 'bg-emerald-500', 'bg-amber-500', 'bg-fuchsia-500', 'bg-cyan-500'];
    return colors[idx % colors.length];
  };

  const handleDragStart = (e, scene, actId, idx) => {
    setDraggedScene({ scene, sourceActId: actId, sourceIdx: idx });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DND_TYPE, scene.sceneId);
  };

  const handleDragOver = (e, actId, idx) => {
    e.preventDefault();
    if (!draggedScene) return;
    setDragOverAct(actId);
    setDragOverIdx(idx);
  };

  const handleDrop = (e, targetActId, targetIdx) => {
    e.preventDefault();
    if (!draggedScene) return;
    
    // 如果幕跟位置都一樣，則不動作
    if (draggedScene.sourceActId === targetActId && draggedScene.sourceIdx === targetIdx) {
      resetDrag();
      return;
    }

    if (draggedScene.sourceActId === targetActId) {
      // 幕內移動
      dispatch({ type: 'REORDER_SCENES', actId: targetActId, fromIdx: draggedScene.sourceIdx, toIdx: targetIdx });
    } else {
      // 跨幕移動 (需透過底層 store，因為 context 相容層可能沒包裝，我們直接用 setState 或擴充 dispatch)
      // 若沒有擴充 dispatch，就直接調用 store API
      import('./store.js').then(({ useNovelStore }) => {
        useNovelStore.getState().moveSceneToAct(draggedScene.scene.sceneId, targetActId, targetIdx);
      });
    }
    resetDrag();
  };

  const resetDrag = () => {
    setDraggedScene(null);
    setDragOverAct(null);
    setDragOverIdx(null);
  };

  const handleAddAct = () => {
    dispatch({ type: 'ADD_ACT' });
  };

  const handleAddScene = (actId) => {
    dispatch({ type: 'ADD_SCENE', actId });
  };

  return (
    <div className="flex-1 h-screen overflow-x-auto bg-[var(--surface-container-lowest)] dark:bg-[var(--ds-background)] p-8">
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-serif text-[var(--on-surface)] dark:text-[var(--ds-text)] mb-2">大綱看板 (Storyboard)</h1>
          <p className="text-sm text-[var(--on-surface-variant)] dark:text-[var(--ds-text-muted)]">拖曳場景卡片以重新編排劇情結構。點擊即可進入寫作視圖。</p>
        </div>
        <button
          onClick={() => setEnhanceOpen(true)}
          className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm transition-colors"
        >
          <Sparkles size={15} /> AI 拓展情節
        </button>
      </div>

      <div className="flex items-start gap-6 h-[calc(100%-6rem)]">
        {acts.map((act) => (
          <div 
            key={act.actId} 
            className="flex flex-col flex-shrink-0 w-[320px] h-full bg-[var(--surface-container)] dark:bg-[var(--ds-secondary)] border border-[var(--outline-variant)] dark:border-stone-800 rounded-3xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
            onDragOver={(e) => { e.preventDefault(); /* Allow drop on empty column */ }}
            onDrop={(e) => handleDrop(e, act.actId, act.scenes.length)}
          >
            <div className="px-5 py-4 border-b border-[var(--outline-variant)] dark:border-stone-800 bg-white/50 dark:bg-black/20 backdrop-blur-sm sticky top-0 z-10 flex justify-between items-center">
              <h2 className="font-semibold text-[var(--on-surface)] dark:text-[var(--ds-text)] flex items-center gap-2">
                <span className="w-1.5 h-4 bg-[var(--primary-to)] dark:bg-[var(--ds-primary-fg)] rounded-full"></span>
                {act.title}
              </h2>
              <span className="text-sm font-mono font-bold text-[var(--on-surface-variant)] bg-[var(--outline-variant)] dark:bg-stone-800 px-2 py-0.5 rounded-full">{act.scenes.length}</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {act.scenes.map((scene, idx) => {
                const isDragOverTop = dragOverAct === act.actId && dragOverIdx === idx;
                const isDragOverBottom = dragOverAct === act.actId && dragOverIdx === idx + 1 && idx === act.scenes.length - 1;
                
                return (
                  <React.Fragment key={scene.sceneId}>
                    {isDragOverTop && <div className="h-1 bg-[#064e3b] dark:bg-[var(--ds-primary-fg)] rounded-full w-full" />}
                    
                    <div
                      draggable
                      onDragStart={(e) => handleDragStart(e, scene, act.actId, idx)}
                      onDragOver={(e) => {
                        // Determine upper or lower half
                        const rect = e.currentTarget.getBoundingClientRect();
                        const midY = rect.top + rect.height / 2;
                        handleDragOver(e, act.actId, e.clientY < midY ? idx : idx + 1);
                      }}
                      onDragEnd={resetDrag}
                      onDrop={(e) => { e.stopPropagation(); handleDrop(e, act.actId, dragOverIdx); }}
                      onClick={() => onSelectScene(act.actId, scene.sceneId)}
                      className={`group bg-white dark:bg-stone-900 border border-[var(--outline-variant)] dark:border-stone-700/60 p-4 rounded-2xl cursor-pointer hover:border-[var(--primary)] dark:hover:border-stone-500 shadow-sm transition-all ${draggedScene?.scene.sceneId === scene.sceneId ? 'opacity-40 grayscale scale-95' : 'hover:-translate-y-1'}`}
                    >
                      <div className="flex items-start gap-3">
                        <GripVertical className="text-stone-300 dark:text-stone-700 mt-0.5 cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 transition-opacity" size={16} />
                        <div className="flex-1 min-w-0">
                          <h3 className="font-bold text-sm text-[var(--on-surface)] dark:text-[var(--ds-text)] mb-2 truncate">
                            {scene.title}
                          </h3>
                          <p className="text-sm text-[var(--on-surface-variant)] dark:text-[var(--ds-text-muted)] line-clamp-3 leading-relaxed mb-4">
                            {scene.setting ? scene.setting.replace(/<[^>]+>/g, '') : '（尚未設定環境）'}
                          </p>
                          
                          {/* Footer with characters and stats */}
                          <div className="flex items-center justify-between mt-auto">
                            <div className="flex -space-x-1.5">
                              {scene.presentCharacterIds?.length > 0 ? (
                                scene.presentCharacterIds.map(cid => (
                                  <div key={cid} title={characters.find(c => c.id === cid)?.name} className={`w-5 h-5 rounded-full border border-white dark:border-stone-900 ${getCharColor(cid)}`} />
                                ))
                              ) : (
                                <div className="w-5 h-5 rounded-full bg-stone-100 dark:bg-stone-800 border border-white dark:border-stone-900 flex items-center justify-center">
                                  <Users size={10} className="text-stone-400" />
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 text-sm bg-stone-100 dark:bg-stone-800 text-stone-500 px-2 py-0.5 rounded-lg">
                              <Clapperboard size={10} /> {scene.history.filter(h => !h.isNarrator).length} 句
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    {isDragOverBottom && <div className="h-1 bg-[#064e3b] dark:bg-[var(--ds-primary-fg)] rounded-full w-full" />}
                  </React.Fragment>
                );
              })}

              <button 
                onClick={() => handleAddScene(act.actId)}
                className="w-full flex items-center justify-center gap-2 py-4 border-2 border-dashed border-[var(--outline-variant)] dark:border-stone-800 text-[var(--on-surface-variant)] dark:text-[var(--ds-text-muted)] rounded-2xl hover:bg-stone-50 dark:hover:bg-stone-800/50 hover:text-[var(--primary)] transition-colors text-sm font-semibold"
              >
                <Plus size={16} /> 新增場景
              </button>
            </div>
          </div>
        ))}
        
        <button 
          onClick={handleAddAct}
          className="flex-shrink-0 w-[60px] h-[calc(100%-4rem)] border-2 border-dashed border-[var(--outline-variant)] dark:border-stone-800 text-[var(--on-surface-variant)] dark:text-stone-600 rounded-3xl flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-900/40 hover:text-[var(--primary)] transition-colors"
        >
          <Plus size={24} />
        </button>
      </div>

      {enhanceOpen && <EnhanceOutlineModal onClose={() => setEnhanceOpen(false)} />}
    </div>
  );
}
