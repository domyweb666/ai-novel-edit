import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';

// 舊存檔：缺所有新欄位的角色與場景（模擬升級前的 IndexedDB 資料）
const legacyChar = {
  id: 'c9', name: '舊角色', background: '', corePersonality: '', currentState: '', speakingStyle: '',
};
const legacyScene = {
  sceneId: 's9', actId: 'a9', title: '舊場景', setting: '', plotGoal: '',
  presentCharacterIds: ['c9'], history: [], proseOutput: '',
};
const legacyProject = {
  novelTitle: '舊小說',
  characters: [legacyChar],
  acts: [{ actId: 'a9', title: '舊幕', scenes: [legacyScene] }],
};

// 預先塞好舊格式的 autosave，驗證 rehydrate 會 normalize
const mem = new Map([
  ['novel_autosave_v3', { state: structuredClone(legacyProject), version: 0 }],
]);
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (k) => mem.get(k)),
  set: vi.fn(async (k, v) => { mem.set(k, v); }),
  del: vi.fn(async (k) => { mem.delete(k); }),
}));

const { useNovelStore, normalizeProject, normalizeSceneShape, mkChar, mkScene } =
  await import('./store');

describe('normalizeProject（舊存檔補新欄位）', () => {
  const out = normalizeProject(structuredClone(legacyProject));

  it('角色補齊私有知識 / 事件 / 漂移 / 圖片欄位', () => {
    const c = out.characters[0];
    expect(c.knownFacts).toEqual([]);
    expect(c.secretFacts).toEqual([]);
    expect(c.falseBeliefs).toEqual([]);
    expect(c.personalMemory).toEqual([]);
    expect(c.encounteredEvents).toEqual([]);
    expect(c.personalityDrift).toEqual([]);
    expect(c.images).toEqual([]);
    expect(c.portraitId).toBeNull();
    expect(c.reflectMarks).toEqual({});
  });

  it('場景補齊小抄 / 交接 / 圖片 / 版本欄位', () => {
    const s = out.acts[0].scenes[0];
    expect(s.handoffSummary).toBe('');
    expect(s.handoffCoveredCount).toBe(0);
    expect(s.incomingContext).toBe('');
    expect(s.images).toEqual([]);
    expect(s.proseBackups).toEqual([]);
    expect(s.versions).toEqual([]);
    expect(s.workingDraft.enabled).toBe(false);
  });

  it('頂層補齊 chapters / lorebook / relationships / personas', () => {
    expect(out.chapters).toEqual([]);
    expect(out.lorebook).toEqual([]);
    expect(out.relationships).toEqual({});
    expect(out.personas).toEqual([]);
  });

  it('既有資料不被覆蓋', () => {
    const filled = normalizeProject({
      characters: [{ ...legacyChar, knownFacts: ['他知道真相'], encounteredEvents: [{ text: 'x' }] }],
      acts: [{ actId: 'a1', scenes: [{ ...legacyScene, handoffSummary: '進度', incomingContext: '前情' }] }],
    });
    expect(filled.characters[0].knownFacts).toEqual(['他知道真相']);
    expect(filled.characters[0].encounteredEvents).toHaveLength(1);
    expect(filled.acts[0].scenes[0].handoffSummary).toBe('進度');
    expect(filled.acts[0].scenes[0].incomingContext).toBe('前情');
  });

  it('型別錯誤的髒資料被矯正成安全預設', () => {
    const dirty = normalizeSceneShape({ ...legacyScene, images: 'not-array', handoffCoveredCount: 'NaN', history: null });
    expect(dirty.images).toEqual([]);
    expect(dirty.handoffCoveredCount).toBe(0);
    expect(dirty.history).toEqual([]);
  });
});

describe('rehydrate 走 normalize（舊 IndexedDB 資料開新版 app）', () => {
  it('hydration 後舊角色 / 舊場景已補齊新欄位', async () => {
    await useNovelStore.persist.rehydrate();
    const st = useNovelStore.getState();
    expect(st.novelTitle).toBe('舊小說');
    expect(st.characters[0].encounteredEvents).toEqual([]);
    expect(st.characters[0].reflectMarks).toEqual({});
    expect(st.acts[0].scenes[0].incomingContext).toBe('');
    expect(st.acts[0].scenes[0].workingDraft.enabled).toBe(false);
    // 動作函式還在（merge 沒把 current 的方法蓋掉）
    expect(typeof st.addMsg).toBe('function');
  });
});

describe('addMsg 單一視角（長期記憶不外洩）', () => {
  it('悄悄話只寫進聽眾與發話者的 personalMemory', async () => {
    await useNovelStore.persist.rehydrate();
    const st = useNovelStore.getState();
    // 佈置：兩個角色都在場
    const c1 = mkChar({ id: 'p1', name: '甲' });
    const c2 = mkChar({ id: 'p2', name: '乙' });
    const scene = mkScene('a9', { sceneId: 'sc1', title: '密室', presentCharacterIds: ['p1', 'p2'] });
    useNovelStore.setState({
      characters: [c1, c2],
      acts: [{ actId: 'a9', title: '幕', scenes: [scene] }],
    });

    // 甲對「只有自己聽得到」說了句悄悄話（audience 不含乙）
    st.addMsg('sc1', {
      id: 'w1', speakerId: 'p1', speakerName: '甲', text: '乙不能知道的秘密', audience: ['p1'],
    });
    // 再一句公開發言
    st.addMsg('sc1', {
      id: 'w2', speakerId: 'p1', speakerName: '甲', text: '公開的話',
    });

    const after = useNovelStore.getState();
    const memOf = (id) => after.characters.find(c => c.id === id).personalMemory
      .flatMap(m => m.entries.map(e => e.text));

    expect(memOf('p1')).toEqual(['乙不能知道的秘密', '公開的話']);
    expect(memOf('p2')).toEqual(['公開的話']); // 悄悄話沒進乙的長期記憶
    // 場景 history 兩條都在（history 是全記錄，過濾發生在讀取端）
    const hist = after.acts[0].scenes[0].history;
    expect(hist).toHaveLength(2);
  });
});
