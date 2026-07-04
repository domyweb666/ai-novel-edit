// 單一視角過濾是產品靈魂：悄悄話外洩＝核心功能破功。這裡鎖住 visibleHistory
// 與 buildUserMessage 的隱私邊界，改 prompts.js 前先跑 `npm test`。
import { describe, it, expect } from 'vitest';
import { visibleHistory, lorebookInjection, buildUserMessage } from './prompts';
import { HISTORY_WINDOW } from './constants';

const msg = (o = {}) => ({
  id: 'm1', speakerId: 'c1', speakerName: '亞倫', text: '你好', isNarrator: false, ...o,
});

describe('visibleHistory（單一視角過濾）', () => {
  it('沒指定聽眾的訊息，全體聽得到', () => {
    const h = [msg(), msg({ id: 'm2', audience: null }), msg({ id: 'm3', audience: undefined })];
    expect(visibleHistory(h, 'c2')).toHaveLength(3);
  });

  it('指定聽眾時，只有聽眾和發話者聽得到', () => {
    const whisper = msg({ id: 'w1', speakerId: 'c1', audience: ['c3'] });
    const h = [whisper];
    expect(visibleHistory(h, 'c1')).toHaveLength(1); // 發話者自己
    expect(visibleHistory(h, 'c3')).toHaveLength(1); // 聽眾
    expect(visibleHistory(h, 'c2')).toHaveLength(0); // 局外人
  });

  it('旁白私密事件（無 speakerId + 指定聽眾）只給聽眾', () => {
    const secret = msg({ id: 'n1', speakerId: undefined, isNarrator: true, audience: ['c2'] });
    expect(visibleHistory([secret], 'c2')).toHaveLength(1);
    expect(visibleHistory([secret], 'c1')).toHaveLength(0);
  });

  it('audience 是空陣列時，只有發話者聽得到（不是全體）', () => {
    const h = [msg({ speakerId: 'c1', audience: [] })];
    // 空陣列是 falsy 判斷的陷阱：[] 為 truthy，走聽眾檢查
    expect(visibleHistory(h, 'c1')).toHaveLength(1);
    expect(visibleHistory(h, 'c2')).toHaveLength(0);
  });

  it('audience 是非陣列的髒資料時，寧可過濾掉也不外洩', () => {
    const h = [msg({ speakerId: 'c1', audience: 'c2' })];
    expect(visibleHistory(h, 'c2')).toHaveLength(0);
    expect(visibleHistory(h, 'c1')).toHaveLength(1); // 發話者仍看得到自己說的
  });

  it('history 為 null/undefined 時回空陣列不炸', () => {
    expect(visibleHistory(null, 'c1')).toEqual([]);
    expect(visibleHistory(undefined, 'c1')).toEqual([]);
  });
});

describe('buildUserMessage（記憶注入不外洩）', () => {
  const char = { id: 'c2', name: '莉莉', personalMemory: [] };
  const scene = { sceneId: 's1', title: '審訊室', setting: '', history: [] };
  const act = { title: '第一幕' };

  it('悄悄話不會出現在局外人的 prompt 裡', () => {
    const history = [
      msg({ id: 'm1', text: '公開發言' }),
      msg({ id: 'm2', speakerId: 'c1', audience: ['c3'], text: '這是天大的秘密' }),
    ];
    const txt = buildUserMessage({ char, scene, act, history });
    expect(txt).toContain('公開發言');
    expect(txt).not.toContain('這是天大的秘密');
  });

  it('聽眾的 prompt 裡看得到悄悄話', () => {
    const history = [msg({ id: 'm2', speakerId: 'c1', audience: ['c2'], text: '這是天大的秘密' })];
    const txt = buildUserMessage({ char, scene, act, history });
    expect(txt).toContain('這是天大的秘密');
  });

  it('沒有可見對話時，給「場景剛開始」提示', () => {
    const history = [msg({ speakerId: 'c1', audience: ['c3'], text: '秘密' })];
    const txt = buildUserMessage({ char, scene, act, history });
    expect(txt).toContain('場景剛剛開始');
  });

  it('只注入最近 HISTORY_WINDOW 條可見對話', () => {
    const history = Array.from({ length: HISTORY_WINDOW + 5 }, (_, i) =>
      msg({ id: `m${i}`, text: `第${i}句` }),
    );
    const txt = buildUserMessage({ char, scene, act, history });
    expect(txt).not.toContain(`第0句`);
    expect(txt).toContain(`第${HISTORY_WINDOW + 4}句`);
  });

  it('單條超過 200 字會被截斷', () => {
    const long = '長'.repeat(300);
    const txt = buildUserMessage({ char, scene, act, history: [msg({ text: long })] });
    expect(txt).toContain('長'.repeat(200) + '…');
    expect(txt).not.toContain('長'.repeat(201));
  });
});

describe('lorebookInjection', () => {
  const lore = [
    { keyword: '魔塔', description: '城市中央的禁忌之塔' },
    { keyword: '銀幣', description: '流通貨幣' },
  ];

  it('auto 模式全量注入', () => {
    const out = lorebookInjection(lore, '完全無關的文字', 'auto');
    expect(out).toContain('魔塔');
    expect(out).toContain('銀幣');
  });

  it('關鍵字模式只注入命中的條目', () => {
    const out = lorebookInjection(lore, '他抬頭看見魔塔', 'keyword');
    expect(out).toContain('魔塔');
    expect(out).not.toContain('銀幣');
  });

  it('RAG 結果（帶 score）直接全部注入，不再做關鍵字過濾', () => {
    const ragHits = [{ keyword: '銀幣', description: '流通貨幣', score: 0.9 }];
    const out = lorebookInjection(ragHits, '文字裡沒提到任何關鍵字', 'rag');
    expect(out).toContain('銀幣');
  });

  it('空 lorebook 回空字串', () => {
    expect(lorebookInjection([], 'xx', 'auto')).toBe('');
    expect(lorebookInjection([], 'xx', 'keyword')).toBe('');
  });
});
