import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import * as idb from 'idb-keyval';
import { AUTOSAVE_DEBOUNCE_MS } from './constants';

export const genId = () =>
  `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

// ── Creators ─────────────────────────────────────────────────────────
export const mkChar = (o = {}) => ({
  id: genId(),
  name: '新角色',
  background: '',
  corePersonality: '',
  currentState: '',
  speakingStyle: '',
  mbti: '',              // 人格類型（MBTI，如 INTJ）；作者參考，也會餵進寫作 prompt 讓角色更一致
  knownFacts: [],
  secretFacts: [],
  falseBeliefs: [],
  personalMemory: [],
  encounteredEvents: [], // [{ ts, sceneId, sceneTitle, text }] 遭遇事件日誌（追加，不覆蓋）
  personalityDrift: [],  // [{ ts, note }] 性格細微漂移（corePersonality 永不動）
  images: [],            // [{ id, kind, promptEn, createdAt }] 圖片引用（blob 存 imageStore）
  portraitId: null,      // 角色主圖的 image id
  reflectMarks: {},      // { [sceneId]: 上次自動反思時的可見對話數 }
  ...o,
});

export const mkScene = (actId, o = {}) => ({
  sceneId: genId(),
  actId,
  title: '新場景',
  setting: '',
  plotGoal: '',
  presentCharacterIds: [],
  history: [],
  proseOutput: '',
  handoffSummary: '',
  handoffCoveredCount: 0, // 上次壓縮進度小抄時，涵蓋到第幾條（供自動壓縮判斷增量）
  incomingContext: '',    // 跨場景交接：從前一場帶入的前情提要
  images: [],             // [{ id, kind, promptEn, createdAt }] 場景配圖引用
  coverImageId: null,     // 場景封面圖 id
  proseBackups: [],       // [{ ts, style, prose }] 轉稿前的自動快照（重生前備份）
  versions: [],
  currentVersionId: null,
  canonVersionId: null,
  canonLocked: false,
  parentSceneId: null,
  parentVersionId: null,
  workingDraft: {
    enabled: false,
    setting: '',
    plotGoal: '',
    presentCharacterIds: [],
    history: [],
    proseOutput: '',
    basedOnCanonVersionId: null,
    lastSyncedAt: null,
  },
  ...o,
});

export const mkAct = (o = {}) => ({
  actId: genId(),
  title: '新幕',
  scenes: [],
  ...o,
});

// ── Initial State ────────────────────────────────────────────────────
const INITIAL = {
  novelTitle: '我的小說',
  apiKey: import.meta.env?.VITE_GEMINI_API_KEY || '',
  lorebook: [],
  characters: [
    {
      id: 'c1',
      name: '亞倫 (Aaron)',
      background: '一位經驗豐富但有些憤世嫉俗的刑警，經歷過許多黑暗的案件。',
      corePersonality: '冷靜、敏銳、說話帶點諷刺，但內心有正義感。',
      currentState: '剛接到一個棘手的新案子，精神緊繃。',
      speakingStyle: '句子簡短，經常使用反問句，習慣把玩小物件。',
      knownFacts: [],
      secretFacts: [],
      falseBeliefs: [],
      personalMemory: [],
    },
    {
      id: 'c2',
      name: '莉莉 (Lily)',
      background: '一間深夜咖啡館的服務生，昨晚在巷口目擊了一場意外，但她隱瞞了什麼。',
      corePersonality: '容易緊張、防備心重，遇到尖銳問題會結巴。',
      currentState: '昨晚幾乎沒睡，處於疲憊和恐慌中。',
      speakingStyle: '說話聲音較小，常有停頓（…），會描述周圍環境來轉移話題。',
      knownFacts: [],
      secretFacts: [],
      falseBeliefs: [],
      personalMemory: [],
    },
  ],
  acts: [
    {
      actId: 'a1',
      title: '第一幕：序曲',
      scenes: [
        {
          sceneId: 's1',
          actId: 'a1',
          title: '審訊室',
          setting: '一間昏暗的審訊室，桌上只有一盞搖晃的檯燈，對面的牆上是一面單向玻璃。',
          plotGoal: '亞倫試圖逼迫莉莉說出她昨晚真正目擊的事情。',
          presentCharacterIds: ['c1', 'c2'],
          history: [],
          proseOutput: '',
          versions: [],
          currentVersionId: null,
          canonVersionId: null,
          canonLocked: false,
          parentSceneId: null,
          parentVersionId: null,
          workingDraft: {
            enabled: false,
            setting: '',
            plotGoal: '',
            presentCharacterIds: [],
            history: [],
            proseOutput: '',
            basedOnCanonVersionId: null,
            lastSyncedAt: null,
          },
        },
      ],
    },
  ],
  relationships: {},
  chapters: [],
  currentActId: 'a1',
  currentSceneId: 's1',
  personas: [
    { id: 'p1', name: '考據老讀者', traits: '極度在乎邏輯與世界觀設定，對破綻容忍度為零，喜歡分析細節。' },
    { id: 'p2', name: '爽文愛好者', traits: '只在乎情節推進速度與主角有沒有吃鱉，受不了拖泥帶水的內心戲。' },
    { id: 'p3', name: '感性媽粉', traits: '專注於角色情緒與互動，對主角充滿保護慾，容易被微小的溫馨細節打動。' }
  ],
  brainstorm: {
    concept: '',
    outline: '',
    conflict: '',
    characters: '',
  },
  loreMode: 'rag', // 'rag' (Vector, 省 token) or 'auto' (Full，全量注入)
};

export function normalizeSceneShape(s) {
  const merged = {
    handoffCoveredCount: 0,
    incomingContext: '',
    images: [],
    coverImageId: null,
    proseBackups: [],
    versions: [],
    currentVersionId: null,
    canonVersionId: null,
    canonLocked: false,
    parentSceneId: null,
    parentVersionId: null,
    workingDraft: {
      enabled: false,
      setting: '',
      plotGoal: '',
      presentCharacterIds: [],
      history: [],
      proseOutput: '',
      basedOnCanonVersionId: null,
      lastSyncedAt: null,
    },
    ...s,
  };
  const wd = merged.workingDraft && typeof merged.workingDraft === 'object' ? { ...merged.workingDraft } : {};
  return {
    ...merged,
    handoffSummary: typeof merged.handoffSummary === 'string' ? merged.handoffSummary : '',
    handoffCoveredCount: Number.isFinite(merged.handoffCoveredCount) ? merged.handoffCoveredCount : 0,
    incomingContext: typeof merged.incomingContext === 'string' ? merged.incomingContext : '',
    images: Array.isArray(merged.images) ? merged.images : [],
    proseBackups: Array.isArray(merged.proseBackups) ? merged.proseBackups : [],
    presentCharacterIds: Array.isArray(merged.presentCharacterIds) ? merged.presentCharacterIds : [],
    history: Array.isArray(merged.history) ? merged.history : [],
    workingDraft: {
      enabled: false,
      setting: '',
      plotGoal: '',
      proseOutput: '',
      basedOnCanonVersionId: null,
      lastSyncedAt: null,
      ...wd,
      presentCharacterIds: Array.isArray(wd.presentCharacterIds) ? wd.presentCharacterIds : [],
      history: Array.isArray(wd.history) ? wd.history : [],
    },
  };
}

export function normalizeProject(data) {
  return {
    ...data,
    chapters: data.chapters ?? [],
    lorebook: data.lorebook ?? [],
    relationships: data.relationships ?? {},
    personas: data.personas ?? [],
    characters: (data.characters ?? []).map(c => ({
      mbti: '',
      knownFacts: [],
      secretFacts: [],
      falseBeliefs: [],
      personalMemory: [],
      encounteredEvents: [],
      personalityDrift: [],
      images: [],
      portraitId: null,
      reflectMarks: {},
      ...c,
    })),
    acts: (data.acts ?? []).map(a => ({
      ...a,
      scenes: (a.scenes ?? []).map(normalizeSceneShape),
    })),
  };
}

const getRuntimeScene = (s) => {
  if (!s?.workingDraft?.enabled) return s;
  return {
    ...s,
    setting: s.workingDraft.setting,
    plotGoal: s.workingDraft.plotGoal,
    presentCharacterIds: [...(s.workingDraft.presentCharacterIds ?? [])],
    history: [...(s.workingDraft.history ?? [])],
    proseOutput: s.workingDraft.proseOutput || '',
  };
};

// 寫入 debounce：串流生成／連續打字時，zustand 每次 set 都會觸發一次持久化。
// 把短時間內的多次寫入合併成一次 idb.set，減少 IndexedDB churn 與生成後卡頓。
const _pendingWrites = new Map(); // name -> parsed value
let _flushTimer = null;
function _flushWrites() {
  _flushTimer = null;
  for (const [name, val] of _pendingWrites) {
    idb.set(name, val).catch(err => console.warn('[autosave] idb.set failed', err));
  }
  _pendingWrites.clear();
}

const idbStorage = {
  getItem: async (name) => {
    const value = await idb.get(name);
    return value ? JSON.stringify(value) : null;
  },
  setItem: (name, value) => {
    _pendingWrites.set(name, JSON.parse(value));
    if (_flushTimer) clearTimeout(_flushTimer);
    _flushTimer = setTimeout(_flushWrites, AUTOSAVE_DEBOUNCE_MS);
  },
  removeItem: async (name) => {
    _pendingWrites.delete(name);
    await idb.del(name);
  },
};

// 關頁前盡力 flush，避免最後一批（debounce 視窗內的）變更遺失
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (_flushTimer) { clearTimeout(_flushTimer); _flushWrites(); }
  });
}

export const useNovelStore = create(
  persist(
    (set) => ({
      ...INITIAL,

      // UI transient state (not persisted)
      streamingMessage: null, // { speakerId, text }
      setStreamingMessage: (msg) => set({ streamingMessage: msg }),

      // 多本小說（transient，不寫進單本存檔）
      currentNovelId: null,
      setCurrentNovelId: (id) => set({ currentNovelId: id }),
      pendingQuickStart: false, // 新建小說後：AppInner 掛載時自動開 Quick Start
      setPendingQuickStart: (v) => set({ pendingQuickStart: v }),
      // 重設成一本乾淨的空白小說（新建小說用；保留當前 apiKey）
      resetToBlank: (title) => set((state) => {
        const act = mkAct({ title: '第一幕' });
        const scene = mkScene(act.actId, { title: '第一場' });
        act.scenes = [scene];
        return {
          novelTitle: title || '未命名小說',
          apiKey: state.apiKey,
          lorebook: [],
          characters: [],
          acts: [act],
          relationships: {},
          chapters: [],
          currentActId: act.actId,
          currentSceneId: scene.sceneId,
          personas: INITIAL.personas,
          brainstorm: { concept: '', outline: '', conflict: '', characters: '' },
          loreMode: 'rag',
        };
      }),

      // Helpers
      setApiKey: (v) => set({ apiKey: v }),
      setTitle: (v) => set({ novelTitle: v }),
      load: (data) => set((state) => ({ ...normalizeProject(data), apiKey: data.apiKey || state.apiKey })),
      updateBrainstorm: (changes) => set((state) => ({ brainstorm: { ...state.brainstorm, ...changes } })),

      // Acts
      addAct: () => set((state) => ({ acts: [...state.acts, mkAct({ title: `第 ${state.acts.length + 1} 幕` })] })),
      updateAct: (actId, changes) => set((state) => ({
        acts: state.acts.map(a => (a.actId === actId ? { ...a, ...changes } : a)),
      })),
      deleteAct: (actId) => set((state) => {
        const acts = state.acts.filter(a => a.actId !== actId);
        const first = acts.flatMap(a => a.scenes)[0];
        return { acts, currentActId: first?.actId ?? null, currentSceneId: first?.sceneId ?? null };
      }),
      reorderActs: (fromIdx, toIdx) => set((state) => {
        if (fromIdx === toIdx) return state;
        const acts = [...state.acts];
        const [moved] = acts.splice(fromIdx, 1);
        acts.splice(toIdx, 0, moved);
        return { acts };
      }),

      // Scenes
      addScene: (actId) => set((state) => {
        // 跨場景交接：新場景自動帶入該幕上一場的進度小抄當「前情提要」，往「寫完一本書」邁進
        const targetAct = state.acts.find(a => a.actId === actId);
        const prev = targetAct?.scenes?.[targetAct.scenes.length - 1];
        const incoming = prev?.handoffSummary?.trim() || '';
        const scene = mkScene(actId, incoming ? { incomingContext: incoming } : {});
        return {
          acts: state.acts.map(a => a.actId === actId ? { ...a, scenes: [...a.scenes, scene] } : a),
          currentActId: actId,
          currentSceneId: scene.sceneId,
        };
      }),
      // 章節進度小抄：壓縮本章稍早內容，存在場景 root（連續性 meta，不分草稿/正式稿）
      // coveredCount 若有帶入，記錄「壓到第幾條」，供自動壓縮 worker 判斷增量。
      setSceneHandoff: (sceneId, summary, coveredCount) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s =>
            s.sceneId === sceneId
              ? { ...s, handoffSummary: summary, ...(coveredCount != null ? { handoffCoveredCount: coveredCount } : {}) }
              : s,
          ),
        })),
      })),
      // 跨場景交接：把前一場的收尾寫進這一場的前情提要
      setSceneIncoming: (sceneId, text) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => s.sceneId === sceneId ? { ...s, incomingContext: text } : s),
        })),
      })),
      // 場景配圖（blob 存在 imageStore，這裡只存引用）
      addSceneImage: (sceneId, img) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => s.sceneId === sceneId
            ? { ...s, images: [...(s.images ?? []), img], coverImageId: s.coverImageId ?? img.id }
            : s),
        })),
      })),
      deleteSceneImage: (sceneId, imageId) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            const images = (s.images ?? []).filter(im => im.id !== imageId);
            return { ...s, images, coverImageId: s.coverImageId === imageId ? (images[0]?.id ?? null) : s.coverImageId };
          }),
        })),
      })),
      setSceneCover: (sceneId, imageId) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => s.sceneId === sceneId ? { ...s, coverImageId: imageId } : s),
        })),
      })),
      // 轉稿前備份既有散文（重生前快照，環形保留最近 5 份）
      addProseBackup: (sceneId, backup) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => s.sceneId === sceneId
            ? { ...s, proseBackups: [backup, ...(s.proseBackups ?? [])].slice(0, 5) }
            : s),
        })),
      })),
      updateScene: (sceneId, changes) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            if (!s.workingDraft?.enabled) return { ...s, ...changes };
            const draft = { ...s.workingDraft };
            const rootChanges = { ...changes };
            if (changes.setting !== undefined) { draft.setting = changes.setting; delete rootChanges.setting; }
            if (changes.plotGoal !== undefined) { draft.plotGoal = changes.plotGoal; delete rootChanges.plotGoal; }
            if (changes.presentCharacterIds !== undefined) { draft.presentCharacterIds = [...changes.presentCharacterIds]; delete rootChanges.presentCharacterIds; }
            if (changes.history !== undefined) { draft.history = [...changes.history]; delete rootChanges.history; }
            if (changes.proseOutput !== undefined) { draft.proseOutput = changes.proseOutput; delete rootChanges.proseOutput; }
            return { ...s, ...rootChanges, workingDraft: draft };
          }),
        }))
      })),
      deleteScene: (sceneId) => set((state) => {
        const acts = state.acts.map(a => ({ ...a, scenes: a.scenes.filter(s => s.sceneId !== sceneId) }));
        const allScenes = acts.flatMap(a => a.scenes);
        const newId = state.currentSceneId === sceneId ? (allScenes[0]?.sceneId ?? null) : state.currentSceneId;
        return { acts, currentSceneId: newId };
      }),
      selectScene: (actId, sceneId) => set({ currentActId: actId, currentSceneId: sceneId }),
      reorderScenes: (actId, fromIdx, toIdx) => set((state) => {
        if (fromIdx === toIdx) return state;
        return {
          acts: state.acts.map(a => {
            if (a.actId !== actId) return a;
            const scenes = [...a.scenes];
            const [moved] = scenes.splice(fromIdx, 1);
            scenes.splice(toIdx, 0, moved);
            return { ...a, scenes };
          })
        };
      }),
      moveSceneToAct: (sceneId, toActId, toIdx) => set((state) => {
        let movedScene = null;
        const actsWithoutScene = state.acts.map(a => {
          const idx = a.scenes.findIndex(s => s.sceneId === sceneId);
          if (idx !== -1) {
            movedScene = a.scenes[idx];
            return { ...a, scenes: a.scenes.filter(s => s.sceneId !== sceneId) };
          }
          return a;
        });
        
        if (!movedScene) return state;
        movedScene = { ...movedScene, actId: toActId };

        const nextActs = actsWithoutScene.map(a => {
          if (a.actId === toActId) {
            const scenes = [...a.scenes];
            const insertIdx = toIdx !== undefined ? Math.min(toIdx, scenes.length) : scenes.length;
            scenes.splice(insertIdx, 0, movedScene);
            return { ...a, scenes };
          }
          return a;
        });
        return { acts: nextActs };
      }),

      // Scene versions & working draft
      saveSceneVersion: (sceneId, name, note) => set((state) => {
        const ts = new Date().toISOString();
        const versionId = genId();
        return {
          acts: state.acts.map(a => ({
            ...a,
            scenes: a.scenes.map(s => {
              if (s.sceneId !== sceneId) return s;
              const runtime = getRuntimeScene(s);
              const verNo = (s.versions?.length ?? 0) + 1;
              const version = {
                id: versionId,
                name: name || `${s.title} V${verNo}`,
                note: note || '',
                savedAt: ts,
                snapshot: {
                  setting: runtime.setting,
                  plotGoal: runtime.plotGoal,
                  presentCharacterIds: [...runtime.presentCharacterIds],
                  history: [...runtime.history],
                  proseOutput: runtime.proseOutput || '',
                },
              };
              return { ...s, versions: [...(s.versions ?? []), version], currentVersionId: versionId };
            }),
          }))
        };
      }),
      loadSceneVersion: (sceneId, versionId) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            const ver = (s.versions ?? []).find(v => v.id === versionId);
            if (!ver) return s;
            if (s.workingDraft?.enabled) {
              return {
                ...s,
                workingDraft: {
                  ...s.workingDraft,
                  setting: ver.snapshot.setting,
                  plotGoal: ver.snapshot.plotGoal,
                  presentCharacterIds: [...(ver.snapshot.presentCharacterIds ?? [])],
                  history: [...(ver.snapshot.history ?? [])],
                  proseOutput: ver.snapshot.proseOutput || '',
                },
                currentVersionId: versionId,
              };
            }
            return {
              ...s,
              setting: ver.snapshot.setting,
              plotGoal: ver.snapshot.plotGoal,
              presentCharacterIds: [...(ver.snapshot.presentCharacterIds ?? [])],
              history: [...(ver.snapshot.history ?? [])],
              proseOutput: ver.snapshot.proseOutput || '',
              currentVersionId: versionId,
            };
          }),
        }))
      })),
      setSceneCanonVersion: (sceneId, versionId) => set((state) => ({
        acts: state.acts.map(a => ({ ...a, scenes: a.scenes.map(s => s.sceneId === sceneId ? { ...s, canonVersionId: versionId } : s) }))
      })),
      setSceneCanonLock: (sceneId, locked) => set((state) => ({
        acts: state.acts.map(a => ({ ...a, scenes: a.scenes.map(s => s.sceneId === sceneId ? { ...s, canonLocked: !!locked } : s) }))
      })),
      enableWorkingDraft: (sceneId) => set((state) => {
        const ts = new Date().toISOString();
        return {
          acts: state.acts.map(a => ({
            ...a,
            scenes: a.scenes.map(s => {
              if (s.sceneId !== sceneId) return s;
              const canon = (s.versions ?? []).find(v => v.id === s.canonVersionId);
              const source = canon?.snapshot ?? { setting: s.setting, plotGoal: s.plotGoal, presentCharacterIds: [...s.presentCharacterIds], history: [...s.history], proseOutput: s.proseOutput || '' };
              return {
                ...s,
                workingDraft: {
                  ...s.workingDraft, enabled: true, setting: source.setting, plotGoal: source.plotGoal,
                  presentCharacterIds: [...(source.presentCharacterIds ?? [])], history: [...(source.history ?? [])],
                  proseOutput: source.proseOutput || '', basedOnCanonVersionId: s.canonVersionId ?? null, lastSyncedAt: ts,
                },
              };
            }),
          }))
        };
      }),
      disableWorkingDraft: (sceneId) => set((state) => ({
        acts: state.acts.map(a => ({ ...a, scenes: a.scenes.map(s => s.sceneId === sceneId ? { ...s, workingDraft: { ...s.workingDraft, enabled: false } } : s) }))
      })),
      promoteWorkingToCanon: (sceneId) => set((state) => {
        const ts = new Date().toISOString();
        const versionId = genId();
        return {
          acts: state.acts.map(a => ({
            ...a,
            scenes: a.scenes.map(s => {
              if (s.sceneId !== sceneId || !s.workingDraft?.enabled) return s;
              const verNo = (s.versions?.length ?? 0) + 1;
              const snapshot = { setting: s.workingDraft.setting, plotGoal: s.workingDraft.plotGoal, presentCharacterIds: [...(s.workingDraft.presentCharacterIds ?? [])], history: [...(s.workingDraft.history ?? [])], proseOutput: s.workingDraft.proseOutput || '' };
              const version = { id: versionId, name: `${s.title} V${verNo} (Promoted)`, note: 'Promote Working -> Canon', savedAt: ts, snapshot };
              return {
                ...s, ...snapshot, versions: [...(s.versions ?? []), version], currentVersionId: versionId, canonVersionId: versionId,
                workingDraft: { ...s.workingDraft, basedOnCanonVersionId: versionId, lastSyncedAt: ts },
              };
            }),
          }))
        };
      }),
      resetWorkingFromCanon: (sceneId) => set((state) => {
        const ts = new Date().toISOString();
        return {
          acts: state.acts.map(a => ({
            ...a,
            scenes: a.scenes.map(s => {
              if (s.sceneId !== sceneId || !s.workingDraft?.enabled) return s;
              const canon = (s.versions ?? []).find(v => v.id === s.canonVersionId);
              const source = canon?.snapshot ?? { setting: s.setting, plotGoal: s.plotGoal, presentCharacterIds: [...s.presentCharacterIds], history: [...s.history], proseOutput: s.proseOutput || '' };
              return { ...s, workingDraft: { ...s.workingDraft, ...source, basedOnCanonVersionId: s.canonVersionId ?? null, lastSyncedAt: ts } };
            }),
          }))
        }
      }),
      forkScene: (sceneId, upToIndex) => set((state) => {
        const src = state.acts.flatMap(a => a.scenes).find(s => s.sceneId === sceneId);
        if (!src) return state;
        const forked = mkScene(src.actId, {
          title: src.title + '（分支）', setting: src.setting, plotGoal: src.plotGoal, presentCharacterIds: [...src.presentCharacterIds],
          history: upToIndex >= 0 ? src.history.slice(0, upToIndex + 1) : [...src.history],
          versions: [], currentVersionId: null, parentSceneId: src.sceneId, parentVersionId: src.currentVersionId ?? src.canonVersionId ?? null,
        });
        return { acts: state.acts.map(a => a.actId === src.actId ? { ...a, scenes: [...a.scenes, forked] } : a), currentActId: src.actId, currentSceneId: forked.sceneId };
      }),
      forkSceneFromVersion: (sceneId, versionId, title) => set((state) => {
        const src = state.acts.flatMap(a => a.scenes).find(s => s.sceneId === sceneId);
        if (!src) return state;
        const ver = (src.versions ?? []).find(v => v.id === versionId);
        if (!ver) return state;
        const forked = mkScene(src.actId, {
          title: title || `${src.title}（${ver.name} 分支）`, setting: ver.snapshot.setting, plotGoal: ver.snapshot.plotGoal,
          presentCharacterIds: [...(ver.snapshot.presentCharacterIds ?? [])], history: [...(ver.snapshot.history ?? [])], proseOutput: ver.snapshot.proseOutput || '',
          versions: [], currentVersionId: null, parentSceneId: src.sceneId, parentVersionId: versionId,
        });
        return { acts: state.acts.map(a => a.actId === src.actId ? { ...a, scenes: [...a.scenes, forked] } : a), currentActId: src.actId, currentSceneId: forked.sceneId };
      }),

      // Characters
      addChar: () => set((state) => ({ characters: [...state.characters, mkChar()] })),
      updateChar: (id, changes) => set((state) => ({ characters: state.characters.map(c => c.id === id ? { ...c, ...changes } : c) })),
      // 追加遭遇事件（不覆蓋既有，維持角色卡「經歷日誌」）
      appendCharEvent: (id, event) => set((state) => ({
        characters: state.characters.map(c => c.id === id
          ? { ...c, encounteredEvents: [...(c.encounteredEvents ?? []), event] }
          : c),
      })),
      // 追加性格細微漂移（corePersonality 永不動）
      appendCharDrift: (id, drift) => set((state) => ({
        characters: state.characters.map(c => c.id === id
          ? { ...c, personalityDrift: [...(c.personalityDrift ?? []), drift] }
          : c),
      })),
      // 角色配圖（blob 存 imageStore）
      addCharImage: (id, img) => set((state) => ({
        characters: state.characters.map(c => c.id === id
          ? { ...c, images: [...(c.images ?? []), img], portraitId: c.portraitId ?? img.id }
          : c),
      })),
      deleteCharImage: (id, imageId) => set((state) => ({
        characters: state.characters.map(c => {
          if (c.id !== id) return c;
          const images = (c.images ?? []).filter(im => im.id !== imageId);
          return { ...c, images, portraitId: c.portraitId === imageId ? (images[0]?.id ?? null) : c.portraitId };
        }),
      })),
      setCharPortrait: (id, imageId) => set((state) => ({
        characters: state.characters.map(c => c.id === id ? { ...c, portraitId: imageId } : c),
      })),
      // 自動反思進度標記：記錄某場景上次反思時的可見對話數
      setCharReflectMark: (id, sceneId, count) => set((state) => ({
        characters: state.characters.map(c => c.id === id
          ? { ...c, reflectMarks: { ...(c.reflectMarks ?? {}), [sceneId]: count } }
          : c),
      })),
      deleteChar: (id) => set((state) => ({
        characters: state.characters.filter(c => c.id !== id),
        acts: state.acts.map(a => ({ ...a, scenes: a.scenes.map(s => ({ ...s, presentCharacterIds: s.presentCharacterIds.filter(pid => pid !== id) })) })),
      })),

      // Messages & History
      addMsg: (sceneId, message) => set((state) => {
        const rawSceneData = state.acts.flatMap(a => a.scenes).find(s => s.sceneId === sceneId);
        const sceneData = getRuntimeScene(rawSceneData);
        const actData = state.acts.find(a => a.actId === sceneData?.actId);
        let chars = state.characters;
        if (sceneData) {
          const entry = { speakerName: message.speakerName, text: message.text, isNarrator: !!message.isNarrator };
          const aud = Array.isArray(message.audience) ? message.audience : null;
          chars = state.characters.map(char => {
            if (!sceneData.presentCharacterIds.includes(char.id)) return char;
            // 單一視角：若這則有指定聽眾，非聽眾且非發話者的角色「聽不到」→ 不寫入其長期記憶，
            // 否則旁白的私密事件會跨場景永久外洩給所有在場角色。
            if (aud && message.speakerId !== char.id && !aud.includes(char.id)) return char;
            const existing = char.personalMemory.find(m => m.sceneId === sceneId);
            if (existing) {
              return { ...char, personalMemory: char.personalMemory.map(m => m.sceneId === sceneId ? { ...m, entries: [...m.entries, entry] } : m) };
            }
            return { ...char, personalMemory: [...char.personalMemory, { sceneId, sceneTitle: sceneData.title, actId: actData?.actId, actTitle: actData?.title, entries: [entry] }] };
          });
        }
        return {
          characters: chars,
          acts: state.acts.map(a => ({
            ...a,
            scenes: a.scenes.map(s => {
              if (s.sceneId !== sceneId) return s;
              if (s.workingDraft?.enabled) return { ...s, workingDraft: { ...s.workingDraft, history: [...(s.workingDraft.history ?? []), message] } };
              return { ...s, history: [...s.history, message] };
            }),
          }))
        };
      }),

      // New: editable dialogue
      editMsg: (sceneId, messageId, newText) => set((state) => {
        // Step 1: Update scene history
        const nextActs = state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            const updateHist = h => h.map(m => m.id === messageId ? { ...m, text: newText } : m);
            if (s.workingDraft?.enabled) {
              return { ...s, workingDraft: { ...s.workingDraft, history: updateHist(s.workingDraft.history ?? []) }};
            }
            return { ...s, history: updateHist(s.history) };
          })
        }));

        // Step 2: Update personal memory (find old text and replace with new text by index/content or just last entries... wait!)
        // Since personalMemory array might just be unstructured entries pushed one by one, 
        // a perfect match replacement without IDs is tricky. We'll find the message in history first:
        const rawSceneData = state.acts.flatMap(a => a.scenes).find(s => s.sceneId === sceneId);
        const sceneData = getRuntimeScene(rawSceneData);
        const oldMessage = sceneData?.history.find(m => m.id === messageId);
        
        let chars = state.characters;
        if (oldMessage) {
          chars = state.characters.map(char => {
            const memory = char.personalMemory.find(m => m.sceneId === sceneId);
            if (!memory) return char;
            
            // Find the entry that matches the old message exactly, and update it
            const newEntries = memory.entries.map(e => {
              if (e.text === oldMessage.text && e.speakerName === oldMessage.speakerName) {
                return { ...e, text: newText };
              }
              return e;
            });
            return {
              ...char,
              personalMemory: char.personalMemory.map(m => m.sceneId === sceneId ? { ...m, entries: newEntries } : m)
            };
          });
        }

        return { acts: nextActs, characters: chars };
      }),

      clearHistory: (sceneId) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a, scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            if (s.workingDraft?.enabled) return { ...s, workingDraft: { ...s.workingDraft, history: [] } };
            return { ...s, history: [] };
          })
        }))
      })),

      // Lorebook
      addLorebook: () => set((state) => ({ lorebook: [...state.lorebook, { id: genId(), keyword: '', description: '' }] })),
      updateLorebook: (id, changes) => set((state) => ({ lorebook: state.lorebook.map(l => l.id === id ? { ...l, ...changes } : l) })),
      updateLorebookEmbedding: (id, embedding) => set((state) => ({ lorebook: state.lorebook.map(l => l.id === id ? { ...l, embedding } : l) })),
      deleteLorebook: (id) => set((state) => ({ lorebook: state.lorebook.filter(l => l.id !== id) })),
      setLoreMode: (v) => set({ loreMode: v }),

      // Personas
      addPersona: () => set((state) => ({ personas: [...(state.personas || []), { id: genId(), name: '新讀者', traits: '' }] })),
      updatePersona: (id, changes) => set((state) => ({ personas: (state.personas || []).map(p => p.id === id ? { ...p, ...changes } : p) })),
      deletePersona: (id) => set((state) => ({ personas: (state.personas || []).filter(p => p.id !== id) })),

      // Relationships
      updateRel: (key, changes) => set((state) => ({ relationships: { ...state.relationships, [key]: { ...(state.relationships[key] ?? { trust: 50, notes: '' }), ...changes } } })),

      // Prose
      setProse: (sceneId, prose) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a, scenes: a.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            if (s.workingDraft?.enabled) return { ...s, workingDraft: { ...s.workingDraft, proseOutput: prose } };
            return { ...s, proseOutput: prose };
          })
        }))
      })),

      // Chapters
      addChapter: () => set((state) => ({ chapters: [...(state.chapters ?? []), { id: genId(), title: `章節 ${state.chapters?.length + 1 || 1}`, sceneRefs: [] }] })),
      updateChapter: (id, changes) => set((state) => ({ chapters: (state.chapters ?? []).map(ch => ch.id === id ? { ...ch, ...changes } : ch) })),
      deleteChapter: (id) => set((state) => ({ chapters: (state.chapters ?? []).filter(ch => ch.id !== id) })),
      addSceneToChapter: (chapterId, actId, sceneId) => set((state) => ({
        chapters: (state.chapters ?? []).map(ch => {
          if (ch.id !== chapterId) return ch;
          if ((ch.sceneRefs ?? []).some(r => r.actId === actId && r.sceneId === sceneId)) return ch;
          return { ...ch, sceneRefs: [...(ch.sceneRefs ?? []), { actId, sceneId }] };
        })
      })),
      removeSceneFromChapter: (chapterId, sceneId) => set((state) => ({
        chapters: (state.chapters ?? []).map(ch => ch.id === chapterId ? { ...ch, sceneRefs: (ch.sceneRefs ?? []).filter(r => r.sceneId !== sceneId) } : ch)
      })),
      reorderChapters: (fromIdx, toIdx) => set((state) => {
        if (fromIdx === toIdx) return state;
        const chapters = [...(state.chapters ?? [])];
        if (fromIdx < 0 || toIdx < 0 || fromIdx >= chapters.length || toIdx >= chapters.length) return state;
        const [moved] = chapters.splice(fromIdx, 1);
        chapters.splice(toIdx, 0, moved);
        return { chapters };
      }),
      reorderSceneInChapter: (chapterId, fromIdx, toIdx) => set((state) => {
        if (fromIdx === toIdx) return state;
        return {
          chapters: (state.chapters ?? []).map(ch => {
            if (ch.id !== chapterId) return ch;
            const refs = [...(ch.sceneRefs ?? [])];
            if (fromIdx < 0 || toIdx < 0 || fromIdx >= refs.length || toIdx >= refs.length) return ch;
            const [m] = refs.splice(fromIdx, 1);
            refs.splice(toIdx, 0, m);
            return { ...ch, sceneRefs: refs };
          })
        };
      }),

      // Character memory summary
      updateMemSummary: (charId, sceneId, summary) => set((state) => ({
        characters: state.characters.map(c => c.id === charId ? { ...c, personalMemory: c.personalMemory.map(m => m.sceneId === sceneId ? { ...m, summary } : m) } : c)
      })),

    }),
    {
      name: 'novel_autosave_v3',
      // 多本小說：開機不自動載入；由選書畫面決定要 hydrate 哪一本（persist.setOptions + rehydrate）。
      skipHydration: true,
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => {
        // Exclude transient state from persistence
        const rest = { ...state };
        delete rest.streamingMessage;
        delete rest.currentNovelId;
        delete rest.pendingQuickStart;
        return rest;
      },
      // 舊存檔載入時集中補齊新欄位預設值（encounteredEvents / images / incomingContext 等），
      // 讓其餘程式碼可以假設欄位一定存在，不必散落 `?? []` 防禦。
      merge: (persisted, current) => {
        if (!persisted || typeof persisted !== 'object') return current;
        return { ...current, ...normalizeProject(persisted) };
      },
    }
  )
);

// We keep a lightweight facade so components don't immediately crash if they still use `useNovel()` context structure.
// Once migrated entirely, we can remove `context.jsx` altogether, or just use useNovelStore directly.
