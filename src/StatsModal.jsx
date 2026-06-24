import React, { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';
import { Modal } from './Modals';
import { useNovel } from './context';

function formatNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function StatsModal({ onClose }) {
  const { state } = useNovel();

  const stats = useMemo(() => {
    let sceneCount = 0;
    let dialogueTurns = 0;
    let dialogueChars = 0;
    let proseChars = 0;
    let versionCount = 0;

    state.acts.forEach(act => {
      act.scenes.forEach(scene => {
        sceneCount += 1;
        scene.history.forEach(msg => {
          dialogueTurns += 1;
          dialogueChars += (msg.text || '').length;
        });
        proseChars += (scene.proseOutput || '').length;
        versionCount += (scene.versions ?? []).length;
      });
    });

    const relKeys = Object.keys(state.relationships ?? {});
    const chapters = state.chapters ?? [];
    const chapterSceneSlots = chapters.reduce((acc, ch) => acc + (ch.sceneRefs ?? []).length, 0);

    return {
      sceneCount,
      actCount: state.acts.length,
      characterCount: state.characters.length,
      lorebookCount: state.lorebook.length,
      chapterCount: chapters.length,
      chapterSceneSlots,
      dialogueTurns,
      dialogueChars,
      proseChars,
      totalTextChars: dialogueChars + proseChars,
      relationshipPairs: relKeys.length,
      versionCount,
    };
  }, [state]);

  const rows = [
    { label: '幕（Act）', value: stats.actCount },
    { label: '場景', value: stats.sceneCount },
    { label: '章節', value: stats.chapterCount },
    { label: '章節內場景引用', value: stats.chapterSceneSlots },
    { label: '角色', value: stats.characterCount },
    { label: 'Lorebook 條目', value: stats.lorebookCount },
    { label: '關係配對', value: stats.relationshipPairs },
    { label: '場景版本快照', value: stats.versionCount },
    { label: '對話／旁白則數', value: stats.dialogueTurns },
    { label: '劇本文字量（字元）', value: formatNum(stats.dialogueChars) },
    { label: '散文稿文字量（字元）', value: formatNum(stats.proseChars) },
    { label: '劇本＋散文合計（字元）', value: formatNum(stats.totalTextChars) },
  ];

  return (
    <Modal title="專案統計" onClose={onClose}>
      <div className="flex items-start gap-3 text-sm text-stone-700">
        <div className="p-2 rounded-lg bg-stone-100 border border-stone-200 shrink-0">
          <BarChart3 size={22} className="text-[#064e3b] dark:text-[var(--ds-primary-fg)]" />
        </div>
        <p className="text-sm text-stone-500 leading-relaxed">
          數字依目前編輯器中的資料即時計算；長篇連載時可用來粗估篇幅與場景規模。
        </p>
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        {rows.map(r => (
          <div
            key={r.label}
            className="flex items-center justify-between gap-4 py-2 px-3 rounded-lg bg-stone-100/80 border border-stone-200"
          >
            <dt className="text-stone-500">{r.label}</dt>
            <dd className="text-stone-900 font-mono tabular-nums">{r.value}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
