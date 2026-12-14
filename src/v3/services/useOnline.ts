'use client';

import { useEffect, useState } from 'react';

/**
 * navigator.onLine, kept current, read on the first render so nothing starts as if online. True on the server:
 * Node 21+ has a global navigator with no onLine, so the guard is on window, and only an explicit false is offline.
 */
export function useOnline(override?: boolean): boolean {
  const [online, setOnline] = useState(() => (typeof window === 'undefined' ? true : navigator.onLine !== false));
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
