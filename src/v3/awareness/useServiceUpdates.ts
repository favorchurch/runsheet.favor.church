'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry, V3GetChangeLogResult, V3PresenceActionResult, V3PresenceEntry } from '@/lib/v3/store/types';
import { reportActionError } from '@/v3/recovery/appUpdate';
import type { WorkspaceChanges } from '@/v3/workspace/types';
import {
  LANDED_TOAST_MS,
  editingByItem,
  landedMessage,
  mergeEntries,
  otherPeople,
  pollDelay,
  remoteEntries,
  toWorkspaceChanges,
} from './model';
import { CHANGE_LOG_PAGE } from './changeLogPages';
import type { AwarenessClient } from './types';

export interface ServiceUpdatesOptions {
  channelId: number;
  /** The plan's activities as shown now: names the changed activities and finds rows to tint. */
  activities: readonly PlanActivity[];
  client: AwarenessClient;
  /** Someone else's changes landed: reload the plan (expanded rows and the view are kept). */
  onRemoteChange?: (changes: readonly V3ChangeLogEntry[]) => void;
  /** The activity this person has open in the editor, announced to others as "is editing". */
  editingItemId?: number | null;
  /** How long the landed-change toast stays (fixtures may hold it). */
  toastMs?: number;
  /** Fixtures: poll this often instead of the visible/hidden cadence. */
  pollMs?: number;
  /** When the shown plan was read (ISO). Changes saved after it land on opening: the plan lacks them. */
  loadedAt?: string;
  /**
   * The order is being rearranged (SPEC 14.9): a landed change waits. Its toast is kept and shows, for its
   * whole time, when the hold ends.
   */
  hold?: boolean;
}

export interface ServiceUpdates {
  /** False until the store answers, and when it is not configured. */
  available: boolean;
  /** Unseen changes by others, for the change bar, dots and Recent changes. */
  changes?: WorkspaceChanges;
  /** Activity id -> who else is editing it. */
  editing: Readonly<Record<number, string>>;
  /** Everyone else on this service now. */
  others: V3PresenceEntry[];
  /** "Paolo Reyes changed MC2." while it shows. */
  toast: string | null;
  markSeen(): void;
}

/** The highest revision among the entries, or `floor` (no spread: a full log may be thousands long). */
function newestRevision(entries: readonly V3ChangeLogEntry[], floor: number): number {
  return entries.reduce((max, e) => Math.max(max, e.revision), floor);
}

function isVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

/**
 * Change awareness for an open service (SPEC "Change awareness", "Collaboration"): a presence
 * heartbeat and a change-log poll every 5 s while the page is visible, once a minute while hidden,
 * backing off on failures. Changes by others since the last visit are marks until "Mark as seen"
 * or leaving the service, which moves the seen marker. A change that lands while open tints its
 * row once, shows a toast and asks for a reload. No modal and no notifications.
 */
export function useServiceUpdates({
  channelId,
  activities,
  client,
  onRemoteChange,
  editingItemId = null,
  toastMs = LANDED_TOAST_MS,
  pollMs,
  loadedAt,
  hold = false,
}: ServiceUpdatesOptions): ServiceUpdates {
  const [available, setAvailable] = useState(false);
  const [unseen, setUnseen] = useState<V3ChangeLogEntry[]>([]);
  const [presence, setPresence] = useState<V3PresenceEntry[]>([]);
  const [selfId, setSelfId] = useState<number | null>(null);
  // A new object per landing, so a repeat of the same words still restarts the timer.
  const [toast, setToast] = useState<{ text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const revision = useRef(0);
  const started = useRef(false);
  // Seen-marker writes go out one at a time: the store keeps the last write, so a slow early
  // write must not land after a later, higher one.
  const seenWrite = useRef<Promise<unknown> | null>(null);
  const writeSeen = useCallback(
    (id: number, rev: number) => {
      const send = () => client.markSeen({ channelId: id, revision: rev }).catch(() => undefined);
      const write = seenWrite.current ? seenWrite.current.then(send) : send();
      seenWrite.current = write;
      void write.then(() => {
        if (seenWrite.current === write) seenWrite.current = null;
      });
    },
    [client],
  );
  const activitiesRef = useRef(activities);
  activitiesRef.current = activities;
  const onRemoteChangeRef = useRef(onRemoteChange);
  onRemoteChangeRef.current = onRemoteChange;
  const editingRef = useRef(editingItemId);
  editingRef.current = editingItemId;
  const loadedAtRef = useRef(loadedAt);
  loadedAtRef.current = loadedAt;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let inFlight = false;
    let outdated = false;
    let self: number | null = null;
    started.current = false;
    revision.current = 0;
    setAvailable(false);
    setUnseen([]);
    setPresence([]);
    setToast(null);

    const showPresence = (result: V3PresenceActionResult) => {
      if (!cancelled && result.success && result.available) {
        if (result.entry) {
          self = result.entry.personId;
          setSelfId(self);
        }
        setPresence(result.activeUsers ?? []);
      }
    };

    const presenceInput = () => {
      const editing = editingRef.current;
      return { channelId, mode: editing === null ? ('viewing' as const) : ('editing' as const), editingItemId: editing };
    };

    const heartbeat = async () => {
      const result = await client.heartbeat(presenceInput());
      showPresence(result);
      return result;
    };

    /** Heartbeat and new changes: one request when the client offers `poll`, else two side by side. */
    const readTick = async (): Promise<V3GetChangeLogResult> => {
      if (!client.poll) {
        const [, log] = await Promise.all([heartbeat(), client.getChanges(channelId, revision.current)]);
        return log;
      }
      const since = revision.current;
      const { presence, changes } = await client.poll({ ...presenceInput(), sinceRevision: since });
      showPresence(presence);
      // A full page may not hold every change since then: read them all the paged way.
      if (changes.success && changes.available && (changes.entries?.length ?? 0) >= CHANGE_LOG_PAGE) {
        return client.getChanges(channelId, since);
      }
      return changes;
    };

    const landed = (remote: V3ChangeLogEntry[]) => {
      const rows = activitiesRef.current;
      setUnseen((prev) => mergeEntries(prev, remote));
      const text = landedMessage(remote, rows);
      setToast(text === null ? null : { text });
      onRemoteChangeRef.current?.(remote);
    };

    /** First visit: who am I, where was I, and what changed since. */
    const start = async (): Promise<boolean> => {
      const beat = await heartbeat();
      if (cancelled) return false;
      if (beat.success && !beat.available) return false;
      if (!beat.success) throw new Error(beat.error);
      const result = await client.getAwareness(channelId);
      if (cancelled) return false;
      if (result.success && !result.available) return false;
      if (!result.success || !result.awareness) throw new Error(result.error);
      const { currentRevision, seenMarker } = result.awareness;
      // Saved after the awareness read, or after the plan on screen was read: the plan may lack it,
      // so it lands like a poll's change (reload, tint, toast) instead of only being marked.
      const loadedMs = Date.parse(loadedAtRef.current ?? '');
      const isNewer = (e: V3ChangeLogEntry) => e.revision > currentRevision || Date.parse(e.changedAt) > loadedMs;
      if (!seenMarker) {
        // Never opened before: everything is new to them, so nothing is marked.
        revision.current = currentRevision;
        if (Number.isFinite(loadedMs) && currentRevision > 0) {
          // Only changes isNewer keeps matter here, so stop paging once older ones begin.
          const log = await client.getChanges(channelId, 0, isNewer);
          if (cancelled) return false;
          if (!log.success) throw new Error(log.error);
          const entries = log.entries ?? [];
          revision.current = newestRevision(entries, currentRevision);
          const arrived = remoteEntries(entries.filter(isNewer), self);
          if (arrived.length > 0) landed(arrived);
        }
        // Only once the catch-up read succeeded: a marker written first would make a retry skip it.
        writeSeen(channelId, currentRevision);
      } else if (currentRevision > seenMarker.lastSeenRevision) {
        const log = await client.getChanges(channelId, seenMarker.lastSeenRevision);
        if (cancelled) return false;
        if (!log.success) throw new Error(log.error);
        const entries = log.entries ?? [];
        revision.current = newestRevision(entries, currentRevision);
        setUnseen(mergeEntries([], remoteEntries(entries.filter((e) => !isNewer(e)), self)));
        const arrived = remoteEntries(entries.filter(isNewer), self);
        if (arrived.length > 0) landed(arrived);
      } else {
        revision.current = currentRevision;
      }
      started.current = true;
      setAvailable(true);
      return true;
    };

    const poll = async () => {
      const log = await readTick();
      if (cancelled) return;
      if (!log.success) throw new Error(log.error);
      const fresh = (log.entries ?? []).filter((e) => e.revision > revision.current);
      if (fresh.length === 0) return;
      revision.current = newestRevision(fresh, revision.current);
      const remote = remoteEntries(fresh, self);
      if (remote.length > 0) landed(remote);
    };

    const schedule = () => {
      clearTimeout(timer);
      if (!cancelled && !outdated) timer = setTimeout(() => void tick(), pollMs ?? pollDelay(isVisible(), failures));
    };

    const tick = async () => {
      if (cancelled || inFlight || outdated) return;
      inFlight = true;
      try {
        if (started.current) {
          await poll();
        } else if (!(await start())) {
          return; // the store is not configured (or we left): nothing to poll
        }
        failures = 0;
        if (!cancelled) setNowMs(Date.now());
      } catch (error) {
        // A new version was deployed: this tab's actions are gone, so polling again cannot work.
        if (reportActionError(error)) outdated = true;
        failures += 1;
      } finally {
        inFlight = false;
      }
      schedule();
    };

    const onVisibility = () => {
      if (!isVisible() || cancelled) return;
      clearTimeout(timer);
      void tick();
    };

    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      if (started.current) writeSeen(channelId, revision.current);
      void client.leave(channelId).catch(() => undefined);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', leave);
    void tick();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [channelId, client, pollMs, writeSeen]);

  useEffect(() => {
    if (toast === null || hold || !Number.isFinite(toastMs)) return;
    const timer = setTimeout(() => setToast(null), toastMs);
    return () => clearTimeout(timer);
  }, [toast, toastMs, hold]);

  const markSeen = useCallback(() => {
    setUnseen([]);
    if (started.current) writeSeen(channelId, revision.current);
  }, [channelId, writeSeen]);

  const changes = useMemo(
    () => toWorkspaceChanges(unseen, activities, nowMs, markSeen),
    [unseen, activities, nowMs, markSeen],
  );
  const editing = useMemo(() => editingByItem(presence, selfId), [presence, selfId]);
  const others = useMemo(() => otherPeople(presence, selfId), [presence, selfId]);

  return { available, changes, editing, others, toast: hold ? null : (toast?.text ?? null), markSeen };
}
