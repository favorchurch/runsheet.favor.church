'use client';

import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/**
 * Browser connection state, kept current by the online and offline events. Only an explicit navigator.onLine false
 * counts as offline. True on the server (Node 21+ has a navigator with no onLine), and hydration starts from that
 * value, then React re-renders with the browser's value before paint, so an offline first load still shows offline.
 */
export function useOnline(override?: boolean): boolean {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine !== false,
    () => true,
  );
  return override ?? online;
}
