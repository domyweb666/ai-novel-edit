import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import * as idb from 'idb-keyval';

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
  knownFacts: [],
  secretFacts: [],
  falseBeliefs: [],
  personalMemory: [],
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
    conflict: '',
  },
  loreMode: 'rag', // 'rag' (Vector, 省 token) or 'auto' (Full，全量注入)
};

function normalizeSceneShape(s) {
  const merged = {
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

function normalizeProject(data) {
  return {
    ...data,
    chapters: data.chapters ?? [],
    characters: (data.characters ?? []).map(c => ({
      knownFacts: [],
      secretFacts: [],
      falseBeliefs: [],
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

const idbStorage = {
  getItem: async (name) => {
    const value = await idb.get(name);
    return value ? JSON.stringify(value) : null;
  },
  setItem: async (name, value) => {
    await idb.set(name, JSON.parse(value));
  },
  removeItem: async (name) => {
    await idb.del(name);
  },
};

export const useNovelStore = create(
  persist(
    (set) => ({
      ...INITIAL,

      // UI transient state (not persisted)
      streamingMessage: null, // { speakerId, text }
      setStreamingMessage: (msg) => set({ streamingMessage: msg }),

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
        const scene = mkScene(actId);
        return {
          acts: state.acts.map(a => a.actId === actId ? { ...a, scenes: [...a.scenes, scene] } : a),
          currentActId: actId,
          currentSceneId: scene.sceneId,
        };
      }),
      // 章節進度小抄：壓縮本章稍早內容，存在場景 root（連續性 meta，不分草稿/正式稿）
      setSceneHandoff: (sceneId, summary) => set((state) => ({
        acts: state.acts.map(a => ({
          ...a,
          scenes: a.scenes.map(s =>
            s.sceneId === sceneId ? { ...s, handoffSummary: summary } : s,
          ),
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
          chars = state.characters.map(char => {
            if (!sceneData.presentCharacterIds.includes(char.id)) return char;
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
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => {
        // Exclude transient state from persistence
        const rest = { ...state };
        delete rest.streamingMessage;
        return rest;
      },
    }
  )
);

// We keep a lightweight facade so components don't immediately crash if they still use `useNovel()` context structure.
// Once migrated entirely, we can remove `context.jsx` altogether, or just use useNovelStore directly.
