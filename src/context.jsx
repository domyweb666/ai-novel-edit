/* eslint-disable react-refresh/only-export-components, react-hooks/set-state-in-effect */
import { useEffect, useState } from 'react';
import { useNovelStore, genId, mkChar, mkScene, mkAct } from './store';

// Export creators for components that still import them from context
export { genId, mkChar, mkScene, mkAct };

// 穩定的 dispatch：只讀 store.getState() 呼叫對應 action，不依賴 render，
// 做成模組層級單例，reference 永遠不變（memo 子元件不會因 dispatch 變動而重繪）。
export function dispatch(action) {
  const s = useNovelStore.getState();
  switch (action.type) {
    case 'SET_API_KEY': return s.setApiKey(action.v);
    case 'SET_TITLE': return s.setTitle(action.v);
    case 'ADD_ACT': return s.addAct();
    case 'UPDATE_ACT': return s.updateAct(action.actId, action.changes);
    case 'DELETE_ACT': return s.deleteAct(action.actId);
    case 'ADD_SCENE': return s.addScene(action.actId);
    case 'UPDATE_SCENE': return s.updateScene(action.sceneId, action.changes);
    case 'SAVE_SCENE_VERSION': return s.saveSceneVersion(action.sceneId, action.name, action.note);
    case 'LOAD_SCENE_VERSION': return s.loadSceneVersion(action.sceneId, action.versionId);
    case 'SET_SCENE_CANON_VERSION': return s.setSceneCanonVersion(action.sceneId, action.versionId);
    case 'SET_SCENE_CANON_LOCK': return s.setSceneCanonLock(action.sceneId, action.locked);
    case 'ENABLE_WORKING_DRAFT': return s.enableWorkingDraft(action.sceneId);
    case 'DISABLE_WORKING_DRAFT': return s.disableWorkingDraft(action.sceneId);
    case 'PROMOTE_WORKING_TO_CANON': return s.promoteWorkingToCanon(action.sceneId);
    case 'RESET_WORKING_FROM_CANON': return s.resetWorkingFromCanon(action.sceneId);
    case 'DELETE_SCENE': return s.deleteScene(action.sceneId);
    case 'SELECT_SCENE': return s.selectScene(action.actId, action.sceneId);
    case 'ADD_CHAR': return s.addChar();
    case 'UPDATE_CHAR': return s.updateChar(action.id, action.changes);
    case 'DELETE_CHAR': return s.deleteChar(action.id);
    case 'ADD_MSG': return s.addMsg(action.sceneId, action.message);
    case 'CLEAR_HISTORY': return s.clearHistory(action.sceneId);
    case 'ADD_LOREBOOK': return s.addLorebook();
    case 'UPDATE_LOREBOOK': return s.updateLorebook(action.id, action.changes);
    case 'DELETE_LOREBOOK': return s.deleteLorebook(action.id);
    case 'UPDATE_REL': return s.updateRel(action.key, action.changes);
    case 'SET_PROSE': return s.setProse(action.sceneId, action.prose);
    case 'FORK_SCENE': return s.forkScene(action.sceneId, action.upToIndex);
    case 'FORK_SCENE_FROM_VERSION': return s.forkSceneFromVersion(action.sceneId, action.versionId, action.title);
    case 'ADD_CHAPTER': return s.addChapter();
    case 'UPDATE_CHAPTER': return s.updateChapter(action.id, action.changes);
    case 'DELETE_CHAPTER': return s.deleteChapter(action.id);
    case 'ADD_SCENE_TO_CHAPTER': return s.addSceneToChapter(action.chapterId, action.actId, action.sceneId);
    case 'REMOVE_SCENE_FROM_CHAPTER': return s.removeSceneFromChapter(action.chapterId, action.sceneId);
    case 'REORDER_CHAPTERS': return s.reorderChapters(action.fromIdx, action.toIdx);
    case 'REORDER_SCENE_IN_CHAPTER': return s.reorderSceneInChapter(action.chapterId, action.fromIdx, action.toIdx);
    case 'REORDER_ACTS': return s.reorderActs(action.fromIdx, action.toIdx);
    case 'REORDER_SCENES': return s.reorderScenes(action.actId, action.fromIdx, action.toIdx);
    case 'UPDATE_MEM_SUMMARY': return s.updateMemSummary(action.charId, action.sceneId, action.summary);
    // Personas —— 這三個先前漏接，dispatch 落到 default 被吞掉，導致假想讀者無法新增/編輯/刪除。
    case 'ADD_PERSONA': return s.addPersona();
    case 'UPDATE_PERSONA': return s.updatePersona(action.id, action.changes);
    case 'DELETE_PERSONA': return s.deletePersona(action.id);
    case 'LOAD': return s.load(action.data);
    default: console.warn('Unhandled action:', action);
  }
}

// 相容層：舊元件仍以 const { state, dispatch } = useNovel() 取用。
// state 直接訂閱整包 store —— 尚未 selector 化的元件維持原行為。
// 已 selector 化的元件請改用 useNovelStore(selector) 直接讀切片，避免整包訂閱。
export const useNovel = () => {
  const state = useNovelStore();
  return { state, dispatch };
};

// Provider 不再訂閱 store，因此不會成為「任何狀態改變就重繪整棵樹」的漏斗；
// 只保留一次性的掛載守衛（維持原本 render 時序）。
export function NovelProvider({ children }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;
  return <>{children}</>;
}
