/**
 * @param {'canon'|'working'|'current'} mode
 * Canon：優先使用已儲存的 Canon 版本快照；無則退回主場景欄位。
 * Working：啟用 Working 時用草稿；否則主場景。
 * Current：主場景儲存欄位（非 Working 覆寫後的畫面狀態）。
 */
export function resolveSceneSnapshot(scene, mode) {
  if (mode === 'canon' && scene.canonVersionId) {
    const ver = (scene.versions ?? []).find(v => v.id === scene.canonVersionId);
    if (ver?.snapshot) return ver.snapshot;
  }
  // Working / Current 在 UI 上都會於 `workingDraft.enabled` 時顯示草稿覆蓋內容
  // 這裡跟 SceneView 保持一致，讓匯出「Current」能對上你正在看的畫面。
  if ((mode === 'working' || mode === 'current') && scene.workingDraft?.enabled) {
    return {
      setting: scene.workingDraft.setting,
      plotGoal: scene.workingDraft.plotGoal,
      presentCharacterIds: [...(scene.workingDraft.presentCharacterIds ?? [])],
      history: [...(scene.workingDraft.history ?? [])],
      proseOutput: scene.workingDraft.proseOutput || '',
    };
  }
  return {
    setting: scene.setting,
    plotGoal: scene.plotGoal,
    presentCharacterIds: [...(scene.presentCharacterIds ?? [])],
    history: [...(scene.history ?? [])],
    proseOutput: scene.proseOutput || '',
  };
}

/** 章節／全書匯出用的場景內文（與章節編排器一致） */
export function formatSnapshotMarkdownChapter(snap) {
  let md = '';
  if (snap.setting) md += `> 場景：${snap.setting}\n>\n`;
  if (snap.plotGoal) md += `> 目標：${snap.plotGoal}\n\n`;
  (snap.history ?? []).forEach(msg => {
    if (msg.isNarrator) {
      md += `*── ${msg.text} ──*\n\n`;
    } else {
      md += `**${msg.speakerName}**：${msg.text}\n\n`;
    }
  });
  if (snap.proseOutput) {
    md += `#### 散文稿\n\n${snap.proseOutput}\n\n`;
  }
  return md;
}

/** 頂欄「全專案 MD」匯出（沿用原 App 排版） */
export function formatSnapshotMarkdownProject(snap) {
  let md = '';
  if (snap.setting) md += `> **場景**：${snap.setting}\n>\n`;
  if (snap.plotGoal) md += `> **目標**：${snap.plotGoal}\n\n`;

  if ((snap.history ?? []).length) {
    (snap.history ?? []).forEach(msg => {
      if (msg.isNarrator) {
        md += `\n*── ${msg.text} ──*\n\n`;
      } else {
        md += `**${msg.speakerName}**：${msg.text}\n\n`;
      }
    });
  } else {
    md += '*（此場景尚無對話記錄）*\n\n';
  }

  if (snap.proseOutput) {
    md += `#### 散文版本\n\n${snap.proseOutput}\n\n`;
  }
  return md;
}

/**
 * @param {'canon'|'working'|'current'} mode
 */
export function buildFullProjectMarkdown(state, mode) {
  const { novelTitle, characters, acts } = state;
  let md = `# ${novelTitle}\n\n`;

  if (characters.length) {
    md += '## 角色表\n\n';
    characters.forEach(c => {
      md += `### ${c.name}\n`;
      if (c.background) md += `**背景**：${c.background}\n\n`;
      if (c.corePersonality) md += `**核心性格**：${c.corePersonality}\n\n`;
      if (c.currentState) md += `**當前狀態**：${c.currentState}\n\n`;
      if (c.speakingStyle) md += `**說話風格**：${c.speakingStyle}\n\n`;
    });
    md += '---\n\n';
  }

  acts.forEach(act => {
    md += `## ${act.title}\n\n`;
    act.scenes.forEach(scene => {
      const snap = resolveSceneSnapshot(scene, mode);
      md += `### ${scene.title}\n\n`;
      md += formatSnapshotMarkdownProject(snap);
      md += '---\n\n';
    });
  });

  return md;
}
