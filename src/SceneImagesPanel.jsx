// ── 場景配圖面板（封面 + 縮圖列，blob 存 imageStore，這裡只吃引用）───────────
import React from 'react';
import { Image as ImageIcon, Crown, Download, X } from 'lucide-react';
import { useNovelStore } from './store';
import { getImageURL, deleteImage } from './imageStore';
import ImageThumb from './ImageThumb';

const KIND_LABEL = { character: '角色', scene: '場景', moment: '互動' };

export default function SceneImagesPanel({ scene, onPreview }) {
  const images = scene.images ?? [];
  if (!images.length) return null;
  const coverId = scene.coverImageId || images[0].id;

  const setCover = (id) => useNovelStore.getState().setSceneCover(scene.sceneId, id);
  const removeImage = async (id) => {
    if (!window.confirm('刪除這張配圖？')) return;
    useNovelStore.getState().deleteSceneImage(scene.sceneId, id);
    try { await deleteImage(id); } catch { /* ignore */ }
  };
  const download = async (im) => {
    const url = await getImageURL(im.id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `novel-${im.kind || 'image'}-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="mb-8 border-b border-[var(--outline-variant)] pb-8">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-stone-400">
        <ImageIcon size={13} /> 場景配圖 <span className="text-stone-400/70 normal-case">（{images.length} 張）</span>
      </div>
      {coverId && (
        <button
          type="button"
          onClick={() => onPreview(images.find(i => i.id === coverId) || images[0])}
          className="block w-full"
          title="放大預覽"
        >
          <ImageThumb id={coverId} className="max-h-72 w-full rounded-2xl border border-stone-200 object-cover dark:border-stone-800" />
        </button>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {images.map(im => (
          <div key={im.id} className="group relative">
            <button
              type="button"
              onClick={() => onPreview(im)}
              title="預覽"
              className={`block h-16 w-16 overflow-hidden rounded-lg border-2 ${im.id === coverId ? 'border-emerald-500' : 'border-stone-200 dark:border-stone-700'}`}
            >
              <ImageThumb id={im.id} className="h-full w-full object-cover" />
            </button>
            <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/55 px-1 text-[10px] text-white">
              {KIND_LABEL[im.kind] || '圖'}
            </span>
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 rounded-b-lg bg-black/50 py-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button" onClick={() => setCover(im.id)} title="設為封面" className="text-white/90 hover:text-emerald-300"><Crown size={12} /></button>
              <button type="button" onClick={() => download(im)} title="下載" className="text-white/90 hover:text-sky-300"><Download size={12} /></button>
              <button type="button" onClick={() => removeImage(im.id)} title="刪除" className="text-white/90 hover:text-red-300"><X size={12} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
