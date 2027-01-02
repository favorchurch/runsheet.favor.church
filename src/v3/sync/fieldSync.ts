import type { LastEditor, SaveFieldResult } from '@/lib/v3/plan/types';
import { reportActionError } from '@/v3/recovery/appUpdate';
import type { RowSyncState } from '@/v3/ui';

/**
 * Field save engine (SPEC "Sync states"): the save a step of Undo or Redo writes a cell through in Cards. The
 * editor and the grid work on the runsheet's draft (runsheet 542) and never write here.
 *
 * Every value written is kept per activity field. After a short pause it is sent to saveField with the
 * value the client loaded as `baseValue`, one request per field at a time. A field reads as saved
 * only once the server confirmed the value now on screen: an edit made while a save is in flight is
 * sent again after it, a conflict waits for the person's decision, and a failure keeps the text and
 * waits for Retry (or the next write). Nothing here touches React; see useFieldSync.
 */

export type FieldSaveState =
  /** Waiting for its short pause before it is sent. */
  | 'pending'
  /** Sent, waiting for the server. */
  | 'saving'
  /** The server confirmed this value. */
  | 'saved'
  /** The server refused it or could not be reached. Retry or keep typing. */
  | 'failed'
  /** Someone else changed the field since it was loaded: Keep mine or Use theirs. */
  | 'conflict'
  /** Offline: kept on this device, sent on reconnect. */
  | 'local'
  /** Fails a client check (empty title, bad duration): kept, not sent. */
  | 'invalid';

export interface FieldEntry {
  key: string;
  itemId: number;
  /** Canonical Rock attribute key. */
  field: string;
  /** What the person has on screen. */
  value: string;
  /** While `value` fails a client check: the last value that passed, which the plan keeps showing. */
  lastValid?: string;
  /** The value the server holds as far as this client knows; sent as baseValue. */
  base: string | null;
  /** The plan's value when the first edit was made, to tell a reloaded plan from a stale one. */
  loaded: string;
  state: FieldSaveState;
  theirs?: string;
  by?: LastEditor | null;
  error?: string;
  /** When the server last confirmed a value for this field (ms since epoch). */
  savedAt?: number;
  /** The last send never reached the server: sent again on reconnect. */
  unreachable?: boolean;
  /** Song this key was set for (SONGKEYS only), when supplied. */
  songItemId?: number | null;
}

export interface FieldSaveRequest {
  itemId: number;
  field: string;
  baseValue: string | null;
  value: string;
  /** Song this key was set for (SONGKEYS only), when supplied. */
  songItemId?: number | null;
}

export type FieldSaveTransport = (request: FieldSaveRequest) => Promise<SaveFieldResult>;

export interface FieldSyncOptions {
  save: FieldSaveTransport;
  /** Pause after the last keystroke before a field is sent. */
  debounceMs?: number;
  online?: boolean;
  /** A reason the value cannot be sent, or null. */
  validate?: (field: string, value: string) => string | null;
  now?: () => number;
}

export interface FieldSyncSnapshot {
  entries: ReadonlyMap<string, FieldEntry>;
  /** The latest server confirmation in this session. */
  lastSavedAt: number | null;
  online: boolean;
}

export interface FieldSync {
  /** Records what the person typed. `loaded` is the plan's current value for the field. */
  edit(itemId: number, field: string, value: string, loaded: string, base?: string | null, songItemId?: number | null): void;
  /**
   * Puts `value` in a failed field and sends it against `base`. For an engine whose sends can fail: a send
   * that got no answer may or may not have landed, and the field cannot read as saved until Rock says so.
   */
  resend?(key: string, value: string, base: string): void;
  /** Sends failed fields again (one field, or all). */
  retry(key?: string): void;
  keepMine(key: string): void;
  useTheirs(key: string): void;
  /** Sends every waiting field now instead of after the pause. */
  flush(): void;
  setOnline(online: boolean): void;
  /** Forgets fields of activities that are no longer in the plan (deleted here). */
  retain(itemIds: ReadonlySet<number>): void;
  /**
   * Forgets confirmed fields the plan has moved past (reloaded with our value or a later one), so the
   * plan is the truth from then on, even if it later returns to the value first loaded.
   */
  settle(movedPast: (entry: FieldEntry) => boolean): void;
  getSnapshot(): FieldSyncSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
  /**
   * Undoes dispose when the same engine is mounted again (React strict mode in next dev mounts,
   * cleans up and mounts again with the same refs). Fields that were waiting to be sent are scheduled again.
   */
  resume(): void;
}

export function fieldKey(itemId: number, field: string): string {
  return `${itemId}|${field}`;
}

const SENDABLE: ReadonlySet<FieldSaveState> = new Set(['pending', 'failed', 'local']);

export function createFieldSync(options: FieldSyncOptions): FieldSync {
  const debounceMs = options.debounceMs ?? 600;
  const now = options.now ?? Date.now;
  const entries = new Map<string, FieldEntry>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The value each field has in flight, with a token so a forgotten request is ignored. */
  const inFlight = new Map<string, { value: string; token: number }>();
  const listeners = new Set<() => void>();
  let online = options.online ?? true;
  let lastSavedAt: number | null = null;
  let token = 0;
  let disposed = false;
  let snapshot: FieldSyncSnapshot = { entries: new Map(), lastSavedAt, online };

  const emit = () => {
    snapshot = { entries: new Map(entries), lastSavedAt, online };
    for (const listener of listeners) listener();
  };

  const cancel = (key: string) => {
    const timer = timers.get(key);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(key);
  };

  const schedule = (key: string) => {
    cancel(key);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        void send(key);
      }, debounceMs),
    );
  };

  /** The state a field takes after an edit or a reconnect, before it is sent. */
  const waiting = (): FieldSaveState => (online ? 'pending' : 'local');

  async function send(key: string): Promise<void> {
    const entry = entries.get(key);
    if (disposed || !entry || !SENDABLE.has(entry.state)) return;
    // Never send a value that fails a client check (it waits as invalid until it is fixed).
    const invalid = options.validate?.(entry.field, entry.value) ?? null;
    if (invalid) {
      cancel(key);
      entries.set(key, { ...entry, state: 'invalid', error: invalid, lastValid: entry.lastValid ?? entry.base ?? entry.loaded });
      emit();
      return;
    }
    // One request per field: the reply sends again when the value moved on meanwhile.
    if (inFlight.has(key)) return;
    if (!online) {
      entries.set(key, { ...entry, state: 'local' });
      emit();
      return;
    }

    cancel(key);
    const sent = entry.value;
    const mine = ++token;
    inFlight.set(key, { value: sent, token: mine });
    entries.set(key, { ...entry, state: 'saving', error: undefined });
    emit();

    let result: SaveFieldResult | null = null;
    try {
      result = await options.save({
        itemId: entry.itemId,
        field: entry.field,
        baseValue: entry.base,
        value: sent,
        ...(entry.songItemId !== undefined ? { songItemId: entry.songItemId } : {}),
      });
    } catch (error) {
      reportActionError(error);
      result = null;
    }

    if (inFlight.get(key)?.token !== mine) return;
    inFlight.delete(key);
    const current = entries.get(key);
    if (disposed || !current) return;
    // Edited into a value that cannot be sent, or waiting on a decision: only a confirmation moves its base.
    const held = current.state === 'invalid' || current.state === 'conflict';

    if (!result) {
      if (held) return;
      entries.set(key, {
        ...current,
        state: online ? 'failed' : 'local',
        error: online ? 'Could not reach the server.' : undefined,
        unreachable: true,
      });
    } else if (result.status === 'saved') {
      const at = now();
      lastSavedAt = at;
      const confirmed: FieldEntry = { ...current, base: result.value, savedAt: at, theirs: undefined, by: undefined, error: undefined, unreachable: undefined };
      if (current.value === sent) {
        entries.set(key, { ...confirmed, state: 'saved' });
      } else if (held) {
        entries.set(key, confirmed);
      } else {
        entries.set(key, { ...confirmed, state: waiting() });
        if (online) schedule(key);
      }
    } else if (result.status === 'conflict') {
      cancel(key);
      entries.set(key, { ...current, state: 'conflict', theirs: result.theirs, by: result.by, error: undefined });
    } else if (!held) {
      entries.set(key, { ...current, state: 'failed', error: result.error, unreachable: undefined });
    }
    emit();
  }

  return {
    edit(itemId, field, value, loaded, typedFrom, songItemId) {
      const key = fieldKey(itemId, field);
      const found = entries.get(key);
      // A confirmed value the plan has since moved past (reloaded with it, or with a later edit by
      // someone else): the reloaded value is the new starting point, as if nothing had been typed.
      // An explicit base (`typedFrom`) or changed `songItemId` on a settled entry also starts fresh.
      const prev =
        found &&
        found.state === 'saved' &&
        !inFlight.has(key) &&
        (found.loaded !== loaded ||
          (typedFrom !== undefined && typedFrom !== found.base) ||
          (songItemId !== undefined && found.songItemId !== songItemId))
          ? undefined
          : found;
      if (!prev && value === loaded && (typedFrom === undefined || typedFrom === value)) {
        if (found) {
          entries.delete(key);
          emit();
        }
        return;
      }

      // A restored edit is sent against the value it was typed from, so a change made since still asks.
      const base = prev ? prev.base : typedFrom !== undefined ? typedFrom : loaded;
      const invalid = options.validate?.(field, value) ?? null;
      const lastValid = invalid ? (prev ? (prev.lastValid ?? prev.value) : loaded) : undefined;
      let state: FieldSaveState;
      if (prev?.state === 'conflict') state = 'conflict';
      else if (invalid) state = 'invalid';
      else if (value === base && !inFlight.has(key)) state = 'saved';
      else state = waiting();

      entries.set(key, {
        key,
        itemId,
        field,
        value,
        lastValid,
        base,
        loaded: prev ? prev.loaded : loaded,
        state,
        theirs: prev?.theirs,
        by: prev?.by,
        error: invalid ?? undefined,
        savedAt: prev?.savedAt,
        unreachable: prev?.unreachable,
        ...(songItemId !== undefined ? { songItemId } : prev?.songItemId !== undefined ? { songItemId: prev.songItemId } : {}),
      });
      if (state === 'pending') schedule(key);
      else cancel(key);
      emit();
    },

    resend(key, value, base) {
      const entry = entries.get(key);
      // Offline, a save that got no answer waits as 'local'.
      if (!entry || (entry.state !== 'failed' && !(entry.state === 'local' && entry.unreachable))) return;
      entries.set(key, { ...entry, value, base, state: waiting(), error: undefined, unreachable: undefined });
      schedule(key);
      emit();
    },

    retry(key) {
      const keys = key ? [key] : [...entries.keys()];
      for (const k of keys) {
        const entry = entries.get(k);
        if (entry && (entry.state === 'failed' || entry.state === 'local')) {
          entries.set(k, { ...entry, state: waiting() });
          void send(k);
        }
      }
      emit();
    },

    keepMine(key) {
      const entry = entries.get(key);
      if (!entry || entry.state !== 'conflict') return;
      const invalid = options.validate?.(entry.field, entry.value) ?? null;
      // Their value becomes the base, so the next save knowingly replaces it.
      entries.set(key, {
        ...entry,
        base: entry.theirs ?? entry.base,
        state: invalid ? 'invalid' : waiting(),
        theirs: undefined,
        by: undefined,
        error: invalid ?? undefined,
      });
      emit();
      if (!invalid) void send(key);
    },

    useTheirs(key) {
      const entry = entries.get(key);
      if (!entry || entry.state !== 'conflict' || entry.theirs === undefined) return;
      cancel(key);
      // Their value is what the server holds: nothing to send.
      entries.set(key, { ...entry, value: entry.theirs, lastValid: undefined, base: entry.theirs, state: 'saved', theirs: undefined, by: undefined, error: undefined });
      emit();
    },

    flush() {
      for (const [key, entry] of entries) if (entry.state === 'pending') void send(key);
    },

    setOnline(next) {
      if (next === online) return;
      online = next;
      for (const [key, entry] of entries) {
        // Back online: send what waited on this device, and what failed only because the network was gone.
        if (next && (entry.state === 'local' || (entry.state === 'failed' && entry.unreachable))) {
          entries.set(key, { ...entry, state: 'pending' });
        } else if (!next && entry.state === 'pending') {
          cancel(key);
          entries.set(key, { ...entry, state: 'local' });
        }
      }
      emit();
      if (next) for (const [key, entry] of entries) if (entry.state === 'pending') void send(key);
    },

    retain(itemIds) {
      let changed = false;
      for (const [key, entry] of entries) {
        if (!itemIds.has(entry.itemId)) {
          cancel(key);
          inFlight.delete(key);
          entries.delete(key);
          changed = true;
        }
      }
      if (changed) emit();
    },

    settle(movedPast) {
      let changed = false;
      for (const [key, entry] of entries) {
        if (entry.state === 'saved' && !inFlight.has(key) && !timers.has(key) && movedPast(entry)) {
          entries.delete(key);
          changed = true;
        }
      }
      if (changed) emit();
    },

    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      // Leaving the service before a step of Undo has left (Home, Roster, Back) must not lose it:
      // what still waits is sent now, before the engine shuts down.
      for (const [key, entry] of [...entries]) if (entry.state === 'pending') void send(key);
      disposed = true;
      for (const key of [...timers.keys()]) cancel(key);
      listeners.clear();
    },

    resume() {
      if (!disposed) return;
      disposed = false;
      for (const [key, entry] of entries) {
        // A save that was in flight at dispose and answered while disposed was never recorded: send it
        // again (Rock answers "already saved" if it landed).
        if (entry.state === 'saving' && !inFlight.has(key)) entries.set(key, { ...entry, state: 'pending' });
        if (entries.get(key)?.state === 'pending' && !inFlight.has(key)) schedule(key);
      }
    },
  };
}

export type SyncSummary =
  | { kind: 'saved'; at: number | null }
  | { kind: 'saving' }
  /** `retryable`: how many of them Retry can send (an empty title cannot be sent until it is fixed). */
  | { kind: 'failed'; count: number; retryable: number }
  | { kind: 'conflict'; count: number }
  | { kind: 'offline'; waiting: number };

/**
 * The header chip (SPEC sync table). Offline first, then decisions, then failures, then saving.
 * "Saved" only when every field on screen has been confirmed by the server.
 */
export function summarize(snapshot: FieldSyncSnapshot): SyncSummary {
  let conflict = 0;
  let failed = 0;
  let retryable = 0;
  let busy = 0;
  for (const entry of snapshot.entries.values()) {
    if (entry.state === 'conflict') conflict += 1;
    else if (entry.state === 'failed' || entry.state === 'invalid') {
      failed += 1;
      if (entry.state === 'failed') retryable += 1;
    }
    else if (entry.state !== 'saved') busy += 1;
  }
  if (!snapshot.online) return { kind: 'offline', waiting: conflict + failed + busy };
  if (conflict > 0) return { kind: 'conflict', count: conflict };
  if (failed > 0) return { kind: 'failed', count: failed, retryable };
  if (busy > 0) return { kind: 'saving' };
  return { kind: 'saved', at: snapshot.lastSavedAt };
}

export type FieldMark = 'saving' | 'local' | 'notSaved' | null;

/** What a field label shows: a value not stored yet reads "Changed", one Rock did not take "Not saved". */
export function fieldMark(entry: FieldEntry | undefined): FieldMark {
  if (!entry) return null;
  switch (entry.state) {
    case 'pending':
    case 'saving':
      return 'saving';
    case 'local':
      return 'local';
    case 'failed':
      return 'notSaved';
    default:
      return null;
  }
}

/** The mark each timeline row carries: the worst state among its fields. */
export function rowMarks(snapshot: FieldSyncSnapshot): Record<number, RowSyncState> {
  const rank: Record<RowSyncState, number> = { saving: 1, local: 2, notSaved: 3 };
  const marks: Record<number, RowSyncState> = {};
  for (const entry of snapshot.entries.values()) {
    let mark: RowSyncState | null = null;
    if (entry.state === 'failed' || entry.state === 'invalid' || entry.state === 'conflict') mark = 'notSaved';
    else if (entry.state === 'local') mark = 'local';
    else if (entry.state === 'pending' || entry.state === 'saving') mark = 'saving';
    if (mark && (!marks[entry.itemId] || rank[mark] > rank[marks[entry.itemId]])) marks[entry.itemId] = mark;
  }
  return marks;
}

/** A cell or field the person still has to act on: tinted in the grid. */
export function needsAttention(entry: FieldEntry | undefined): boolean {
  return entry?.state === 'failed' || entry?.state === 'invalid' || entry?.state === 'conflict';
}
