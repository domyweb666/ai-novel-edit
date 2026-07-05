// ─────────────────────────────────────────────────────────────────────
// novelManager.js — 多本小說的切換編排：把 zustand persist 的存檔鍵切到指定小說，
// 重新 hydrate 出那本的內容。這是「進場選書 → 進編輯器」與「切換回選書」的橋樑。
// ─────────────────────────────────────────────────────────────────────
import { useNovelStore } from './store';
import { dataKey, createNovel, updateNovel } from './novelRegistry';

/** 開啟既有的小說：切存檔鍵 → 重新 hydrate → 設為目前小說。 */
export async function openNovel(id) {
  const prevKey = useNovelStore.getState().apiKey;
  useNovelStore.persist.setOptions({ name: dataKey(id) });
  await useNovelStore.persist.rehydrate();
  // Gemini key 視為跨本共用：新載入的那本若沒帶 key，沿用上一個 session 的。
  if (!useNovelStore.getState().apiKey && prevKey) useNovelStore.setState({ apiKey: prevKey });
  useNovelStore.setState({ currentNovelId: id });
}

/** 新建一本並開啟：切存檔鍵 → 重設成空白專案（種一份存檔）→ 進場並提示 Quick Start。 */
export async function createNovelAndOpen(title) {
  const id = await createNovel(title);
  useNovelStore.persist.setOptions({ name: dataKey(id) });
  useNovelStore.getState().resetToBlank(title); // resetToBlank 會保留當前 apiKey
  useNovelStore.setState({ currentNovelId: id, pendingQuickStart: true });
  return id;
}

/** 離開編輯器回到選書畫面：先把目前標題／時間同步回登錄表。 */
export async function backToSelector() {
  const st = useNovelStore.getState();
  if (st.currentNovelId) {
    await updateNovel(st.currentNovelId, { title: st.novelTitle, updatedAt: Date.now() });
  }
  useNovelStore.setState({ currentNovelId: null });
}
