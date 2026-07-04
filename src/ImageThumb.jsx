import React, { useEffect, useState } from 'react';
import { getImageURL } from './imageStore';

// 由 imageId 解析出 objectURL 的縮圖（blob 存在 imageStore，不進 zustand persist）
export default function ImageThumb({ id, className = '', alt = '' }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    getImageURL(id).then(u => { if (alive) setUrl(u); });
    return () => { alive = false; };
  }, [id]);
  if (!url) return <div className={`animate-pulse bg-stone-200 dark:bg-stone-700 ${className}`} />;
  return <img src={url} alt={alt} className={className} />;
}
