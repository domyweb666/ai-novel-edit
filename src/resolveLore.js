import { useNovelStore } from './store';
import { RAG_TOPK } from './constants';

// 世界觀檢索：RAG 命中就用命中；沒命中、沒 key 或出錯都退回「全量 lorebook 走關鍵字匹配」，
// 絕不變成空（舊版沒 key 時 lore 會整個消失）。
export async function resolveLore({ key, loreMode, lorebook, scene, history }) {
  if (loreMode !== 'rag' || !lorebook?.length) return lorebook;
  if (!key) return lorebook; // 沒 Gemini key → 交給 lorebookInjection 的關鍵字匹配分支
  try {
    const { retrieveRelevantLore } = await import('./rag.js');
    const contextText = [scene.setting, scene.plotGoal, ...(history ?? []).slice(-10).map(h => h.text)].join(' ');
    const hits = await retrieveRelevantLore(key, contextText, lorebook, RAG_TOPK, (id, vec) => {
      useNovelStore.getState().updateLorebookEmbedding(id, vec);
    });
    return hits && hits.length ? hits : lorebook;
  } catch (err) {
    console.warn('RAG error, fallback to keyword lorebook', err);
    return lorebook;
  }
}
