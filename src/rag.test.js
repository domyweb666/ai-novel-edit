import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cosineSimilarity, retrieveRelevantLore } from './rag';
import { getEmbedding } from './api';

vi.mock('./api', () => ({ getEmbedding: vi.fn() }));

describe('cosineSimilarity', () => {
  it('相同向量 = 1', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });

  it('正交向量 = 0', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it('反向向量 = -1', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });

  it('長度不同 / 空向量 / null 都回 0，不炸', () => {
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity(null, [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0); // 零向量
  });
});

describe('retrieveRelevantLore', () => {
  beforeEach(() => {
    vi.mocked(getEmbedding).mockReset();
  });

  it('依相似度排序取 topK', async () => {
    vi.mocked(getEmbedding).mockResolvedValue([1, 0]); // context 向量
    const entries = [
      { id: 'l1', keyword: '低分', description: 'x', embedding: [0, 1] },
      { id: 'l2', keyword: '高分', description: 'x', embedding: [1, 0] },
      { id: 'l3', keyword: '中分', description: 'x', embedding: [1, 1] },
    ];
    const out = await retrieveRelevantLore('key', 'ctx', entries, 2);
    expect(out.map(e => e.keyword)).toEqual(['高分', '中分']);
    expect(out[0].score).toBeCloseTo(1);
  });

  it('缺 embedding 的條目用 keyword+description 生成（回歸：舊版誤用 title/content）', async () => {
    vi.mocked(getEmbedding)
      .mockResolvedValueOnce([1, 0])  // context
      .mockResolvedValueOnce([1, 0]); // 補生的 entry embedding
    const saveCb = vi.fn();
    const entries = [{ id: 'l1', keyword: '魔塔', description: '禁忌之塔' }];
    const out = await retrieveRelevantLore('key', 'ctx', entries, 3, saveCb);

    // 第二次呼叫的文字必須是 keyword + description
    expect(vi.mocked(getEmbedding).mock.calls[1][1]).toBe('魔塔 禁忌之塔');
    // 生成後透過回調存回，避免下次重算
    expect(saveCb).toHaveBeenCalledWith('l1', [1, 0]);
    expect(out).toHaveLength(1);
  }, 10000);

  it('keyword 和 description 都空的條目直接跳過，不送 API', async () => {
    vi.mocked(getEmbedding).mockResolvedValueOnce([1, 0]); // 只有 context 這一次
    const out = await retrieveRelevantLore('key', 'ctx', [{ id: 'l1' }], 3);
    expect(out).toEqual([]);
    expect(getEmbedding).toHaveBeenCalledTimes(1);
  });

  it('沒 apiKey / 沒條目時回空陣列', async () => {
    expect(await retrieveRelevantLore('', 'ctx', [{ id: 'l1' }])).toEqual([]);
    expect(await retrieveRelevantLore('key', 'ctx', [])).toEqual([]);
    expect(getEmbedding).not.toHaveBeenCalled();
  });

  it('embedding API 全掛時回空陣列，不往外丟例外', async () => {
    vi.mocked(getEmbedding).mockRejectedValue(new Error('429'));
    const entries = [{ id: 'l1', keyword: 'k', description: 'd', embedding: [1, 0] }];
    expect(await retrieveRelevantLore('key', 'ctx', entries)).toEqual([]);
  });
});
