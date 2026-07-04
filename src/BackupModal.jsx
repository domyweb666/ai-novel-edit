import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, Clock, ShieldCheck } from 'lucide-react';
import { Modal } from './Modals';
import { listBackups, getPreImportBackup, pushBackup } from './backup';
import { dispatch } from './context';
import { toast } from './Toast';

function fmt(ts) {
  try { return new Date(ts).toLocaleString(); } catch { return ts; }
}

const LABELS = {
  auto: '自動', manual: '手動', 'pre-import': '匯入前', 'restore-safety': '還原前保險',
};

function countOf(data) {
  const acts = data?.acts ?? [];
  const scenes = acts.reduce((n, a) => n + (a.scenes?.length ?? 0), 0);
  const msgs = acts.reduce((n, a) => n + (a.scenes ?? []).reduce((m, s) => m + (s.history?.length ?? 0), 0), 0);
  return `${(data?.characters?.length ?? 0)} 角色 · ${scenes} 場景 · ${msgs} 則對話`;
}

function BackupRow({ entry, hint, onRestore }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/40 px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-stone-800 dark:text-stone-200">
          <Clock size={13} className="text-stone-400" />
          {fmt(entry.ts)}
          <span className="rounded-full bg-stone-200/70 dark:bg-stone-700/70 px-2 py-0.5 text-[11px] text-stone-600 dark:text-stone-300">
            {hint || LABELS[entry.label] || entry.label}
          </span>
        </div>
        <div className="mt-0.5 text-[13px] text-stone-500">{countOf(entry.data)}</div>
      </div>
      <button
        onClick={() => onRestore(entry)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400 transition-colors hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
      >
        <RotateCcw size={13} /> 還原
      </button>
    </div>
  );
}

export function BackupModal({ onClose }) {
  const [backups, setBackups] = useState([]);
  const [preImport, setPreImport] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    const [ring, pre] = await Promise.all([listBackups(), getPreImportBackup()]);
    setBackups(ring);
    setPreImport(pre);
    setLoading(false);
  };
  // 首次載入備份清單（非同步取資料，state 都在 await 之後才設）
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { refresh(); }, []);

  const restore = (entry) => {
    if (!entry?.data) return;
    if (!window.confirm(`還原到「${fmt(entry.ts)}」這份備份？\n目前的內容會被覆蓋（系統會先自動再備份一次現況以防萬一）。`)) return;
    pushBackup('restore-safety').catch(() => {});
    dispatch({ type: 'LOAD', data: entry.data });
    toast.success('已還原到所選備份。');
    onClose();
  };

  const manualBackup = async () => {
    await pushBackup('manual');
    toast.success('已手動建立一份備份。');
    refresh();
  };

  return (
    <Modal title="🛟 自動備份 / 還原" onClose={onClose} wide>
      <p className="mb-4 text-sm leading-relaxed text-stone-500">
        整本書只存在這台瀏覽器。系統每隔幾分鐘、以及每次匯入前，都會自動存一份備份在本機。
        誤刪、匯錯檔、清資料時可從這裡救回。想更保險，請定期用「儲存 JSON」匯出到硬碟。
      </p>

      <div className="mb-4 flex items-center justify-between">
        <span className="text-sm font-semibold text-stone-600 dark:text-stone-300">本機備份列表</span>
        <button
          onClick={manualBackup}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white/70 dark:bg-stone-800/60 px-3 py-1.5 text-sm text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-100 dark:hover:bg-stone-700"
        >
          <Save size={13} /> 立刻備份現況
        </button>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-stone-400">讀取中…</div>
      ) : (
        <div className="space-y-2.5">
          {preImport && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-amber-600">
                <ShieldCheck size={13} /> 上一次匯入前的現況
              </div>
              <BackupRow entry={preImport} hint="匯入前" onRestore={restore} />
            </div>
          )}
          {backups.length > 0 && (
            <div className="pt-1">
              <div className="mb-1.5 text-[13px] font-semibold uppercase tracking-wider text-stone-400">自動 / 手動備份</div>
              <div className="space-y-2.5">
                {backups.map((b, i) => <BackupRow key={i} entry={b} onRestore={restore} />)}
              </div>
            </div>
          )}
          {!preImport && backups.length === 0 && (
            <div className="rounded-xl border-2 border-dashed border-stone-200 dark:border-stone-800 py-10 text-center text-sm text-stone-400">
              尚無備份（開著 app 幾分鐘後會自動產生第一份）
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
