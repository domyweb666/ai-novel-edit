import React, { useState } from 'react';
import {
  X, Plus, Trash2, Copy, Check, Loader, BookOpen,
  Save, Brain, User, Eye, EyeOff, Image as ImageIcon, Crown, Download, Sparkles,
} from 'lucide-react';
import { useNovel } from './context';
import { useNovelStore } from './store';
import { callLLM, callLLMStream, PLANNING_MODEL, WRITING_MODEL, isClaudeReady, buildEnglishImagePrompt, generateImagenImage } from './api';
import { buildProsePrompts, buildProseChunkPrompts, buildCharImageContextZh } from './prompts';
import { PROSE_CHUNK_THRESHOLD, PROSE_CHUNK_SIZE } from './constants';
import { putImage, getImageURL, deleteImage } from './imageStore';
import ImageThumb from './ImageThumb';
import { PALETTE, getColor } from './colors';
import RichTextEditor from './RichTextEditor';
import { toast } from './Toast';

// ── Generic Modal Wrapper ─────────────────────────────────────────────
export function Modal({ title, onClose, children, wide = false }) {
  return (
    <div
      className="fixed inset-0 bg-stone-900/30 backdrop-blur-[2px] flex items-center justify-center z-50 p-4 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        className={`hb-card flex flex-col max-h-[92vh] animate-modal-in ${wide ? 'w-full max-w-3xl' : 'w-full max-w-lg'}`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between rounded-t-2xl border-b border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-6 py-4">
          <h2 className="text-base font-semibold tracking-tight text-[var(--on-surface)]">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto rounded-b-2xl bg-[var(--surface)] p-6">{children}</div>
      </div>
    </div>
  );
}

// ── Lorebook Modal ────────────────────────────────────────────────────
export function LorebookModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { lorebook } = state;

  return (
    <Modal title="📖 世界觀設定集 (Lorebook)" onClose={onClose} wide>
      <p className="text-sm text-stone-500 mb-5 leading-relaxed">
        設定關鍵詞後，當角色對話場景中出現相關詞彙，系統會自動將對應描述注入 AI 的提示詞中，
        讓角色能自然地談論這個世界的專有名詞而不產生矛盾。
      </p>

      <div className="space-y-3">
        {lorebook.map(entry => (
          <div key={entry.id} className="flex gap-2.5 items-start bg-stone-100/90 rounded-xl p-3 border border-stone-200/60">
            <div className="shrink-0 pt-1">
              <BookOpen size={13} className="text-stone-500" />
            </div>
            <input
              value={entry.keyword}
              onChange={e => dispatch({ type: 'UPDATE_LOREBOOK', id: entry.id, changes: { keyword: e.target.value } })}
              placeholder="觸發關鍵詞"
              className="w-28 shrink-0 bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-sm text-stone-800 focus:outline-none focus:border-[#064e3b]/50 focus:ring-2 focus:ring-[#064e3b]/15 transition-colors"
            />
            <textarea
              value={entry.description}
              onChange={e => dispatch({ type: 'UPDATE_LOREBOOK', id: entry.id, changes: { description: e.target.value } })}
              placeholder="當此關鍵詞出現時，自動注入此背景設定…"
              className="flex-1 bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-sm text-stone-700 focus:outline-none focus:border-[#064e3b]/50 focus:ring-2 focus:ring-[#064e3b]/15 resize-none transition-colors"
              rows={2}
            />
            <button
              onClick={() => dispatch({ type: 'DELETE_LOREBOOK', id: entry.id })}
              className="text-stone-600 hover:text-red-400 transition-colors mt-1 shrink-0"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}

        {lorebook.length === 0 && (
          <div className="text-center text-stone-600 text-sm py-8 border-2 border-dashed border-stone-200 rounded-xl">
            尚無條目
          </div>
        )}
      </div>

      <button
        onClick={() => dispatch({ type: 'ADD_LOREBOOK' })}
        className="mt-4 w-full py-2.5 border-2 border-dashed border-stone-200 hover:border-stone-400 text-stone-500 hover:text-stone-700 rounded-xl text-sm flex items-center justify-center gap-2 transition-colors"
      >
        <Plus size={14} /> 新增詞條
      </button>
    </Modal>
  );
}

// ── Relationship Modal ────────────────────────────────────────────────
export function RelationshipModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { characters, relationships } = state;

  const pairs = [];
  for (let i = 0; i < characters.length; i++) {
    for (let j = i + 1; j < characters.length; j++) {
      pairs.push([characters[i], characters[j]]);
    }
  }

  const getKey = (a, b) => [a.id, b.id].sort().join('|');
  const getRel = (a, b) => relationships[getKey(a, b)] ?? { trust: 50, notes: '' };
  const setRel = (a, b, changes) =>
    dispatch({ type: 'UPDATE_REL', key: getKey(a, b), changes });

  return (
    <Modal title="🕸 人際關係矩陣" onClose={onClose} wide>
      <p className="text-sm text-stone-500 mb-5 leading-relaxed">
        設定角色間的信任度與關係備註。這些資訊會注入到 AI 的提示詞中，影響角色說話時的語氣與態度。
      </p>

      <div className="space-y-3">
        {pairs.map(([a, b]) => {
          const rel = getRel(a, b);
          const t = rel.trust ?? 50;
          const colorA = getColor(a.id, characters);
          const colorB = getColor(b.id, characters);
          const trustColor = t >= 70 ? 'text-emerald-400' : t >= 40 ? 'text-amber-400' : 'text-red-400';
          const trustLabel = t >= 80 ? '非常信任' : t >= 60 ? '有些信任' : t >= 40 ? '態度中立' : t >= 20 ? '有些懷疑' : '極度不信任';

          return (
            <div key={getKey(a, b)} className="bg-stone-100/90 rounded-xl p-4 border border-stone-200/60">
              <div className="flex items-center gap-2 mb-3">
                <div className={`w-2.5 h-2.5 rounded-full ${colorA.dot}`} />
                <span className="text-stone-900 font-medium text-sm">{a.name.split(' ')[0]}</span>
                <span className="text-stone-500">⟷</span>
                <div className={`w-2.5 h-2.5 rounded-full ${colorB.dot}`} />
                <span className="text-stone-900 font-medium text-sm">{b.name.split(' ')[0]}</span>
                <div className="ml-auto flex items-center gap-2">
                  <span className={`font-bold text-sm tabular-nums ${trustColor}`}>{t}</span>
                  <span className={`text-sm ${trustColor}`}>{trustLabel}</span>
                </div>
              </div>

              <input
                type="range" min={0} max={100} value={t}
                onChange={e => setRel(a, b, { trust: +e.target.value })}
                className="w-full accent-emerald-700 mb-1"
              />
              <div className="flex justify-between text-sm text-stone-600 mb-3">
                <span>極度不信任 (0)</span>
                <span>中立 (50)</span>
                <span>非常信任 (100)</span>
              </div>

              <input
                value={rel.notes ?? ''}
                onChange={e => setRel(a, b, { notes: e.target.value })}
                placeholder="關係備註（例如：因舊案有舊怨，表面上維持禮貌）"
                className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-sm text-stone-700 focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
          );
        })}
        {pairs.length === 0 && (
          <p className="text-center text-stone-600 text-sm py-8">至少需要兩個角色才能設定關係</p>
        )}
      </div>
    </Modal>
  );
}

// ── Character Modal (full editor) ─────────────────────────────────────
export function CharacterModal({ charId, onClose }) {
  const { state, dispatch } = useNovel();
  const char = state.characters.find(c => c.id === charId);
  const [showMemory, setShowMemory] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);

  if (!char) return null;

  const apiKey = state.apiKey || '';
  const images = char.images ?? [];
  const events = char.encounteredEvents ?? [];
  const drift = char.personalityDrift ?? [];
  const evText = (e) => (typeof e === 'string' ? e : e?.text || e?.note || '');

  const genCharImage = async () => {
    const key = apiKey.trim();
    if (!key) { toast.warn('請先在頂欄設定 Gemini API Key（生圖需要）'); return; }
    setImgBusy(true);
    try {
      const en = await buildEnglishImagePrompt('character', buildCharImageContextZh(char));
      const dataUrl = await generateImagenImage(key, en, { aspectRatio: '3:4' });
      const id = await putImage(dataUrl);
      useNovelStore.getState().addCharImage(char.id, { id, kind: 'character', promptEn: en, createdAt: Date.now() });
      toast.success('角色圖已生成並保存');
    } catch (e) {
      toast.error('生圖失敗：' + e.message);
    } finally {
      setImgBusy(false);
    }
  };
  const removeCharImage = async (id) => {
    if (!window.confirm('刪除這張角色圖？')) return;
    useNovelStore.getState().deleteCharImage(char.id, id);
    try { await deleteImage(id); } catch { /* ignore */ }
  };
  const downloadCharImage = async (id) => {
    const url = await getImageURL(id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url; a.download = `char-${char.name}-${Date.now()}.png`; a.click();
  };

  const upd = (field, value) =>
    dispatch({ type: 'UPDATE_CHAR', id: charId, changes: { [field]: value } });
  const updList = (field, value) =>
    dispatch({
      type: 'UPDATE_CHAR',
      id: charId,
      changes: {
        [field]: value
          .split('\n')
          .map(x => x.trim())
          .filter(Boolean),
      },
    });

  const fields = [
    { field: 'name',            label: '角色名稱',                    rows: 0 },
    { field: 'background',      label: '角色背景（過去、職業、秘密）',  rows: 3 },
    { field: 'corePersonality', label: '核心性格（不會改變的本質）',    rows: 2 },
    { field: 'mbti',            label: 'MBTI 人格類型（如 INTJ，可留空）', rows: 0 },
    { field: 'currentState',    label: '當前狀態（動態，隨劇情更新）',  rows: 2 },
    { field: 'speakingStyle',   label: '說話風格（口頭禪、習慣動作）',  rows: 2 },
  ];

  return (
    <Modal title={`✏️ 編輯角色：${char.name}`} onClose={onClose}>
      <div className="space-y-4">
        {fields.map(({ field, label, rows }) => (
          <div key={field}>
            <label className="block text-[13px] text-stone-500 mb-1 uppercase tracking-wider">{label}</label>
            {rows === 0 ? (
              <input
                value={char[field] ?? ''}
                onChange={e => upd(field, e.target.value)}
                className="w-full bg-stone-100 border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-800 focus:outline-none focus:border-[#064e3b]/50 focus:ring-2 focus:ring-[#064e3b]/15 transition-colors"
              />
            ) : (
              <textarea
                value={char[field] ?? ''}
                onChange={e => upd(field, e.target.value)}
                rows={rows}
                className="w-full bg-stone-100 border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed transition-colors"
              />
            )}
          </div>
        ))}

        <div>
          <label className="block text-[13px] text-stone-500 mb-1 uppercase tracking-wider">確定知道的事實（每行一條）</label>
          <textarea
            value={(char.knownFacts ?? []).join('\n')}
            onChange={e => updList('knownFacts', e.target.value)}
            rows={3}
            className="w-full bg-stone-100 border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed transition-colors"
          />
        </div>
        <div>
          <label className="block text-[13px] text-stone-500 mb-1 uppercase tracking-wider">隱藏秘密（每行一條）</label>
          <textarea
            value={(char.secretFacts ?? []).join('\n')}
            onChange={e => updList('secretFacts', e.target.value)}
            rows={3}
            className="w-full bg-stone-100 border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed transition-colors"
          />
        </div>
        <div>
          <label className="block text-[13px] text-stone-500 mb-1 uppercase tracking-wider">錯誤認知（每行一條）</label>
          <textarea
            value={(char.falseBeliefs ?? []).join('\n')}
            onChange={e => updList('falseBeliefs', e.target.value)}
            rows={3}
            className="w-full bg-stone-100 border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed transition-colors"
          />
        </div>

        {/* Personal Memory Viewer */}
        {char.personalMemory.length > 0 && (
          <div>
            <button
              onClick={() => setShowMemory(v => !v)}
              className="text-[13px] text-stone-500 hover:text-stone-800 flex items-center gap-1.5 mb-2 transition-colors"
            >
              {showMemory ? <EyeOff size={12} /> : <Eye size={12} />}
              個人記憶（{char.personalMemory.length} 個已參與場景）
            </button>
            {showMemory && (
              <div className="space-y-2 max-h-52 overflow-y-auto border border-stone-200/60 rounded-xl p-2">
                {char.personalMemory.map(m => (
                  <div key={m.sceneId} className="text-[13px] bg-stone-100/90 rounded-lg p-2.5 border border-stone-200/30">
                    <div className="text-stone-700 font-medium mb-1">
                      {m.actTitle} › {m.sceneTitle}
                    </div>
                    <div className="text-stone-500">{m.entries.length} 則記錄</div>
                    <div className="mt-1.5 space-y-0.5 max-h-24 overflow-y-auto">
                      {m.entries.slice(-5).map((e, i) => (
                        <div key={i} className="text-stone-500 truncate">
                          <span className="text-stone-500">{e.isNarrator ? '【旁白】' : `${e.speakerName}：`}</span>
                          {e.text.slice(0, 60)}{e.text.length > 60 ? '…' : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 角色圖 */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[13px] uppercase tracking-wider text-stone-500 inline-flex items-center gap-1.5">
              <ImageIcon size={13} /> 角色圖
            </label>
            <button
              onClick={genCharImage}
              disabled={imgBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 text-[13px] text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-40"
            >
              {imgBusy ? <Sparkles size={12} className="animate-spin" /> : <Sparkles size={12} />}
              AI 生成角色圖
            </button>
          </div>
          {images.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {images.map(im => (
                <div key={im.id} className="group relative">
                  <div className={`h-24 w-[4.5rem] overflow-hidden rounded-lg border-2 ${im.id === char.portraitId ? 'border-emerald-500' : 'border-stone-200 dark:border-stone-700'}`}>
                    <ImageThumb id={im.id} className="h-full w-full object-cover" />
                  </div>
                  <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 rounded-b-lg bg-black/50 py-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button type="button" title="設為主圖" onClick={() => useNovelStore.getState().setCharPortrait(char.id, im.id)} className="text-white/90 hover:text-emerald-300"><Crown size={12} /></button>
                    <button type="button" title="下載" onClick={() => downloadCharImage(im.id)} className="text-white/90 hover:text-sky-300"><Download size={12} /></button>
                    <button type="button" title="刪除" onClick={() => removeCharImage(im.id)} className="text-white/90 hover:text-red-300"><X size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-stone-400">尚無角色圖（需先設定 Gemini Key）。</p>
          )}
        </div>

        {/* 遭遇事件（追加式日誌，隨劇情累積） */}
        {events.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[13px] uppercase tracking-wider text-stone-500">遭遇事件（{events.length}）</label>
              <button
                onClick={() => window.confirm('清空這個角色的遭遇事件日誌？') && dispatch({ type: 'UPDATE_CHAR', id: charId, changes: { encounteredEvents: [] } })}
                className="text-[12px] text-stone-400 hover:text-red-500"
              >
                清空
              </button>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-stone-200/60 dark:border-stone-800 p-2">
              {[...events].reverse().map((e, i) => (
                <div key={i} className="text-[13px] text-stone-600 dark:text-stone-300">
                  <span className="text-stone-400">・{e?.sceneTitle ? `${e.sceneTitle}：` : ''}</span>{evText(e)}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 性格細微漂移（核心性格不變） */}
        {drift.length > 0 && (
          <div>
            <label className="mb-1.5 block text-[13px] uppercase tracking-wider text-stone-500">性格細微漂移（{drift.length}，核心性格不變）</label>
            <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-stone-200/60 dark:border-stone-800 p-2">
              {[...drift].reverse().map((d, i) => (
                <div key={i} className="text-[13px] text-amber-700 dark:text-amber-400">・{evText(d)}</div>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <button
            onClick={onClose}
            className="flex-1 py-2 bg-[#064e3b] hover:bg-[#065f46] text-[#f9fafb] rounded-xl font-medium text-sm transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <Save size={14} /> 儲存並關閉
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ── Characters Overview Panel ─────────────────────────────────────────
export function CharactersModal({ onClose, onEditChar }) {
  const { state, dispatch } = useNovel();
  const { characters } = state;
  const [quickName, setQuickName] = useState('');
  const [quickDesc, setQuickDesc] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);

  const QUICK_TEMPLATES = [
    { label: '偵探', name: '偵探', desc: '冷靜敏銳的刑偵人員，善於觀察細節' },
    { label: '反派', name: '反派', desc: '聰明但危險的對手，有自己的正義觀' },
    { label: '導師', name: '導師', desc: '見多識廣的引路人，話少但句句到位' },
  ];

  const handleQuickCreate = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    if (!quickDesc.trim()) { toast.warn('請先輸入人物構想（可以很模糊）'); return; }
    setQuickLoading(true);
    try {
      const systemPrompt = '你是一位人物創作專家。根據使用者一段（可能很模糊的）人物構想，推演出完整、立體的角色設定。\n輸出純 JSON（不含 markdown 或說明），格式：\n{"name":"若使用者沒給名字就取一個貼合的中文名；有給就原樣沿用","mbti":"推斷的 MBTI 四字母類型（如 INTJ）","background":"角色的過往／來歷／職業／關鍵秘密（3-4 句，要具體不空泛）","corePersonality":"核心性格與人格特質（2-3 句，需與 MBTI 相符）","currentState":"故事開場時的身心狀態（1 句）","speakingStyle":"說話方式、口頭禪、語氣習慣（1-2 句）","knownFacts":["他確定知道的事1","事2"],"secretFacts":["他知道但不會主動說的秘密1"],"falseBeliefs":["他誤以為是真的事1"]}';
      const userPrompt = `${quickName.trim() ? `名字：${quickName.trim()}\n` : ''}人物構想：${quickDesc.trim()}`;
      const raw = await callLLM(systemPrompt, userPrompt, PLANNING_MODEL);
      const jsonStr = raw.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const fields = JSON.parse(jsonStr);
      const finalName = quickName.trim() || (fields.name || '').trim() || '新角色';
      const finalMbti = (fields.mbti || '').trim();
      // ADD_CHAR is synchronous in Zustand — we can read the new ID immediately
      dispatch({ type: 'ADD_CHAR' });
      const chars = useNovelStore.getState().characters;
      const newCharId = chars[chars.length - 1].id;
      dispatch({
        type: 'UPDATE_CHAR',
        id: newCharId,
        changes: {
          name: finalName,
          mbti: finalMbti,
          background: fields.background || '',
          corePersonality: fields.corePersonality || '',
          currentState: fields.currentState || '',
          speakingStyle: fields.speakingStyle || '',
          knownFacts: Array.isArray(fields.knownFacts) ? fields.knownFacts : [],
          secretFacts: Array.isArray(fields.secretFacts) ? fields.secretFacts : [],
          falseBeliefs: Array.isArray(fields.falseBeliefs) ? fields.falseBeliefs : [],
        },
      });
      setQuickName('');
      setQuickDesc('');
      toast.success(`角色「${finalName}」已建立${finalMbti ? `（${finalMbti}）` : ''}`);
    } catch (e) {
      toast.error('AI 自動建立失敗：' + e.message);
    } finally {
      setQuickLoading(false);
    }
  };

  return (
    <Modal title="👤 角色管理" onClose={onClose} wide>
      {/* Quick Create Section */}
      <div className="mb-5 rounded-xl border-2 border-dashed border-emerald-300/60 bg-emerald-50/30 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Brain size={15} className="text-emerald-700" />
          <span className="text-sm font-semibold text-emerald-900">AI 推演角色（性格・過往・MBTI）</span>
        </div>
        <div className="space-y-2.5">
          <input
            value={quickName}
            onChange={e => setQuickName(e.target.value)}
            placeholder="角色名稱（可留空，讓 AI 取名）"
            className="w-full bg-white border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-800 focus:outline-none focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/15 transition-colors"
          />
          <textarea
            value={quickDesc}
            onChange={e => setQuickDesc(e.target.value)}
            placeholder="人物構想，模糊也行（例如：一個不信任任何人的夜行者，內心其實渴望被理解）"
            rows={2}
            className="w-full bg-white border border-stone-200 rounded-lg px-3 py-2 text-sm text-stone-700 focus:outline-none focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/15 resize-none transition-colors"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] text-stone-500">範本：</span>
            {QUICK_TEMPLATES.map(t => (
              <button
                key={t.label}
                onClick={() => { setQuickName(t.name); setQuickDesc(t.desc); }}
                className="px-2.5 py-1 bg-white border border-stone-200 hover:border-emerald-400 text-stone-600 hover:text-emerald-700 rounded-full text-[13px] transition-colors"
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={handleQuickCreate}
            disabled={quickLoading}
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-200 disabled:text-stone-400 text-white rounded-xl font-medium text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            {quickLoading
              ? <><Loader size={15} className="animate-spin" /> AI 生成中…</>
              : <><Brain size={15} /> AI 自動建立</>
            }
          </button>
        </div>
      </div>

      {/* Existing Characters List */}
      <div className="space-y-3">
        {characters.map((char) => {
          const color = getColor(char.id, characters);
          return (
            <div key={char.id} className="bg-stone-100/90 rounded-xl p-4 border border-stone-200/60">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`w-3 h-3 rounded-full shrink-0 ${color.dot}`} />
                  <span className="text-stone-900 font-semibold text-sm">{char.name}</span>
                  {char.mbti && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full shrink-0">{char.mbti}</span>
                  )}
                  {char.personalMemory.length > 0 && (
                    <span className="text-sm text-stone-500 bg-stone-100 px-1.5 py-0.5 rounded-full">
                      記憶 {char.personalMemory.length} 幕
                    </span>
                  )}
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    onClick={() => onEditChar(char.id)}
                    className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-lg text-sm transition-colors border border-stone-200"
                  >
                    編輯
                  </button>
                  <button
                    onClick={() => window.confirm(`刪除「${char.name}」？此操作無法復原。`) && dispatch({ type: 'DELETE_CHAR', id: char.id })}
                    className="px-2.5 py-1 bg-stone-100 hover:bg-red-50 text-stone-500 hover:text-red-600 rounded-lg text-sm transition-colors border border-stone-200"
                  >
                    刪除
                  </button>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                {char.currentState && (
                  <div>
                    <span className="text-stone-500">當前狀態：</span>
                    <span className="text-stone-700">{char.currentState}</span>
                  </div>
                )}
                {char.corePersonality && (
                  <div>
                    <span className="text-stone-500">性格：</span>
                    <span className="text-stone-700">{char.corePersonality.slice(0, 50)}{char.corePersonality.length > 50 ? '…' : ''}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {characters.length === 0 && (
          <div className="text-center text-stone-600 text-sm py-8">尚無角色</div>
        )}
      </div>

      <button
        onClick={() => dispatch({ type: 'ADD_CHAR' })}
        className="mt-4 w-full py-2.5 border-2 border-dashed border-stone-200 hover:border-stone-400 text-stone-500 hover:text-stone-700 rounded-xl text-sm flex items-center justify-center gap-2 transition-colors"
      >
        <Plus size={14} /> 新增空白角色
      </button>
    </Modal>
  );
}

// ── Prose Converter Modal ─────────────────────────────────────────────
export function ProseModal({ onClose }) {
  const { state, dispatch } = useNovel();
  const { acts, currentSceneId } = state;

  const currentScene = acts.flatMap(a => a.scenes).find(s => s.sceneId === currentSceneId);
  const currentAct = acts.find(a => a.actId === currentScene?.actId);

  const [style, setStyle] = useState('hardboiled');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [streamText, setStreamText] = useState(null); // 生成中的即時預覽
  const [progress, setProgress] = useState(null);      // { i, total } 長場景分段進度

  const prose = currentScene?.proseOutput ?? '';
  const backups = currentScene?.proseBackups ?? [];

  const chunkArray = (arr, size) => {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  };

  const generate = async () => {
    if (!isClaudeReady()) { toast.warn('Claude 後端未就緒：請先啟動後端並用 claude 登入'); return; }
    const history = currentScene?.history ?? [];
    if (!history.length) { toast.warn('場景尚無對話可轉化'); return; }

    // 重生前先把舊散文備份起來（換文風重跑不會直接蓋掉舊稿）
    if (prose.trim()) {
      useNovelStore.getState().addProseBackup(currentScene.sceneId, { ts: new Date().toISOString(), style, prose });
    }

    setLoading(true);
    setStreamText('');
    try {
      if (history.length <= PROSE_CHUNK_THRESHOLD) {
        // 一般場景：單次串流，邊生邊看，不會卡在轉圈
        const { system, user } = buildProsePrompts(currentScene, currentAct, style);
        let acc = '';
        for await (const chunk of callLLMStream(system, user, WRITING_MODEL)) {
          acc += chunk;
          setStreamText(acc);
        }
        dispatch({ type: 'SET_PROSE', sceneId: currentScene.sceneId, prose: acc.trim() });
      } else {
        // 長場景：分段轉稿，避免單次 token 爆掉；逐段承接
        const chunks = chunkArray(history, PROSE_CHUNK_SIZE);
        let full = '';
        for (let i = 0; i < chunks.length; i++) {
          setProgress({ i: i + 1, total: chunks.length });
          const prevTail = full.slice(-200);
          const { system, user } = buildProseChunkPrompts(currentScene, currentAct, style, chunks[i], { index: i + 1, total: chunks.length, prevTail });
          let seg = '';
          for await (const chunk of callLLMStream(system, user, WRITING_MODEL)) {
            seg += chunk;
            setStreamText(full + (full ? '\n\n' : '') + seg);
          }
          full += (full ? '\n\n' : '') + seg.trim();
        }
        dispatch({ type: 'SET_PROSE', sceneId: currentScene.sceneId, prose: full.trim() });
      }
    } catch (e) {
      toast.error('轉化失敗：' + e.message);
    } finally {
      setLoading(false);
      setStreamText(null);
      setProgress(null);
    }
  };

  const restoreBackup = (b) => {
    if (!window.confirm(`還原到這份散文備份（${new Date(b.ts).toLocaleString()}）？目前散文會先自動備份。`)) return;
    if (prose.trim()) {
      useNovelStore.getState().addProseBackup(currentScene.sceneId, { ts: new Date().toISOString(), style, prose });
    }
    dispatch({ type: 'SET_PROSE', sceneId: currentScene.sceneId, prose: b.prose });
    toast.success('已還原散文備份。');
  };

  const copy = async () => {
    await navigator.clipboard.writeText(prose);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const STYLES = [
    { id: 'hardboiled', label: '冷硬派',   desc: '簡練犀利、感官細節、反諷' },
    { id: 'literary',   label: '純文學',   desc: '意象豐富、詩意、哲思'     },
    { id: 'pov_first',  label: '第一人稱', desc: '主觀視角、內心獨白'       },
    { id: 'cinematic',  label: '電影鏡頭', desc: '視覺化場景、節奏緊湊'     },
  ];

  return (
    <Modal title="✍️ 劇本轉散文" onClose={onClose} wide>
      <p className="text-sm text-stone-500 mb-5 leading-relaxed">
        AI 會將當前場景的推演記錄，擴寫成帶有環境描寫、心理活動的小說文本。
      </p>

      {/* Style selector */}
      <div className="mb-4">
        <label className="text-[13px] text-stone-500 block mb-2 uppercase tracking-wider">選擇文風</label>
        <div className="grid grid-cols-2 gap-2">
          {STYLES.map(s => (
            <button
              key={s.id}
              onClick={() => setStyle(s.id)}
              className={`px-3 py-2.5 rounded-xl border text-left text-sm transition-all
                ${style === s.id
                  ? 'bg-[#064e3b] border-[#065f46] text-[#f9fafb] shadow-sm'
                  : 'bg-stone-100 border-stone-200 text-stone-700 hover:border-stone-400'
                }`}
            >
              <span className="font-medium">{s.label}</span>
              <span className="text-[13px] ml-2 opacity-60">{s.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={generate}
        disabled={loading}
        className="w-full py-2.5 bg-[#064e3b] hover:bg-[#065f46] disabled:bg-stone-200 disabled:text-stone-400 text-[#f9fafb] rounded-xl font-medium flex items-center justify-center gap-2 transition-colors mb-4 shadow-sm"
      >
        {loading
          ? <><Loader size={15} className="animate-spin" /> 生成中{progress ? `（第 ${progress.i}/${progress.total} 段）` : '…'}</>
          : (prose ? '✨ 重新生成小說文本' : '✨ 生成小說文本')}
      </button>

      {(currentScene?.history?.length ?? 0) > PROSE_CHUNK_THRESHOLD && !loading && (
        <p className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 px-3 py-2 text-[13px] text-amber-700 dark:text-amber-400">
          這場對話較長（{currentScene.history.length} 則），會自動分段轉稿並逐段承接，避免一次送太多內容出錯。
        </p>
      )}

      {/* 生成中的即時串流預覽 */}
      {loading && streamText !== null && (
        <div className="mb-4 max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/90 dark:bg-stone-900/40 p-4 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
          {streamText || '…'}
          <span className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-px animate-pulse bg-stone-400 align-middle" />
        </div>
      )}

      {prose && !loading && (
        <div className="relative">
          <div className="bg-stone-100/90 border border-stone-200 rounded-xl p-2 max-h-96 overflow-y-auto">
            <RichTextEditor
              value={prose}
              onChange={v => dispatch({ type: 'SET_PROSE', sceneId: currentScene.sceneId, prose: v })}
              minHeight="200px"
              placeholder="散文內容..."
            />
          </div>
          <button
            onClick={copy}
            className="absolute top-3 right-3 p-1.5 bg-stone-100 hover:bg-stone-200 rounded-lg text-stone-600 transition-colors border border-stone-200"
            title="複製文本"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
          </button>
        </div>
      )}

      {/* 散文備份（重生前自動快照）*/}
      {backups.length > 0 && !loading && (
        <div className="mt-4 border-t border-stone-200 dark:border-stone-800 pt-3">
          <div className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-stone-400">散文備份（重生前自動存的舊稿）</div>
          <div className="space-y-1.5">
            {backups.map((b, i) => (
              <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/30 px-3 py-1.5 text-[13px]">
                <span className="min-w-0 truncate text-stone-500">
                  {new Date(b.ts).toLocaleString()} · {(b.prose || '').replace(/<[^>]*>/g, '').slice(0, 40)}…
                </span>
                <button onClick={() => restoreBackup(b)} className="shrink-0 rounded-md border border-stone-200 dark:border-stone-700 px-2 py-0.5 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800">
                  還原
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
