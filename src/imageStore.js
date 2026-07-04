// ─────────────────────────────────────────────────────────────────────
// imageStore.js — 生成圖片的持久化（blob 存獨立 IndexedDB store）
// 關鍵原則：**絕不把 base64 塞進 zustand persist**，否則 IndexedDB 會被撐爆、
// autosave 每次都要序列化幾 MB 的圖。這裡把圖轉 Blob 存在獨立 DB，
// scene/character 只保存輕量的 imageId 引用。
// ─────────────────────────────────────────────────────────────────────
import { get, set, del, createStore } from 'idb-keyval';

const imgStore = createStore('novel-images-db', 'images');
const urlCache = new Map(); // id -> objectURL（同一 session 重複用，省 createObjectURL）

function dataUrlToBlob(dataUrl) {
  const [head, b64] = String(dataUrl).split(',');
  const mime = (head.match(/data:(.*?);base64/) || [])[1] || 'image/png';
  const bin = atob(b64 || '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function genImageId() {
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** 存一張 data URL 圖，回傳輕量 id */
export async function putImage(dataUrl) {
  const id = genImageId();
  await set(id, dataUrlToBlob(dataUrl), imgStore);
  return id;
}

/** 由 id 取回可用於 <img src> 的 objectURL（帶 session 快取） */
export async function getImageURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await get(id, imgStore);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

export async function deleteImage(id) {
  if (!id) return;
  if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
  await del(id, imgStore);
}
