// ─────────────────────────────────────────────────────────────────────
// VersionDock — 進階模式的「場景版本管理 / 草稿 / 版本比較 / AutoRun 儀表板」，
// 從 SceneView 抽出。版本選擇與 diff 狀態內聚在這裡。
// ─────────────────────────────────────────────────────────────────────
import React, { useState } from 'react';
import {
  Layers, Zap, Check, RotateCcw, X, Save, Crown, Workflow, Columns3,
} from 'lucide-react';
import { toast } from './Toast';

export default function VersionDock({ scene, rawScene, dispatch, autoMetrics }) {
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [diffA, setDiffA] = useState('');
  const [diffB, setDiffB] = useState('');
  const [showDiff, setShowDiff] = useState(false);

  const getVersion = (id) => (scene?.versions ?? []).find(v => v.id === id) ?? null;

  const buildHistoryLines = (history = []) =>
    history.map(m => (m.isNarrator ? `[事件] ${m.text}` : `${m.speakerName}：${m.text}`));

  const computeDiffSummary = () => {
    const a = getVersion(diffA);
    const b = getVersion(diffB);
    if (!a || !b) return null;

    const ah = a.snapshot.history ?? [];
    const bh = b.snapshot.history ?? [];
    const aLines = buildHistoryLines(ah);
    const bLines = buildHistoryLines(bh);
    const max = Math.max(aLines.length, bLines.length);
    let changed = 0;
    for (let i = 0; i < max; i++) {
      if ((aLines[i] ?? '') !== (bLines[i] ?? '')) changed++;
    }

    const aSet = new Set(aLines);
    const bSet = new Set(bLines);
    const added = bLines.filter(line => !aSet.has(line)).slice(0, 20);
    const removed = aLines.filter(line => !bSet.has(line)).slice(0, 20);

    const countBySpeaker = (history) => {
      const m = {};
      history.filter(x => !x.isNarrator).forEach(x => {
        m[x.speakerName] = (m[x.speakerName] || 0) + 1;
      });
      return m;
    };
    const ratioA = countBySpeaker(ah);
    const ratioB = countBySpeaker(bh);
    const speakers = [...new Set([...Object.keys(ratioA), ...Object.keys(ratioB)])];
    const ratioDiff = speakers.map(name => ({
      name,
      a: ratioA[name] || 0,
      b: ratioB[name] || 0,
      delta: (ratioB[name] || 0) - (ratioA[name] || 0),
    }));

    return {
      a,
      b,
      settingChanged: (a.snapshot.setting ?? '') !== (b.snapshot.setting ?? ''),
      goalChanged: (a.snapshot.plotGoal ?? '') !== (b.snapshot.plotGoal ?? ''),
      castChanged:
        JSON.stringify(a.snapshot.presentCharacterIds ?? []) !== JSON.stringify(b.snapshot.presentCharacterIds ?? []),
      aCount: ah.length,
      bCount: bh.length,
      changedLines: changed,
      aLast: aLines[aLines.length - 1] ?? '（無）',
      bLast: bLines[bLines.length - 1] ?? '（無）',
      added,
      removed,
      ratioDiff,
    };
  };

  const setCanonFromDiff = () => {
    const d = computeDiffSummary();
    if (!d) return;
    dispatch({ type: 'SET_SCENE_CANON_VERSION', sceneId: scene.sceneId, versionId: d.b.id });
    toast.success(`已將「${d.b.name}」設為此場景正式稿主線版本。`);
  };

  const saveSceneVersion = () => {
    if (!scene) return;
    const verNo = (scene.versions?.length ?? 0) + 1;
    const name = window.prompt('版本名稱（可留空自動命名）', `${scene.title} V${verNo}`) ?? '';
    const note = window.prompt('版本備註（可選）', '') ?? '';
    dispatch({ type: 'SAVE_SCENE_VERSION', sceneId: scene.sceneId, name: name.trim(), note: note.trim() });
  };

  const loadSceneVersion = () => {
    if (!scene || !selectedVersionId) return;
    if (scene.canonLocked) {
      toast.warn('此場景已啟用正式稿鎖定，請先解除鎖定後再載入版本。');
      return;
    }
    if (!window.confirm('載入版本會覆蓋目前場景內容，確定要繼續嗎？')) return;
    dispatch({ type: 'LOAD_SCENE_VERSION', sceneId: scene.sceneId, versionId: selectedVersionId });
  };

  const forkFromVersion = () => {
    if (!scene || !selectedVersionId) return;
    const ver = (scene.versions ?? []).find(v => v.id === selectedVersionId);
    if (!ver) return;
    dispatch({
      type: 'FORK_SCENE_FROM_VERSION',
      sceneId: scene.sceneId,
      versionId: selectedVersionId,
      title: `${scene.title}（${ver.name} 分支）`,
    });
  };

  const returnToCanon = () => {
    if (!scene?.canonVersionId) return;
    if (scene.canonLocked) {
      toast.warn('此場景已啟用正式稿鎖定，請先解除鎖定後再回到正式稿。');
      return;
    }
    if (!window.confirm('要回到正式稿主線版本嗎？目前未保存內容將被覆蓋。')) return;
    dispatch({
      type: 'LOAD_SCENE_VERSION',
      sceneId: scene.sceneId,
      versionId: scene.canonVersionId,
    });
  };

  const enableWorkingDraft = () => {
    if (!rawScene) return;
    dispatch({ type: 'ENABLE_WORKING_DRAFT', sceneId: rawScene.sceneId });
  };
  const disableWorkingDraft = () => {
    if (!rawScene) return;
    dispatch({ type: 'DISABLE_WORKING_DRAFT', sceneId: rawScene.sceneId });
  };
  const promoteWorkingToCanon = () => {
    if (!rawScene?.workingDraft?.enabled) return;
    if (!window.confirm('將草稿提升為正式稿主線？')) return;
    dispatch({ type: 'PROMOTE_WORKING_TO_CANON', sceneId: rawScene.sceneId });
  };
  const resetWorkingFromCanon = () => {
    if (!rawScene?.workingDraft?.enabled) return;
    if (!window.confirm('重置草稿為正式稿版本內容？')) return;
    dispatch({ type: 'RESET_WORKING_FROM_CANON', sceneId: rawScene.sceneId });
  };

  const forkFromCanon = () => {
    if (!scene?.canonVersionId) {
      toast.warn('此場景尚未設定 Canon 版本。');
      return;
    }
    const canonVer = getVersion(scene.canonVersionId);
    if (!canonVer) {
      toast.error('找不到 Canon 版本資料。');
      return;
    }
    const branchTitle = window.prompt(
      '分支場景名稱',
      `${scene.title}（${canonVer.name} 工作分支）`,
    ) ?? '';
    dispatch({
      type: 'FORK_SCENE_FROM_VERSION',
      sceneId: scene.sceneId,
      versionId: scene.canonVersionId,
      title: (branchTitle || `${scene.title}（${canonVer.name} 工作分支）`).trim(),
    });
  };

  return (
    <>
      <div className="h-px bg-stone-200/50 dark:bg-stone-800/50" />

      {/* Scene version controls */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-widest text-stone-400">
            <Layers size={12} className="text-emerald-500" />
            場景版本管理
          </span>
          <div className="flex items-center gap-2">
            {!rawScene?.workingDraft?.enabled ? (
              <button
                onClick={enableWorkingDraft}
                className="text-sm font-bold uppercase bg-stone-200/50 hover:bg-stone-200 text-stone-600 px-3 py-1 rounded-full transition-colors"
              >
                切換至草稿模式
              </button>
            ) : (
              <span className="flex items-center gap-1.5 text-sm font-bold uppercase text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 rounded-full border border-emerald-500/20">
                <Zap size={10} className="animate-pulse" />
                草稿編輯中
              </span>
            )}
          </div>
        </div>

        {rawScene?.workingDraft?.enabled && (
           <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={promoteWorkingToCanon}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all shadow-lg shadow-emerald-500/10"
            >
              <Check size={14} /> 套用至正式稿
            </button>
            <button
              onClick={resetWorkingFromCanon}
              className="flex items-center gap-1.5 bg-white/50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 hover:bg-white dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all"
            >
              <RotateCcw size={14} /> 重置為正式版
            </button>
            <button
              onClick={disableWorkingDraft}
              className="flex items-center gap-1.5 bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-500 px-4 py-2 rounded-xl text-sm font-bold uppercase tracking-wider transition-all"
            >
              <X size={14} /> 停用工作草稿
            </button>
          </div>
        )}
      </div>


      {autoMetrics.length > 0 && (
        <div className="space-y-1 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3 text-[13px] dark:bg-[color-mix(in_srgb,var(--surface-container-high)_70%,transparent)]">
          <div className="text-[var(--on-surface)]">AutoRun 評測儀表板（最近 {autoMetrics.length} 輪）</div>
          <div className="text-[var(--on-surface-variant)]">
            平均：推進 {Math.round(autoMetrics.reduce((a, b) => a + b.progression, 0) / autoMetrics.length)}｜
            對齊 {Math.round(autoMetrics.reduce((a, b) => a + b.goalAlign, 0) / autoMetrics.length)}｜
            去重複 {Math.round(autoMetrics.reduce((a, b) => a + b.repetition, 0) / autoMetrics.length)}｜
            角色一致 {Math.round(autoMetrics.reduce((a, b) => a + b.ooc, 0) / autoMetrics.length)}
          </div>
          <div className="grid grid-cols-2 gap-1 md:grid-cols-4">
            {autoMetrics.slice(-8).map((m, i) => (
              <div key={i} className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-2 py-1 text-[var(--on-surface-variant)] dark:bg-[var(--surface-container-lowest)]">
                R{m.round} {m.speaker.split(' ')[0]}｜推進{m.progression} 對齊{m.goalAlign}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scene version controls */}
      <div className="flex flex-wrap items-center gap-2 gap-y-3 text-[13px]">
        <span className="text-[var(--on-surface-variant)] shrink-0 font-medium">場景版本：</span>
        {!rawScene?.workingDraft?.enabled ? (
          <button
            onClick={enableWorkingDraft}
            className="es-btn-slate"
            title="啟用草稿（編輯先在工作區進行）"
          >
            啟用草稿
          </button>
        ) : (
          <>
            <span className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2 py-1 text-[13px] text-[var(--on-surface-variant)] dark:bg-[var(--surface-container-high)]">草稿啟用中</span>
            <button
              onClick={promoteWorkingToCanon}
              className="btn-primary-editorial rounded-md px-2.5 py-1 text-sm"
              title="把草稿升格為正式稿"
            >
              {'套用至正式稿'}
            </button>
            <button
              onClick={resetWorkingFromCanon}
              className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
              title="把草稿重置回正式稿"
            >
              重置草稿
            </button>
            <button
              onClick={disableWorkingDraft}
              className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
              title="停用草稿，回到主場景視圖"
            >
              停用草稿
            </button>
          </>
        )}
        <label className="text-[var(--on-surface-variant)] inline-flex items-center gap-1">
          <input
            type="checkbox"
            checked={!!scene.canonLocked}
            onChange={e => dispatch({ type: 'SET_SCENE_CANON_LOCK', sceneId: scene.sceneId, locked: e.target.checked })}
          />
          正式稿鎖定
        </label>
        <button
          onClick={saveSceneVersion}
          className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
          title="保存當前場景為新版本"
        >
          <span className="inline-flex items-center gap-1"><Save size={11} /> 保存版本</span>
        </button>
        <select
          value={selectedVersionId}
          onChange={e => setSelectedVersionId(e.target.value)}
          className="es-input-ghost min-w-56"
        >
          <option value="">選擇版本...</option>
          {(scene.versions ?? []).map(v => (
            <option key={v.id} value={v.id}>
              {v.name} {v.note ? `｜${v.note}` : ''}
            </option>
          ))}
        </select>
        <button
          onClick={loadSceneVersion}
          disabled={!selectedVersionId}
          className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)] disabled:opacity-40"
          title="載入選中版本"
        >
          載入版本
        </button>
        <button
          onClick={forkFromVersion}
          disabled={!selectedVersionId}
          className="rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)] disabled:opacity-40"
          title="從選中版本開新分支場景"
        >
          從版本開分支
        </button>
        <button
          onClick={returnToCanon}
          disabled={!scene.canonVersionId}
          className="es-btn-tertiary-soft inline-flex items-center gap-1 disabled:opacity-40"
          title="把當前場景還原到正式稿版本"
        >
          <Crown size={11} />
          回到正式稿
        </button>
        <button
          onClick={forkFromCanon}
          disabled={!scene.canonVersionId}
          className="es-btn-slate inline-flex items-center gap-1 disabled:opacity-40"
          title="從正式稿建立工作分支並切換"
        >
          <Workflow size={11} />
          從正式稿開工作分支
        </button>
        <button
          onClick={() => setShowDiff(v => !v)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2.5 py-1 text-[var(--on-surface)] transition-colors hover:bg-[var(--surface-container-low)]"
          title="比較兩個場景版本差異"
        >
          <Columns3 size={11} />
          版本比較
        </button>
        {scene.canonVersionId && (
          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--outline-variant)] bg-[color-mix(in_srgb,var(--primary-to)_10%,var(--surface-container-low))] px-2 py-1 text-[13px] text-[var(--primary-to)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_18%,var(--ds-secondary))] dark:text-[var(--ds-primary-fg)]">
            <Crown size={11} /> 正式稿已設定
          </span>
        )}
      </div>

      {showDiff && (
        <div className="space-y-2 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3 dark:bg-[color-mix(in_srgb,var(--surface-container-high)_75%,transparent)]">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-[var(--on-surface-variant)]">比較</span>
            <select
              value={diffA}
              onChange={e => setDiffA(e.target.value)}
              className="es-input-ghost min-w-44"
            >
              <option value="">版本 A...</option>
              {(scene.versions ?? []).map(v => <option key={`a-${v.id}`} value={v.id}>{v.name}</option>)}
            </select>
            <span className="text-[var(--on-surface-variant)]">vs</span>
            <select
              value={diffB}
              onChange={e => setDiffB(e.target.value)}
              className="es-input-ghost min-w-44"
            >
              <option value="">版本 B...</option>
              {(scene.versions ?? []).map(v => <option key={`b-${v.id}`} value={v.id}>{v.name}</option>)}
            </select>
          </div>

          {(() => {
            const d = computeDiffSummary();
            if (!d) return <div className="text-[13px] text-[var(--on-surface-variant)]">請先選擇兩個版本。</div>;
            return (
              <div className="grid grid-cols-1 gap-2 text-[13px] md:grid-cols-2">
                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                  <div className="mb-1 font-medium text-[var(--on-surface)]">{d.a.name}</div>
                  <div className="text-[var(--on-surface-variant)]">對話條數：{d.aCount}</div>
                  <div className="text-[var(--on-surface-variant)]">最後一句：{d.aLast}</div>
                </div>
                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                  <div className="mb-1 font-medium text-[var(--on-surface)]">{d.b.name}</div>
                  <div className="text-[var(--on-surface-variant)]">對話條數：{d.bCount}</div>
                  <div className="text-[var(--on-surface-variant)]">最後一句：{d.bLast}</div>
                </div>
                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2 text-[var(--on-surface-variant)] md:col-span-2">
                  <div>設定差異：{d.settingChanged ? '有' : '無'} | 目標差異：{d.goalChanged ? '有' : '無'} | 在場角色差異：{d.castChanged ? '有' : '無'}</div>
                  <div>對話行差異估算：{d.changedLines} 行</div>
                </div>

                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                  <div className="mb-1 text-[var(--on-surface)]">B 新增行（最多20）</div>
                  <div className="space-y-1 text-[var(--on-surface-variant)]">
                    {d.added.length ? d.added.map((line, i) => (
                      <div key={i} className="truncate">+ {line}</div>
                    )) : <div>（無）</div>}
                  </div>
                </div>
                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2">
                  <div className="mb-1 text-[var(--on-surface)]">A 被移除行（最多20）</div>
                  <div className="space-y-1 text-[var(--on-surface-variant)]">
                    {d.removed.length ? d.removed.map((line, i) => (
                      <div key={i} className="truncate">- {line}</div>
                    )) : <div>（無）</div>}
                  </div>
                </div>

                <div className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2 md:col-span-2">
                  <div className="mb-1 text-[var(--on-surface)]">角色發言比例差異（B - A）</div>
                  <div className="grid grid-cols-1 gap-1 text-[var(--on-surface-variant)] md:grid-cols-3">
                    {d.ratioDiff.map((r, i) => (
                      <div key={i}>
                        {r.name}：{r.a} → {r.b}（{r.delta >= 0 ? '+' : ''}{r.delta}）
                      </div>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-2">
                  <button
                    onClick={setCanonFromDiff}
                    className="btn-primary-editorial inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[13px]"
                    title="將版本 B 標記為正式稿主線"
                  >
                    <Crown size={11} /> 將版本 B 設為正式稿主線
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </>
  );
}
