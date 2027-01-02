'use client';

import { useEffect, useState } from 'react';
import { safeHref } from '@/lib/safeHref';
import { extractYouTubeVideoId } from '@/lib/songParser';

function VideoFrame({ id, title }: { id: string; title: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const connect = () => { if (navigator.onLine) setReady(true); };
    connect();
    window.addEventListener('online', connect);
    return () => window.removeEventListener('online', connect);
  }, []);
  return ready ? (
    <iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title={`${title} on YouTube`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
  ) : null;
}

/** Shows the reference video, waiting for a connection before its first mount. */
export function SongVideo({ url, title }: { url: string; title: string }) {
  const href = safeHref(url);
  const id = href ? extractYouTubeVideoId(href) : null;
  if (!href) return null;
  return (
    <div className="song-video">
      {id && /^[A-Za-z0-9_-]{11}$/.test(id) ? <VideoFrame key={id} id={id} title={title} /> : null}
      <a href={href} target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
    </div>
  );
}
