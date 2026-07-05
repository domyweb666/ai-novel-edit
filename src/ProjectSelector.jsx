import React, { useEffect, useState } from 'react';
import { Plus, Loader2, Pencil, ImagePlus, Trash2, BookOpen } from 'lucide-react';
import { migrateIfNeeded, loadRegistry, updateNovel, deleteNovel } from './novelRegistry';
import { openNovel, createNovelAndOpen } from './novelManager';
import { putImage, getImageURL, deleteImage } from './imageStore';
import { toast } from './Toast';

function Cover({ coverImageId, title }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const u = coverImageId ? await getImageURL(coverImageId) : null;
      if (alive) setUrl(u);
    })();
    return () => { alive = false; };
  }, [coverImageId]);
  if (url) return <img src={url} alt={title} className="h-full w-full object-cover" />;
  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-700 to-emerald-900 p-3 text-center">
      <span className="font-headline text-2xl italic leading-tight text-white/95 line-clamp-3">{title || '未命名'}</span>
    </div>
  );
}

function fmtDate(ts) {
  if (!ts) return '';
  try { return new Date(ts).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }); }
  catch { return ''; }
}

export default function ProjectSelector() {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => setList(await loadRegistry());

  useEffect(() => {
    (async () => { await migrateIfNeeded(); await refresh(); })();
  }, []);

  const handleCreate = async () => {
    const title = window.prompt('新小說的名字？', '未命名小說');
    if (title === null) return;
    setBusy(true);
    try { await createNovelAndOpen(title.trim() || '未命名小說'); }
    catch (e) { toast.error('建立失敗：' + e.message); setBusy(false); }
  };

  const handleOpen = async (id) => {
    setBusy(true);
    try { await openNovel(id); }
    catch (e) { toast.error('開啟失敗：' + e.message); setBusy(false); }
  };

  const handleRename = async (e, n) => {
    e.stopPropagation();
    const title = window.prompt('改名為？', n.title);
    if (title === null) return;
    await updateNovel(n.id, { title: title.trim() || n.title, updatedAt: Date.now() });
    refresh();
  };

  const handleCover = (e, n) => {
    e.stopPropagation();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const newId = await putImage(reader.result);
          if (n.coverImageId) { try { await deleteImage(n.coverImageId); } catch { /* ignore */ } }
          await updateNovel(n.id, { coverImageId: newId, updatedAt: Date.now() });
          refresh();
          toast.success('封面已更新');
        } catch (err) { toast.error('換封面失敗：' + err.message); }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleDelete = async (e, n) => {
    e.stopPropagation();
    if (!window.confirm(`刪除「${n.title}」？此操作無法復原（含這本的內容與備份）。`)) return;
    await deleteNovel(n.id);
    refresh();
  };

  return (
    <div className="min-h-screen bg-[var(--surface,#faf9f7)] text-stone-800 dark:bg-stone-950 dark:text-stone-100">
      {busy && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <Loader2 size={32} className="animate-spin text-emerald-500" />
        </div>
      )}

      <div className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <BookOpen size={20} />
              <span className="font-headline text-xl italic">Lumina Scribe</span>
            </div>
            <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100">我的小說</h1>
            <p className="mt-1 text-sm text-stone-500">選一本繼續寫，或開一本新的。</p>
          </div>
          <button
            onClick={handleCreate}
            className="flex shrink-0 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800"
          >
            <Plus size={16} /> 新增小說
          </button>
        </div>

        {list === null ? (
          <div className="flex justify-center py-24 text-stone-400"><Loader2 size={24} className="animate-spin" /></div>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-stone-200 py-24 text-center dark:border-stone-800">
            <p className="text-stone-500">還沒有任何小說。</p>
            <button onClick={handleCreate} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              <Plus size={16} /> 建立第一本
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {list.map((n) => (
              <div
                key={n.id}
                onClick={() => handleOpen(n.id)}
                className="group cursor-pointer overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition-all hover:-translate-y-1 hover:shadow-md dark:border-stone-800 dark:bg-stone-900"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden">
                  <Cover coverImageId={n.coverImageId} title={n.title} />
                  <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/50 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
                    <button onClick={(e) => handleCover(e, n)} title="換封面" className="rounded-lg bg-white/90 p-1.5 text-stone-700 hover:bg-white"><ImagePlus size={14} /></button>
                    <button onClick={(e) => handleRename(e, n)} title="改名" className="rounded-lg bg-white/90 p-1.5 text-stone-700 hover:bg-white"><Pencil size={14} /></button>
                    <button onClick={(e) => handleDelete(e, n)} title="刪除" className="rounded-lg bg-white/90 p-1.5 text-red-600 hover:bg-white"><Trash2 size={14} /></button>
                  </div>
                </div>
                <div className="p-3">
                  <div className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{n.title}</div>
                  <div className="mt-0.5 text-[12px] text-stone-400">上次編輯 {fmtDate(n.updatedAt)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
