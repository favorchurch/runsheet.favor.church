'use client';

import { useEffect, useState } from 'react';

/** navigator.onLine, kept current. `forced` pins the value (fixtures). Assumes online until mounted. */
export function useOnline(forced?: boolean): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (forced !== undefined) return;
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [forced]);
  return forced ?? online;
}
