import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BACKUP_RING_MAX } from './constants';

// in-memory 版 idb-keyval，隔離 IndexedDB
const mem = new Map();
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (k) => mem.get(k)),
  set: vi.fn(async (k, v) => { mem.set(k, v); }),
  del: vi.fn(async (k) => { mem.delete(k); }),
}));

// backup.js 只用 store 的 getState 拍快照，不需要真的 zustand store
const fakeState = { novelTitle: '測試小說', acts: [], streamingMessage: null, addMsg: () => {} };
vi.mock('./store', () => ({
  useNovelStore: { getState: () => fakeState },
}));

const { snapshotState, listBackups, pushBackup, savePreImportBackup, getPreImportBackup } =
  await import('./backup');

beforeEach(() => mem.clear());

describe('snapshotState', () => {
  it('JSON round-trip：方法被丟掉，純資料保留', () => {
    const snap = snapshotState();
    expect(snap.novelTitle).toBe('測試小說');
    expect(snap.addMsg).toBeUndefined();
  });

  it('快照是深拷貝，事後改 store 不影響已存快照', () => {
    const snap = snapshotState();
    fakeState.acts.push({ actId: 'a1' });
    expect(snap.acts).toHaveLength(0);
    fakeState.acts.length = 0;
  });
});

describe('pushBackup（環形備份）', () => {
  it('最新在前', async () => {
    await pushBackup('first');
    await pushBackup('second');
    const ring = await listBackups();
    expect(ring.map(b => b.label)).toEqual(['second', 'first']);
    expect(ring[0].ts).toBeTruthy();
    expect(ring[0].data.novelTitle).toBe('測試小說');
  });

  it(`超過 ${BACKUP_RING_MAX} 份時淘汰最舊的`, async () => {
    for (let i = 0; i < BACKUP_RING_MAX + 3; i++) {
      await pushBackup(`b${i}`);
    }
    const ring = await listBackups();
    expect(ring).toHaveLength(BACKUP_RING_MAX);
    expect(ring[0].label).toBe(`b${BACKUP_RING_MAX + 2}`); // 最新
    expect(ring.at(-1).label).toBe('b3'); // b0~b2 已被淘汰
  });
});

describe('匯入前快照', () => {
  it('沒存過時回 null', async () => {
    expect(await getPreImportBackup()).toBeNull();
  });

  it('存了之後可取回，且和環形備份互不干擾', async () => {
    await pushBackup('auto');
    await savePreImportBackup();
    const pre = await getPreImportBackup();
    expect(pre.data.novelTitle).toBe('測試小說');
    expect(await listBackups()).toHaveLength(1); // 環形不受影響
  });
});
