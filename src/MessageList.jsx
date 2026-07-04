// ─────────────────────────────────────────────────────────────────────
// MessageList — 場景訊息列表（旁白 / 角色 / 串流指示 / 生成骨架），從
// SceneView 抽出並 memo 化：串流打字只重繪 StreamingIndicator，不再
// 帶著整個 SceneView（2000+ 行）一起重繪。編輯狀態也內聚在這裡。
// ─────────────────────────────────────────────────────────────────────
import React, { memo, useState } from 'react';
import { BookOpen, GitBranch, Play } from 'lucide-react';
import { useNovelStore } from './store';
import { getColor } from './colors';

// ── Render text: *action* → italic ───────────────────────────────────
function renderText(text) {
  return text.split(/(\*[^*\n]+\*)/).map((part, i) =>
    part.startsWith('*') && part.endsWith('*') ? (
      <em
        key={i}
        className="text-stone-500 dark:text-stone-500 not-italic text-[0.95em] leading-[1.75] font-normal"
      >
        {part.slice(1, -1)}
      </em>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** 單行內：敘述較淡、「」內對話加粗加深（依範本層級） */
function renderLineSegments(line) {
  const segments = String(line).split(/(「[\s\S]*?」)/g);
  return segments.map((segment, i) => {
    if (!segment) return null;
    const isDialogue = segment.startsWith('「') && segment.endsWith('」');
    const inner = renderText(segment);
    if (isDialogue) {
      return (
        <span key={i} className="font-semibold text-stone-900 dark:text-stone-50">
          {inner}
        </span>
      );
    }
    return (
      <span key={i} className="font-normal text-stone-600 dark:text-stone-400">
        {inner}
      </span>
    );
  });
}

function renderParagraphInline(para) {
  const lines = String(para).split('\n');
  return lines.map((line, li) => (
    <React.Fragment key={li}>
      {li > 0 ? <br /> : null}
      {renderLineSegments(line)}
    </React.Fragment>
  ));
}

/** 場景訊息正文：段落間距 + 對話／敘述對比 */
function renderStoryMessageBody(text) {
  if (!text?.trim()) return null;
  return text
    .split(/\n\s*\n/)
    .filter(p => p.trim())
    .map((para, pi) => (
      <p key={pi} className={`text-pretty leading-[1.88]${pi > 0 ? ' mt-6' : ''}`}>
        {renderParagraphInline(para)}
      </p>
    ));
}

/** 串流中的訊息：直接訂閱 store，打字機更新不外溢到父層 */
function StreamingIndicator({ characters }) {
  const streamingMessage = useNovelStore(s => s.streamingMessage);
  if (!streamingMessage) return null;
  const color = getColor(streamingMessage.speakerId, characters);
  return (
    <div className="group relative w-full min-w-0 max-w-full">
      <div className="mb-2.5 flex w-full min-w-0 items-start justify-between gap-3">
        <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${color.text}`}>
          {characters.find(c => c.id === streamingMessage.speakerId)?.name || ''}
        </span>
      </div>
      <div className="w-full min-w-0 break-words rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_9%,#ffffff)] px-8 py-7 text-[1.3125rem] leading-[1.88] tracking-[0.02em] text-stone-800 shadow-[0_4px_18px_rgba(6,78,59,0.07)] sm:text-[1.375rem] dark:border-white/10 dark:bg-[#1e293b] dark:text-stone-200 dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)]">
        {renderStoryMessageBody(streamingMessage.text)}
        <span className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-px animate-pulse bg-stone-500 align-middle dark:bg-stone-400" />
      </div>
    </div>
  );
}

/** 生成骨架（尚未開始串流時） */
function GeneratingSkeleton({ characters, generatingId }) {
  const streamingMessage = useNovelStore(s => s.streamingMessage);
  if (streamingMessage) return null;
  return (
    <div className="relative w-full min-w-0 max-w-full animate-appear">
      {generatingId && (
        <div className="mb-2.5 flex items-center gap-2">
          <div className={`h-7 w-7 rounded-full ${getColor(generatingId, characters).bg} opacity-60 animate-pulse`} />
          <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${getColor(generatingId, characters).text}`}>
            {characters.find(c => c.id === generatingId)?.name}
          </span>
        </div>
      )}
      <div className="space-y-2.5 rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_5%,#ffffff)] px-6 py-5 shadow-[0_4px_18px_rgba(6,78,59,0.07)] dark:border-white/10 dark:bg-[#1e293b] dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)]">
        <div className="h-3.5 w-4/5 rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" />
        <div className="h-3.5 w-full rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" style={{ animationDelay: '0.15s' }} />
        <div className="h-3.5 w-3/5 rounded-full bg-stone-200 dark:bg-stone-700 skeleton-shimmer" style={{ animationDelay: '0.3s' }} />
      </div>
    </div>
  );
}

const MessageList = memo(function MessageList({
  sceneId,
  history,
  characters,
  flaggedMsgs,
  onFork,
  generating,
  generatingId,
  endRef,
  onKickstart, // 有值＝場景就緒可一鍵開場（自動推演數輪）；undefined＝顯示設定提示
}) {
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');

  // 私密訊息的聽眾標籤（給對話泡泡顯示「只有 X 聽得到」）
  const audienceLabel = (msg) => {
    if (!msg.audience || !msg.audience.length) return null;
    const names = characters.filter(c => msg.audience.includes(c.id)).map(c => c.name.split(' ')[0]);
    return names.length ? `🔒 只有 ${names.join('、')} 聽得到` : '🔒 私密';
  };

  const saveEdit = (msgId) => {
    useNovelStore.getState().editMsg(sceneId, msgId, editDraft.trim());
    setEditingMsgId(null);
  };

  return (
    <div className="min-h-[12rem] space-y-12 px-1 py-6 pb-14 sm:space-y-14 sm:px-4 sm:pb-20">
      {(history ?? []).length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-stone-600 gap-4 select-none py-6">
          <BookOpen size={44} className="text-stone-700" />
          {onKickstart ? (
            <>
              <p className="text-center text-base leading-relaxed text-stone-600 dark:text-stone-400">
                角色已就位。
              </p>
              <button
                type="button"
                onClick={onKickstart}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-br from-emerald-700 to-emerald-900 px-8 py-3 text-base font-bold tracking-wide text-white shadow-xl shadow-emerald-900/25 transition-all hover:opacity-90 active:scale-95 dark:from-emerald-600 dark:to-emerald-800"
              >
                <Play size={16} /> 讓故事開始
              </button>
              <p className="text-center text-sm text-stone-400 dark:text-stone-500">
                會自動推演 3 輪；之後隨時按下方「繼續」推進，或輸入旁白轉動劇情
              </p>
            </>
          ) : (
            <p className="text-center text-base leading-relaxed text-stone-600 dark:text-stone-400">
              在上方設定好場景後，<br />點擊下方按鈕讓角色開始行動
            </p>
          )}
        </div>
      ) : (
        (history ?? []).map((msg, idx) => {
          if (msg.isNarrator) {
            return (
              <div
                key={msg.id}
                className="group my-10 flex w-full min-w-0 items-center gap-2 sm:gap-4 animate-appear"
                style={{ '--delay': `${Math.min(idx * 0.03, 0.3)}s` }}
              >
                <div className="relative flex min-w-0 flex-1 justify-center py-1">
                  <div
                    className="pointer-events-none absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-stone-200 dark:bg-stone-600/90"
                    aria-hidden
                  />
                  {editingMsgId === msg.id ? (
                    <div className="relative z-[1] flex w-full max-w-lg flex-col items-stretch gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-[0_4px_18px_rgba(15,23,42,0.08)] dark:border-stone-600 dark:bg-[#1a2332] dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)]">
                      <input
                        className="w-full rounded-xl border border-stone-200 bg-stone-50/80 px-4 py-2 text-center text-sm italic text-stone-700 outline-none focus:border-[#064e3b]/40 dark:border-stone-600 dark:bg-stone-900/40 dark:text-stone-200"
                        value={editDraft}
                        onChange={e => setEditDraft(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            saveEdit(msg.id);
                          } else if (e.key === 'Escape') setEditingMsgId(null);
                        }}
                        autoFocus
                      />
                      <div className="flex justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="text-sm text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p
                      onDoubleClick={() => {
                        setEditingMsgId(msg.id);
                        setEditDraft(msg.text);
                      }}
                      className="relative z-[1] mx-auto max-w-[min(36rem,calc(100%-1rem))] cursor-text rounded-full border border-stone-200/90 bg-white px-6 py-3 text-center text-[1.125rem] italic leading-[1.85] text-stone-600 shadow-[0_4px_16px_rgba(15,23,42,0.07)] transition-colors hover:bg-stone-50/90 sm:text-[1.1875rem] dark:border-stone-600/70 dark:bg-[#1e293b] dark:text-stone-300 dark:shadow-[0_4px_18px_rgba(0,0,0,0.35)] dark:hover:bg-[#243146]"
                      title="點擊兩下編輯"
                    >
                      {msg.text}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end justify-center gap-1 pr-0.5">
                  {audienceLabel(msg) && (
                    <span className="whitespace-nowrap rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600">{audienceLabel(msg)}</span>
                  )}
                  {editingMsgId !== msg.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditDraft(msg.text);
                      }}
                      className="whitespace-nowrap text-[13px] text-stone-400 opacity-80 transition-opacity hover:text-stone-600 group-hover:opacity-100 dark:text-stone-500 dark:hover:text-stone-300"
                    >
                      編輯
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onFork(idx)}
                    className="rounded-md p-1 text-stone-400 opacity-80 transition-all hover:bg-stone-100 hover:text-[#064e3b] group-hover:opacity-100 dark:hover:bg-white/5 dark:hover:text-[var(--ds-primary-fg)]"
                    title="從這裡建立分支"
                  >
                    <GitBranch size={14} />
                  </button>
                </div>
              </div>
            );
          }

          const color = getColor(msg.speakerId, characters);
          return (
            <div key={msg.id} className="group relative w-full min-w-0 max-w-full animate-appear" style={{ '--delay': `${Math.min(idx * 0.03, 0.3)}s` }}>
              <div className="mb-2.5 flex w-full items-start justify-between gap-3">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className={`text-[0.9375rem] font-semibold tracking-wide sm:text-base ${color.text}`}>
                    {msg.speakerName}
                  </span>
                  {audienceLabel(msg) && (
                    <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600">{audienceLabel(msg)}</span>
                  )}
                  {flaggedMsgs[msg.id] && (
                    <span className="shrink-0 cursor-help rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] text-red-600" title={flaggedMsgs[msg.id].join('；')}>⚠ 可能矛盾</span>
                  )}
                </span>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {editingMsgId !== msg.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditDraft(msg.text);
                      }}
                      className="text-[13px] text-stone-400 opacity-0 transition-opacity hover:text-stone-600 group-hover:opacity-100 dark:text-stone-500 dark:hover:text-stone-300"
                    >
                      編輯
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onFork(idx)}
                    className="rounded-md p-0.5 text-stone-400 opacity-0 transition-all hover:bg-stone-100 hover:text-[#064e3b] group-hover:opacity-100 dark:hover:bg-white/5 dark:hover:text-[var(--ds-primary-fg)]"
                    title="從這裡建立分支場景"
                  >
                    <GitBranch size={14} />
                  </button>
                </div>
              </div>
              {editingMsgId === msg.id ? (
                <div className="flex flex-col gap-2">
                  <textarea
                    className="min-h-[10rem] w-full resize-y rounded-2xl border-2 border-stone-200 bg-white px-7 py-6 text-[1.25rem] leading-[1.85] text-stone-800 outline-none transition-colors focus:border-[#064e3b]/45 sm:text-[1.3125rem] dark:border-stone-600 dark:bg-[#1e293b] dark:text-stone-100 dark:focus:border-[var(--ds-primary-fg)]/50"
                    value={editDraft}
                    onChange={e => setEditDraft(e.target.value)}
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(msg.id)}
                      className="rounded-xl bg-[#064e3b] px-3 py-1.5 text-sm font-semibold text-white transition-all hover:opacity-90 active:scale-[0.98] dark:bg-[var(--ds-primary-fg)] dark:text-black"
                    >
                      儲存修改
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingMsgId(null)}
                      className="rounded-xl px-3 py-1.5 text-sm text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-white/5"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onDoubleClick={() => {
                    setEditingMsgId(msg.id);
                    setEditDraft(msg.text);
                  }}
                  className="w-full min-w-0 cursor-text break-words rounded-2xl border border-[color-mix(in_srgb,#064e3b_18%,#d4d4d4)] bg-[color-mix(in_srgb,#064e3b_9%,#ffffff)] px-8 py-7 text-[1.3125rem] leading-[1.88] tracking-[0.02em] text-stone-800 shadow-[0_4px_18px_rgba(6,78,59,0.07)] transition-shadow hover:shadow-[0_6px_22px_rgba(6,78,59,0.1)] sm:text-[1.375rem] dark:border-white/10 dark:bg-[#1e293b] dark:text-stone-200 dark:shadow-[0_2px_16px_rgba(0,0,0,0.35)] dark:hover:shadow-[0_4px_22px_rgba(0,0,0,0.45)]"
                  title="點擊兩下編輯對話"
                >
                  {renderStoryMessageBody(msg.text)}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Streaming active message indicator（獨立訂閱 store，不驚動整個列表） */}
      <StreamingIndicator characters={characters} />

      {/* Generating skeleton indicator */}
      {generating && <GeneratingSkeleton characters={characters} generatingId={generatingId} />}
      <div ref={endRef} />
    </div>
  );
});

export default MessageList;
