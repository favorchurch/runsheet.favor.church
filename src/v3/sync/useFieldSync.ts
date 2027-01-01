'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { sendAsMine } from '@/v3/offline/deviceTurn';
import { createFieldSync, summarize, type FieldSaveTransport, type FieldSync, type FieldSyncSnapshot } from './fieldSync';
import { validateLocalField } from './values';

export interface UseFieldSyncOptions {
  save: FieldSaveTransport;
  online: boolean;
  debounceMs?: number;
}

/**
 * One field save engine for the life of the workspace, so switching views keeps every value not confirmed yet.
 * Leaving the page with such values asks first.
 */
export function useFieldSync({ save, online, debounceMs }: UseFieldSyncOptions): { sync: FieldSync; snapshot: FieldSyncSnapshot } {
  const saveRef = useRef(save);
  saveRef.current = save;
  const syncRef = useRef<FieldSync | null>(null);
  if (!syncRef.current) {
    syncRef.current = createFieldSync({
      save: (request) => sendAsMine(() => saveRef.current(request)),
      online,
      debounceMs,
      validate: validateLocalField,
    });
  }
  const sync = syncRef.current;

  useEffect(() => sync.setOnline(online), [sync, online]);
  // Resume on setup: strict mode (next dev) runs this cleanup and setup again on the same engine.
  useEffect(() => {
    sync.resume();
    return () => sync.dispose();
  }, [sync]);

  const snapshot = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  // A phone that locks, switches app or closes the tab never reaches beforeunload: send what waits as the page goes away.
  useEffect(() => {
    const leave = () => sync.flush();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') sync.flush();
    };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sync]);

  const unsaved = summarize(snapshot).kind !== 'saved';
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  return { sync, snapshot };
}
