import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, X, BookOpen, User, MessageSquare, ArrowRight, Library, ListOrdered, Zap, Network, Wand2, Sun, Download, FileText, Lightbulb, Columns3, GitBranch } from 'lucide-react';
import { useNovel } from './context';

function Highlight({ text, query }) {
  if (!query.trim()) return <span>{text}</span>;
  const esc = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!esc) return <span>{text}</span>;
  const re = new RegExp(`(${esc})`, 'gi');
  const parts = text.split(re);
  const isMatchPart = part => {
    try {
      return new RegExp(`^${esc}$`, 'i').test(part);
    } catch {
      return false;
    }
  };
  return (
    <span>
      {parts.map((part, i) =>
        isMatchPart(part)
          ? <mark key={i} className="rounded bg-[color-mix(in_srgb,var(--primary-to)_22%,transparent)] px-0.5 text-[var(--on-surface)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_28%,transparent)] dark:text-[var(--ds-text)]">{part}</mark>
          : <span key={i}>{part}</span>,
      )}
    </span>
  );
}

const TYPE_ICON = {
  scene:     <BookOpen size={12} className="shrink-0 text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]" />,
  chapter:   <ListOrdered size={12} className="shrink-0 text-[var(--secondary)] dark:text-[#94a3b8]" />,
  character: <User size={12} className="shrink-0 text-[var(--on-surface-variant)] dark:text-[#cbd5e1]" />,
  lorebook:  <Library size={12} className="shrink-0 text-[var(--tertiary)] dark:text-[#c4a59a]" />,
  dialogue:  <MessageSquare size={12} className="shrink-0 text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]" />,
  prose:     <BookOpen size={12} className="shrink-0 text-[var(--on-surface-variant)] dark:text-[#94a3b8]" />,
};
const TYPE_LABEL = {
  scene:     '場景',
  chapter:   '章節',
  character: '角色',
  lorebook:  'Lorebook',
  dialogue:  '對話',
  prose:     '散文',
};

const RESULT_GROUP_ORDER = ['scene', 'chapter', 'character', 'lorebook', 'dialogue', 'prose'];
const MAX_RESULTS = 60;

export function SearchModal({ onClose, onNavigate, onOpenLorebook, onOpenModal, onSetViewMode, onToggleTheme, onSaveJSON, onExportWord }) {
  const { state } = useNovel();
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const commands = [
    { id: 'characters', label: '角色管理', icon: <User size={14} />, group: '素材', action: () => { onOpenModal?.('characters'); onClose(); } },
    { id: 'lorebook', label: '世界觀設定', icon: <Library size={14} />, group: '素材', action: () => { onOpenModal?.('lorebook'); onClose(); } },
    { id: 'relationships', label: '人際關係矩陣', icon: <Network size={14} />, group: '素材', action: () => { onOpenModal?.('relationships'); onClose(); } },
    { id: 'brainstorm', label: '靈感腦暴', icon: <Lightbulb size={14} />, group: 'AI 工具', action: () => { onSetViewMode?.('brainstorm'); onClose(); } },
    { id: 'charcoach', label: '角色助手', icon: <User size={14} />, group: 'AI 工具', action: () => { onOpenModal?.('charcoach'); onClose(); } },
    { id: 'audience', label: '讀者模擬', icon: <MessageSquare size={14} />, group: 'AI 工具', action: () => { onOpenModal?.('audience'); onClose(); } },
    { id: 'autoopt', label: '自動優化', icon: <Wand2 size={14} />, group: 'AI 工具', action: () => { onOpenModal?.('autoopt'); onClose(); } },
    { id: 'chapters', label: '章節編排', icon: <ListOrdered size={14} />, group: '管理', action: () => { onOpenModal?.('chapters'); onClose(); } },
    { id: 'scene', label: '切換到寫作模式', icon: <BookOpen size={14} />, group: '檢視', action: () => { onSetViewMode?.('scene'); onClose(); } },
    { id: 'storyboard', label: '切換到看板模式', icon: <Columns3 size={14} />, group: '檢視', action: () => { onSetViewMode?.('storyboard'); onClose(); } },
    { id: 'theme', label: '切換深色 / 淺色主題', icon: <Sun size={14} />, group: '設定', action: () => { onToggleTheme?.(); onClose(); } },
    { id: 'save', label: '儲存專案 (JSON)', icon: <Download size={14} />, group: '匯出', action: () => { onSaveJSON?.(); onClose(); } },
    { id: 'export-word', label: '匯出 Word (即時存檔)', icon: <FileText size={14} />, group: '匯出', action: () => { onExportWord?.('current'); onClose(); } },
  ];

  const isCommandMode = query === '' || query.startsWith('>');

  const filteredCommands = useMemo(() => {
    if (query === '') return commands;
    if (query.startsWith('>')) {
      const cmdQuery = query.slice(1).trim().toLowerCase();
      if (!cmdQuery) return commands;
      return commands.filter(c => c.label.toLowerCase().includes(cmdQuery));
    }
    return [];
  }, [query]);

  const commandGroups = useMemo(() => {
    const g = {};
    filteredCommands.forEach(c => {
      if (!g[c.group]) g[c.group] = [];
      g[c.group].push(c);
    });
    return g;
  }, [filteredCommands]);

  const showCommandPalette = isCommandMode;
  const isSearchMode = !isCommandMode;

  const results = useMemo(() => {
    if (!isSearchMode) return [];
    const q = query.trim().toLowerCase();
    if (!q || q.length < 2) return [];

    const hits = [];

    state.characters.forEach(char => {
      const fields = [char.name, char.background, char.corePersonality, char.currentState, char.speakingStyle];
      let snippet = null;
      const matchField = fields.find(f => f && f.toLowerCase().includes(q));
      if (matchField) snippet = matchField.slice(0, 120);
      else {
        const facts = [...(char.knownFacts ?? []), ...(char.secretFacts ?? []), ...(char.falseBeliefs ?? [])];
        const hit = facts.find(f => String(f).toLowerCase().includes(q));
        if (hit) snippet = String(hit).slice(0, 120);
      }
      if (snippet) {
        hits.push({
          type: 'character',
          key: `char-${char.id}`,
          title: char.name,
          snippet,
          charId: char.id,
          sceneId: null,
          actId: null,
        });
      }
    });

    (state.chapters ?? []).forEach(ch => {
      if (!ch.title?.toLowerCase().includes(q)) return;
      const refs = ch.sceneRefs ?? [];
      const first = refs[0];
      hits.push({
        type: 'chapter',
        key: `chapter-${ch.id}`,
        title: ch.title,
        snippet: refs.length ? `含 ${refs.length} 個場景，點擊前往第一場` : '章節（尚無場景）',
        actId: first?.actId ?? null,
        sceneId: first?.sceneId ?? null,
      });
    });

    (state.lorebook ?? []).forEach(entry => {
      const blob = `${entry.keyword || ''} ${entry.description || ''}`.toLowerCase();
      if (!blob.includes(q)) return;
      hits.push({
        type: 'lorebook',
        key: `lore-${entry.id}`,
        title: entry.keyword || '（無關鍵字）',
        snippet: (entry.description || entry.keyword || '').slice(0, 120),
        actId: null,
        sceneId: null,
      });
    });

    state.acts.forEach(act => {
      act.scenes.forEach(scene => {
        const sceneMeta = [scene.title, scene.setting, scene.plotGoal].join(' ');
        if (sceneMeta.toLowerCase().includes(q)) {
          hits.push({
            type: 'scene',
            key: `scene-${scene.sceneId}`,
            title: scene.title,
            snippet: `${act.title} › ${scene.setting?.slice(0, 80) || scene.plotGoal?.slice(0, 80) || ''}`,
            actId: act.actId,
            sceneId: scene.sceneId,
          });
        }

        scene.history.forEach((msg, i) => {
          if (msg.text.toLowerCase().includes(q)) {
            const start = Math.max(0, msg.text.toLowerCase().indexOf(q) - 20);
            const snippet = (start > 0 ? '…' : '') + msg.text.slice(start, start + 120) + (msg.text.length > start + 120 ? '…' : '');
            hits.push({
              type: 'dialogue',
              key: `msg-${scene.sceneId}-${i}`,
              title: msg.isNarrator ? '【旁白】' : msg.speakerName,
              snippet,
              actId: act.actId,
              sceneId: scene.sceneId,
              context: `${act.title} › ${scene.title}`,
            });
          }
        });

        if (scene.proseOutput?.toLowerCase().includes(q)) {
          const idx = scene.proseOutput.toLowerCase().indexOf(q);
          const start = Math.max(0, idx - 20);
          const snippet = (start > 0 ? '…' : '') + scene.proseOutput.slice(start, start + 120) + '…';
          hits.push({
            type: 'prose',
            key: `prose-${scene.sceneId}`,
            title: `散文版：${scene.title}`,
            snippet,
            actId: act.actId,
            sceneId: scene.sceneId,
            context: `${act.title} › ${scene.title}`,
          });
        }
      });
    });

    return hits.slice(0, MAX_RESULTS);
  }, [query, state, isSearchMode]);

  const grouped = useMemo(() => {
    const g = {};
    results.forEach(r => {
      if (!g[r.type]) g[r.type] = [];
      g[r.type].push(r);
    });
    return g;
  }, [results]);

  const handleSelect = result => {
    if (result.type === 'lorebook' && onOpenLorebook) {
      onOpenLorebook();
      onClose();
      return;
    }
    if (result.sceneId && result.actId) {
      onNavigate(result.actId, result.sceneId);
    }
    onClose();
  };

  const canNavigate = result => result.sceneId && result.actId;

  const hasResults = results.length > 0;
  const showEmpty = isSearchMode && query.trim().length >= 2 && !hasResults;

  return (
    <div
      className="fixed inset-0 bg-stone-900/35 backdrop-blur-sm flex items-start justify-center z-50 pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl hb-card rounded-2xl flex flex-col overflow-hidden max-h-[70vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-stone-200">
          <Search size={18} className="text-stone-500 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜尋或輸入指令…"
            className="flex-1 bg-transparent text-stone-900 text-base focus:outline-none placeholder-stone-400"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="text-stone-400 hover:text-stone-700">
              <X size={16} />
            </button>
          )}
          <kbd className="text-[13px] text-stone-500 border border-stone-200 rounded px-1.5 py-0.5">Esc</kbd>
        </div>

        <div className="flex-1 overflow-y-auto">
          {showCommandPalette && (
            <div className="p-2">
              <div className="text-center text-[13px] text-stone-400 py-1.5 mb-1">
                輸入關鍵字搜尋，或選擇指令
              </div>
              {Object.entries(commandGroups).map(([group, cmds]) => (
                <div key={group} className="mb-3">
                  <div className="flex items-center gap-1.5 px-2 py-1 text-sm text-stone-500 uppercase tracking-wider">
                    {group}
                  </div>
                  {cmds.map(cmd => (
                    <button
                      type="button"
                      key={cmd.id}
                      onClick={cmd.action}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-stone-50/95 dark:hover:bg-white/5 text-left transition-colors group"
                    >
                      <span className="shrink-0 text-stone-400 dark:text-stone-500">{cmd.icon}</span>
                      <span className="flex-1 text-sm text-stone-900 dark:text-[var(--ds-text)]">{cmd.label}</span>
                      <span className="text-sm text-stone-400 dark:text-stone-500 bg-stone-100 dark:bg-white/5 rounded px-1.5 py-0.5">{cmd.group}</span>
                    </button>
                  ))}
                </div>
              ))}
              {filteredCommands.length === 0 && (
                <div className="text-center text-stone-500 py-8 text-sm">
                  找不到符合的指令
                </div>
              )}
            </div>
          )}

          {isSearchMode && query.trim().length === 1 && (
            <div className="text-center text-stone-600 py-12 text-sm">
              請輸入至少 2 個字
            </div>
          )}

          {showEmpty && (
            <div className="text-center text-stone-600 py-12 text-sm">
              找不到「{query}」的相關內容
            </div>
          )}

          {hasResults && (
            <div className="p-2">
              {RESULT_GROUP_ORDER.map(type => {
                const group = grouped[type];
                if (!group) return null;
                return (
                  <div key={type} className="mb-3">
                    <div className="flex items-center gap-1.5 px-2 py-1 text-sm text-stone-500 uppercase tracking-wider">
                      {TYPE_ICON[type]}
                      {TYPE_LABEL[type]} ({group.length})
                    </div>
                    {group.map(result => (
                      <button
                        type="button"
                        key={result.key}
                        onClick={() => handleSelect(result)}
                        className="w-full flex items-start gap-3 px-3 py-2 rounded-xl hover:bg-stone-50/95 text-left transition-colors group"
                      >
                        <div className="mt-0.5">{TYPE_ICON[result.type]}</div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-stone-900 font-medium truncate">
                            <Highlight text={result.title} query={query} />
                          </div>
                          {result.context && (
                            <div className="text-[13px] text-stone-500 mb-0.5">{result.context}</div>
                          )}
                          <div className="text-sm text-stone-500 leading-relaxed line-clamp-2">
                            <Highlight text={result.snippet} query={query} />
                          </div>
                        </div>
                        {(canNavigate(result) || (result.type === 'lorebook' && onOpenLorebook)) && (
                          <ArrowRight size={13} className="mt-0.5 shrink-0 text-[var(--on-surface-variant)] transition-colors group-hover:text-[var(--primary-to)] dark:group-hover:text-[var(--ds-primary-fg)]" />
                        )}
                      </button>
                    ))}
                  </div>
                );
              })}

              <div className="text-center text-[13px] text-stone-600 py-2">
                共 {results.length} 個結果
                {results.length === MAX_RESULTS ? `（已截斷至 ${MAX_RESULTS} 個）` : ''}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
