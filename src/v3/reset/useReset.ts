'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import type { CellSync } from '@/v3/sync/fieldCells';
import type { ResetClient } from './client';
import { createResetController, type ResetController, type ResetSnapshot } from './controller';

/** Null where a runsheet cannot be reset: a viewer, a template, a fixture without it. */
export const ResetContext = createContext<ResetController | null>(null);

/** Off the page's own first reads. */
const BEGIN_MS = 800;
/** A reset someone else just began has written nothing yet for a moment: it is looked for once more. */
const AGAIN_MS = 6000;

export interface UseResetOptions {
  channelId: number;
  connect: (channelId: number) => ResetClient;
  /** Someone who may edit this runsheet, which is on screen and no template. */
  enabled: boolean;
  offline: boolean;
  /** Changes wait for Save. */
  unsaved: boolean;
  onChanged: () => void;
}

/** One controller per visit to a service. `followElsewhere` is for when someone else began a reset or a put back. */
export function useReset({ channelId, connect, enabled, offline, unsaved, onChanged }: UseResetOptions): { reset: ResetController | null; followElsewhere: () => void } {
  const [held, setHeld] = useState(() => createResetController({ channelId, client: connect(channelId) }));
  if (held.channelId !== channelId) setHeld(createResetController({ channelId, client: connect(channelId) }));
  const on = enabled && !offline;

  useEffect(() => held.setOnChanged(onChanged), [held, onChanged]);
  useEffect(() => held.setQuiet(unsaved), [held, unsaved]);
  useEffect(() => {
    if (!on) return;
    const timer = window.setTimeout(() => void held.begin(), BEGIN_MS);
    return () => {
      window.clearTimeout(timer);
      held.rest();
    };
  }, [held, on]);

  const again = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(again.current), [held, on]);
  const followElsewhere = () => {
    if (!on) return;
    void held.look();
    window.clearTimeout(again.current);
    again.current = window.setTimeout(async () => {
      const { epoch } = held.getSnapshot();
      await held.look();
      // A short one was over between the two looks, and its end is no change that others are told of.
      if (held.getSnapshot().epoch === epoch) held.changedElsewhere();
    }, AGAIN_MS);
  };
  return { reset: enabled ? held : null, followElsewhere };
}

const NONE: ResetSnapshot = { sheet: null, toast: null, running: false, offered: false, epoch: 0 };
const none = { subscribe: () => () => undefined, getSnapshot: () => NONE };

export function useResetSnapshot(reset: ResetController | null): ResetSnapshot {
  const { subscribe, getSnapshot } = reset ?? none;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const POLL_MS = 30;
/** A save that takes longer than this is not waited for. */
const SAVES_MS = 30_000;

export interface ResetPageOptions {
  busyRef: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  /** The field saves of Undo and Redo. */
  fieldSync: CellSync | undefined;
  flushSaves: (() => void) | undefined;
  /** The activities were replaced as a whole: what names the old ones is forgotten. */
  onReplaced: () => void;
}

/** The workspace's side of a reset: it waits for the saves under way, and holds back new ones until it is over. */
export function useResetPage(options: ResetPageOptions): { reset: ResetController | null; running: boolean; offered: boolean | null } {
  const reset = useContext(ResetContext);
  const { running, offered, epoch } = useResetSnapshot(reset);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!reset) return;
    reset.setPage(async () => {
      const { busyRef, setBusy } = latest.current;
      const saving = () => [...(latest.current.fieldSync?.getSnapshot().entries.values() ?? [])].some(({ state }) => state === 'pending' || state === 'saving');
      latest.current.flushSaves?.();
      for (const until = Date.now() + SAVES_MS; busyRef.current || saving(); ) {
        if (Date.now() > until) return null;
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      busyRef.current = true;
      setBusy(true);
      return () => {
        busyRef.current = false;
        setBusy(false);
      };
    });
    return () => reset.setPage(async () => () => undefined);
  }, [reset]);

  const seen = useRef({ reset, epoch });
  useEffect(() => {
    const was = seen.current;
    seen.current = { reset, epoch };
    if (was.reset === reset && was.epoch !== epoch) latest.current.onReplaced();
  }, [reset, epoch]);

  return { reset, running, offered };
}
