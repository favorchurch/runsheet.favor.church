'use client';

import { useEffect, useState } from 'react';
import { safeHref } from '@/lib/safeHref';
import { extractYouTubeVideoId } from '@/lib/songParser';

export function SongVideo({ url, title }: { url: string; title: string }) {
  const [online, setOnline] = useState(false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const href = safeHref(url);
  const id = href ? extractYouTubeVideoId(href) : null;
  if (!href) return null;
  return (
    <div style={{ width: '100%', minWidth: 0, marginTop: '1rem' }}>
      {id && online ? <iframe style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', border: 0 }} src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`} title={`${title} on YouTube`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> : null}
      <a href={href} target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
    </div>
  );
}
