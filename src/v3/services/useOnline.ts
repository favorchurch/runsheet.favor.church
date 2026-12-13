'use client';

import { useEffect, useState } from 'react';

/** navigator.onLine, kept current. True on the server and before hydration. */
export function useOnline(override?: boolean): boolean {
  const [online, setOnline] = useState(true);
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
