// ─────────────────────────────────────────────────────────────────────
// backup.js — 本機自動備份（擋「一夜歸零」）
// 整本書只存單一瀏覽器 IndexedDB，備份是最便宜的保命。這裡維護：
//   1. 環形自動備份（每 N 分鐘一份，保留最近數份）
//   2. 匯入前快照（覆寫前先存現況，可一鍵還原）
// 備份存在獨立 idb key，和 zustand 的每本存檔分開，互不干擾。
// 多本小說：備份鍵以「目前開啟的小說 id」命名空間，避免還原時把 A 的備份蓋到 B。
// ─────────────────────────────────────────────────────────────────────
import * as idb from 'idb-keyval';
import { BACKUP_RING_MAX } from './constants';
import { useNovelStore } from './store';

const ringKey = () => `novel_backup_ring::${useNovelStore.getState().currentNovelId || 'legacy'}`;
const preImportKey = () => `novel_pre_import_backup::${useNovelStore.getState().currentNovelId || 'legacy'}`;

/** 取當前專案的純資料快照（JSON round-trip 丟掉方法與 transient 狀態） */
export function snapshotState() {
  return JSON.parse(JSON.stringify(useNovelStore.getState()));
}

export async function listBackups() {
  return (await idb.get(ringKey())) || [];
}

/** 推一份自動備份進環形陣列（最新在前，超出上限捨棄最舊） */
export async function pushBackup(label = 'auto') {
  const ring = (await idb.get(ringKey())) || [];
  const entry = { ts: new Date().toISOString(), label, data: snapshotState() };
  const next = [entry, ...ring].slice(0, BACKUP_RING_MAX);
  await idb.set(ringKey(), next);
  return entry;
}

/** 匯入覆寫前，先把現況單獨存一份（和環形分開，永遠是「上一次匯入前」） */
export async function savePreImportBackup() {
  await idb.set(preImportKey(), { ts: new Date().toISOString(), data: snapshotState() });
}

export async function getPreImportBackup() {
  return (await idb.get(preImportKey())) || null;
}
