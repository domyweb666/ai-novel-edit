import { resolveSceneSnapshot } from './markdownExport';

/**
 * 原生方式匯出 Microsoft Word 文件 (MHT / HTML to DOC 技巧)
 * 完全無需外部套件 (0 dependencies)
 */
export function exportFullProjectWord(state, mode) {
  const { novelTitle, characters, acts } = state;
  let html = `
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
  <meta charset="utf-8">
  <title>${novelTitle || '小說'}</title>
  <style>
    body { font-family: "PMingLiU", "MingLiU", "Microsoft JhengHei", serif; font-size: 12pt; line-height: 1.6; }
    h1 { font-size: 24pt; text-align: center; margin-bottom: 24pt; font-family: "Microsoft JhengHei", sans-serif; }
    h2 { font-size: 18pt; margin-top: 18pt; margin-bottom: 12pt; border-bottom: 1px solid #ccc; padding-bottom: 4px; font-family: "Microsoft JhengHei", sans-serif; }
    h3 { font-size: 14pt; margin-top: 14pt; margin-bottom: 10pt; font-family: "Microsoft JhengHei", sans-serif; }
    p { margin: 0 0 10pt 0; text-indent: 24pt; }
    .meta { color: #666; font-size: 10pt; text-indent: 0; margin-bottom: 4pt; }
    .dialogue { margin: 0 0 8pt 0; text-indent: 0; }
    .narrator { font-style: italic; color: #444; margin: 0 0 8pt 0; text-indent: 0; }
    .page-break { page-break-before: always; }
  </style>
</head>
<body>
  <h1>${novelTitle || '未命名專案'}</h1>
  `;

  if (characters && characters.length > 0) {
    html += `<h2>角色表</h2>`;
    characters.forEach(c => {
      html += `<h3>${c.name}</h3>`;
      if (c.background) html += `<p class="meta"><b>背景</b>：${c.background}</p>`;
      if (c.corePersonality) html += `<p class="meta"><b>性格</b>：${c.corePersonality}</p>`;
      if (c.currentState) html += `<p class="meta"><b>當下狀態</b>：${c.currentState}</p>`;
      if (c.speakingStyle) html += `<p class="meta"><b>說話風格</b>：${c.speakingStyle}</p>`;
    });
    html += `<div class="page-break"></div>`;
  }

  acts.forEach(act => {
    html += `<h2>${act.title}</h2>`;
    act.scenes.forEach(scene => {
      const snap = resolveSceneSnapshot(scene, mode);
      html += `<h3>${scene.title}</h3>`;
      if (snap.setting) html += `<p class="meta"><b>場景：</b>${snap.setting}</p>`;
      if (snap.plotGoal) html += `<p class="meta"><b>目標：</b>${snap.plotGoal}</p>`;
      
      html += `<div>`;
      if (snap.proseOutput) {
        // Tiptap's HTML output is standard, so Word will magically parse <p>, <strong>, <em>, etc.
        html += snap.proseOutput;
      } else if (snap.history && snap.history.length > 0) {
        snap.history.forEach(msg => {
          if (msg.isNarrator) {
            html += `<p class="narrator">── ${msg.text} ──</p>`;
          } else {
            html += `<p class="dialogue"><b>${msg.speakerName}</b>：${msg.text}</p>`;
          }
        });
      } else {
        html += `<p class="meta">（此場景尚無內容）</p>`;
      }
      html += `</div>`;
    });
    html += `<div class="page-break"></div>`;
  });

  html += `</body></html>`;

  // \ufeff is the BOM for UTF-8 so Word knows the exact encoding
  const blob = new Blob(['\ufeff', html], {
    type: 'application/msword;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = (novelTitle || '小說').replace(/[\\/:*?"<>|]/g, '_');
  a.download = `${safeName}.${mode}.doc`;
  a.click();
  URL.revokeObjectURL(url);
}
