import React from 'react';
import { Plus, Trash2, Link2, BookMarked, ChevronUp, ChevronDown } from 'lucide-react';
import { Modal } from './Modals';
import { useNovel } from './context';
import { resolveSceneSnapshot, formatSnapshotMarkdownChapter } from './markdownExport';
import { toast } from './Toast';

function renderChapterScenes(sceneMap, chapter, mode, sceneIndexStart = 1) {
  let md = '';
  let next = sceneIndexStart;
  const refs = chapter.sceneRefs ?? [];
  refs.forEach((r) => {
    const m = sceneMap.get(r.sceneId);
    if (!m) return;
    const s = m.scene;
    const snap = resolveSceneSnapshot(s, mode);
    md += `### ${next}. ${m.actTitle} › ${s.title}\n\n`;
    next += 1;
    md += formatSnapshotMarkdownChapter(snap);
    md += `---\n\n`;
  });
  return { md, nextIndex: next };
}

export function ChaptersModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { chapters = [], acts = [], currentActId, currentSceneId, novelTitle } = state;

  const sceneMap = new Map();
  acts.forEach(a => a.scenes.forEach(s => sceneMap.set(s.sceneId, { actId: a.actId, actTitle: a.title, scene: s })));

  const addCurrentScene = (chapterId) => {
    if (!currentSceneId || !currentActId) return;
    dispatch({ type: 'ADD_SCENE_TO_CHAPTER', chapterId, actId: currentActId, sceneId: currentSceneId });
  };

  const downloadMd = (content, filename) => {
    const blob = new Blob([content], { type: 'text/markdown; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportChapterMarkdown = (chapter, mode = 'canon') => {
    const refs = chapter.sceneRefs ?? [];
    if (!refs.length) {
      toast.warn('此章節沒有場景可匯出。');
      return;
    }
    let md = `# ${novelTitle}\n\n## ${chapter.title}\n\n`;
    md += renderChapterScenes(sceneMap, chapter, mode, 1).md;
    const safe = chapter.title.replace(/[\\/:*?"<>|]/g, '_');
    downloadMd(md, `${safe}.${mode}.md`);
  };

  const exportFullBookMarkdown = (mode) => {
    const list = chapters ?? [];
    if (!list.length) {
      toast.warn('沒有章節可匯出，請先新增章節並加入場景。');
      return;
    }
    const hasScenes = list.some(ch => (ch.sceneRefs ?? []).length > 0);
    if (!hasScenes) {
      toast.warn('沒有任何章節包含場景。');
      return;
    }
    let md = `# ${novelTitle}\n\n`;
    let sceneIdx = 1;
    list.forEach(ch => {
      const refs = ch.sceneRefs ?? [];
      if (!refs.length) return;
      md += `## ${ch.title}\n\n`;
      const { md: body, nextIndex } = renderChapterScenes(sceneMap, ch, mode, sceneIdx);
      md += body;
      sceneIdx = nextIndex;
    });
    const safeTitle = (novelTitle || '小說').replace(/[\\/:*?"<>|]/g, '_');
    downloadMd(md, `${safeTitle}.全書.${mode}.md`);
  };

  return (
    <Modal title="章節編排器" onClose={onClose} wide>
      <div className="mb-4 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px] text-[var(--on-surface-variant)]">
          <BookMarked size={14} className="shrink-0 text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]" />
          <span className="font-medium text-[var(--on-surface)]">全書匯出（依章節順序合併為單一 Markdown）</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportFullBookMarkdown('canon')}
            className="btn-primary-editorial rounded-lg px-3 py-1.5 text-sm"
          >
            全書 · 正式定稿版
          </button>
          <button
            type="button"
            onClick={() => exportFullBookMarkdown('working')}
            className="es-btn-slate rounded-lg px-3 py-1.5"
          >
            全書 · 草稿實驗版
          </button>
          <button
            type="button"
            onClick={() => exportFullBookMarkdown('current')}
            className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-3 py-1.5 text-sm text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-high)]"
          >
            全書 · 當前即時存檔
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {chapters.map((ch, chIdx) => (
          <div key={ch.id} className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-3">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <div className="flex flex-col gap-0.5 shrink-0" title="調整章節順序">
                <button
                  type="button"
                  disabled={chIdx === 0}
                  onClick={() => dispatch({ type: 'REORDER_CHAPTERS', fromIdx: chIdx, toIdx: chIdx - 1 })}
                  className="rounded-lg p-0.5 text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container-high)] hover:text-[var(--primary-to)] disabled:pointer-events-none disabled:opacity-25 dark:hover:bg-[#1e293b] dark:hover:text-[var(--ds-primary-fg)]"
                >
                  <ChevronUp size={14} />
                </button>
                <button
                  type="button"
                  disabled={chIdx === chapters.length - 1}
                  onClick={() => dispatch({ type: 'REORDER_CHAPTERS', fromIdx: chIdx, toIdx: chIdx + 1 })}
                  className="rounded-lg p-0.5 text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container-high)] hover:text-[var(--primary-to)] disabled:pointer-events-none disabled:opacity-25 dark:hover:bg-[#1e293b] dark:hover:text-[var(--ds-primary-fg)]"
                >
                  <ChevronDown size={14} />
                </button>
              </div>
              <input
                value={ch.title}
                onChange={e => dispatch({ type: 'UPDATE_CHAPTER', id: ch.id, changes: { title: e.target.value } })}
                className="min-w-[120px] flex-1 rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-2 py-1.5 text-sm text-[var(--on-surface)]"
              />
              <button
                onClick={() => addCurrentScene(ch.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2 py-1 text-sm text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
                title="加入目前場景"
              >
                <Link2 size={12} /> 加入目前場景
              </button>
              <button
                onClick={() => exportChapterMarkdown(ch, 'canon')}
                className="btn-primary-editorial rounded px-2 py-1 text-sm"
                title="以正式稿版本匯出章節 Markdown"
              >
                匯出正式稿
              </button>
              <button
                onClick={() => exportChapterMarkdown(ch, 'working')}
                className="es-btn-slate rounded px-2 py-1"
                title="以草稿匯出章節 Markdown"
              >
                匯出草稿
              </button>
              <button
                onClick={() => exportChapterMarkdown(ch, 'current')}
                className="rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2 py-1 text-sm text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
                title="以目前畫面內容匯出章節 Markdown"
              >
                匯出即時存檔
              </button>
              <button
                onClick={() => dispatch({ type: 'DELETE_CHAPTER', id: ch.id })}
                className="text-red-400 hover:text-red-300"
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="space-y-1">
              {(ch.sceneRefs ?? []).map((r, idx) => {
                const m = sceneMap.get(r.sceneId);
                const refs = ch.sceneRefs ?? [];
                return (
                  <div key={`${r.sceneId}_${idx}`} className="flex items-center gap-1 rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-2 py-1 text-sm text-[var(--on-surface-variant)]">
                    <div className="flex flex-col shrink-0" title="調整場景順序">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          dispatch({ type: 'REORDER_SCENE_IN_CHAPTER', chapterId: ch.id, fromIdx: idx, toIdx: idx - 1 })
                        }
                        className="p-0.5 rounded text-stone-600 hover:text-stone-700 disabled:opacity-25 disabled:pointer-events-none"
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === refs.length - 1}
                        onClick={() =>
                          dispatch({ type: 'REORDER_SCENE_IN_CHAPTER', chapterId: ch.id, fromIdx: idx, toIdx: idx + 1 })
                        }
                        className="p-0.5 rounded text-stone-600 hover:text-stone-700 disabled:opacity-25 disabled:pointer-events-none"
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                    <span className="flex-1 min-w-0 truncate">{m ? `${m.actTitle} › ${m.scene.title}` : `未知場景 (${r.sceneId})`}</span>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'REMOVE_SCENE_FROM_CHAPTER', chapterId: ch.id, sceneId: r.sceneId })}
                      className="text-stone-600 hover:text-red-400 shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
              {(ch.sceneRefs ?? []).length === 0 && (
                <div className="text-sm text-stone-600">尚未加入場景</div>
              )}
            </div>
          </div>
        ))}

        <button
          onClick={() => dispatch({ type: 'ADD_CHAPTER' })}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--outline-variant)] py-3 text-sm text-[var(--on-surface-variant)] transition-colors hover:border-[color-mix(in_srgb,var(--primary-to)_35%,transparent)] hover:bg-[var(--surface-container-high)] hover:text-[var(--primary-to)] dark:hover:text-[var(--ds-primary-fg)]"
        >
          <Plus size={14} /> 新增章節
        </button>
      </div>
    </Modal>
  );
}
