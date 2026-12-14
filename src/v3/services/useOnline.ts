'use client';

import { useEffect, useState } from 'react';

/** navigator.onLine, kept current, read on the first render so nothing starts as if online. True on the server. */
export function useOnline(override?: boolean): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    if (override !== undefined) return;
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [override]);
  return override ?? online;
}
