// ─────────────────────────────────────────────────────────────────────
// novelRegistry.js — 多本小說的「登錄表」與每本各自的存檔鍵管理（純 idb 操作）
// 每本小說的完整內容存在 `novel_autosave_v3::<id>`，由 zustand persist 動態切 name 讀寫；
// 這裡只維護一張輕量登錄表（id / 標題 / 封面 / 時間），以及舊單本存檔的搬遷。
// ─────────────────────────────────────────────────────────────────────
import * as idb from 'idb-keyval';
import { genId } from './store';
import { deleteImage } from './imageStore';

const REGISTRY_KEY = 'novel_registry_v1';
const LEGACY_KEY = 'novel_autosave_v3';

/** 每本小說的 zustand persist 存檔鍵 */
export const dataKey = (id) => `novel_autosave_v3::${id}`;

export async function loadRegistry() {
  return (await idb.get(REGISTRY_KEY)) || [];
}

async function saveRegistry(list) {
  await idb.set(REGISTRY_KEY, list);
  return list;
}

/**
 * 首次進場：若登錄表是空的、但存在舊的單本存檔（novel_autosave_v3），
 * 就把它搬進登錄表當第一本。**保留原 key 不刪**，萬一出錯還救得回來。
 */
export async function migrateIfNeeded() {
  let list = await loadRegistry();
  if (list.length) return list;
  const legacy = await idb.get(LEGACY_KEY);
  if (legacy && typeof legacy === 'object') {
    const id = genId();
    await idb.set(dataKey(id), legacy); // 複製整個 {state, version}
    const title = legacy?.state?.novelTitle || '我的小說';
    const now = Date.now();
    list = [{ id, title, coverImageId: null, createdAt: now, updatedAt: now }];
    await saveRegistry(list);
  }
  return list;
}

export async function createNovel(title) {
  const id = genId();
  const now = Date.now();
  const list = await loadRegistry();
  list.push({ id, title: (title || '').trim() || '未命名小說', coverImageId: null, createdAt: now, updatedAt: now });
  await saveRegistry(list);
  return id;
}

export async function updateNovel(id, changes) {
  const list = await loadRegistry();
  return saveRegistry(list.map(n => (n.id === id ? { ...n, ...changes } : n)));
}

export async function deleteNovel(id) {
  const list = await loadRegistry();
  const target = list.find(n => n.id === id);
  await saveRegistry(list.filter(n => n.id !== id));
  await idb.del(dataKey(id));
  await idb.del(`novel_backup_ring::${id}`).catch(() => {});
  await idb.del(`novel_pre_import_backup::${id}`).catch(() => {});
  if (target?.coverImageId) { try { await deleteImage(target.coverImageId); } catch { /* ignore */ } }
}
