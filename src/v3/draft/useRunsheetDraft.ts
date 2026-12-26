'use client';

/**
 * The draft of the open runsheet (runsheet 542): changes join it, the device keeps a copy at every
 * change, and only `save` sends anything. With Save and Cancel off it never touches the device.
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DraftConflict, SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { CachedServicePlan, OfflineIdentity } from '@/v3/offline/types';
import { getDraftDevice, type DeviceResult, type DraftDevice, type DraftRecord, type DraftView } from './device/store';
import {
  applyDraft,
  createDraft,
  draftCellMarks,
  draftConflicts,
  draftCount,
  draftErrors,
  draftPlan,
  draftRowMarks,
  dropDraft,
  markSent,
  rebaseDraft,
  redoDraft,
  resolveConflict,
  revertDraft,
  takeAnswer,
  toSaveInput,
  undoDraft,
  type ConflictPick,
  type DraftOp,
  type RunsheetDraft,
} from './model';
import { useSaveCancel } from './switch';

/** How the last Save ended, until the next change. */
export type SaveOutcome =
  | { status: 'saved' }
  | { status: 'review' }
  | { status: 'partial'; stored: number; notStored: number }
  /** `error` is unset when no answer came: Rock may hold some of it. */
  | { status: 'failed'; error?: string };

export interface DraftSnapshot<P extends CachedServicePlan> {
  /** The plan the draft stands on: the server's, with what Saves have stored since. */
  plan: P;
  draft: RunsheetDraft;
  /** False until the device copy has been read: nothing can be changed before that. */
  ready: boolean;
  /** A draft kept from an earlier visit, waiting for Continue or Discard. */
  found: { draft: RunsheetDraft; view: DraftView; updatedAt: string } | null;
  saving: boolean;
  outcome: SaveOutcome | null;
  /** The last device read or write that did not work. */
  deviceError: 'blocked' | 'failed' | null;
}

export interface DraftControllerOptions<P extends CachedServicePlan> {
  plan: P;
  /** Null for a person whose draft is not kept. */
  identity: OfflineIdentity | null;
  view: DraftView;
  send: (input: SaveDraftInput) => Promise<SaveDraftResult>;
  /** Opens the device copy, or null to keep none. */
  device: (() => Promise<DraftDevice>) | null;
}

export function createDraftController<P extends CachedServicePlan>(options: DraftControllerOptions<P>) {
  const { identity, send } = options;
  const channelId = options.plan.channelId;
  const open = identity ? options.device : null;
  let view = options.view;
  let received: P = options.plan;
  /** A plan that arrived during a Save, taken once it has answered. */
  let waiting: P | null = null;
  let device: Promise<DraftDevice> | null = null;
  let loading: Promise<void> | null = null;
  let writes: Promise<void> = Promise.resolve();
  /** When the person last changed the draft: a newer plan or a view switch writes it too. */
  let changedAt: string | undefined;
  const listeners = new Set<() => void>();
  let state: DraftSnapshot<P> = {
    plan: options.plan,
    draft: createDraft(options.plan),
    ready: !open,
    found: null,
    saving: false,
    outcome: null,
    deviceError: null,
  };

  const set = (patch: Partial<DraftSnapshot<P>>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const deviceFailed = (result: DeviceResult) => {
    const deviceError = result.ok ? null : result.reason;
    if (deviceError !== state.deviceError) set({ deviceError });
  };

  /** Writes run one after another, so an older draft never lands on a newer one. */
  const persist = (draft: RunsheetDraft) => {
    if (!open || !identity) return;
    const written = view;
    const at = changedAt;
    writes = writes.then(async () => {
      try {
        const copy = await (device ??= open());
        deviceFailed(draftCount(draft) === 0 ? await copy.remove(identity, channelId) : await copy.save(identity, draft, written, at));
      } catch {
        deviceFailed({ ok: false, reason: 'failed' });
      }
    });
  };

  const editable = () => state.ready && !state.found && !state.saving;

  /** Takes a changed draft, and writes it. */
  const change = (draft: RunsheetDraft) => {
    if (draft === state.draft) return false;
    changedAt = new Date().toISOString();
    set({ outcome: null, draft });
    persist(draft);
    return true;
  };

  /** The draft on another reading of the plan. */
  const standOn = (plan: P) => {
    const before = state.draft;
    const draft = rebaseDraft(plan, before);
    set({ plan, draft });
    // Also when the plan leaves nothing: the kept copy goes then.
    if (draftCount(before) > 0 || draftCount(draft) > 0) persist(draft);
  };

  const rebase = (plan: P) => {
    // Only a later read says something new. The same read handed over again, in a new object, must
    // not undo what a Save has stored since.
    if (plan.loadedAt > state.plan.loadedAt) standOn(plan);
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** Settles once every write asked for so far has been tried. */
    written: () => writes,

    /** Reads the device copy, once. */
    load(): Promise<void> {
      if (!open || !identity) return Promise.resolve();
      loading ??= (async () => {
        try {
          const copy = await (device ??= open());
          const record: DraftRecord | null = await copy.load(identity, channelId);
          if (record) {
            const kept: RunsheetDraft = { ...record.draft, past: [], future: [], reported: [] };
            const draft = rebaseDraft(state.plan, kept);
            changedAt = record.updatedAt;
            if (draftCount(draft) > 0) return set({ ready: true, found: { draft, view: record.view, updatedAt: record.updatedAt } });
            deviceFailed(await copy.remove(identity, channelId));
          }
        } catch {
          deviceFailed({ ok: false, reason: 'failed' });
        }
        set({ ready: true });
      })();
      return loading;
    },

    setPlan(plan: P) {
      if (plan === received) return;
      received = plan;
      if (state.saving) waiting = plan;
      else rebase(plan);
    },

    setView(next: DraftView) {
      if (next === view) return;
      view = next;
      if (draftCount(state.draft) > 0) persist(state.draft);
    },

    /** False when the change did not apply. */
    apply(op: DraftOp, opts?: { step?: string }): boolean {
      return editable() && change(applyDraft(state.plan, state.draft, op, opts));
    },
    /** Cancel: the whole draft, or one row's changes. Undo brings them back. */
    drop(id?: number): boolean {
      return editable() && change(dropDraft(state.plan, state.draft, id));
    },
    undo(): boolean {
      return editable() && change(undoDraft(state.plan, state.draft));
    },
    redo(): boolean {
      return editable() && change(redoDraft(state.plan, state.draft));
    },
    resolve(conflict: DraftConflict, pick: ConflictPick): boolean {
      return editable() && change(resolveConflict(state.plan, state.draft, conflict, pick));
    },
    /** Drops what was changed since `mark`, an earlier `getSnapshot().draft`. */
    revert(mark: RunsheetDraft): boolean {
      return editable() && change(revertDraft(state.plan, state.draft, mark));
    },

    /**
     * Values stored at once since the plan was read (Undo and Redo in Cards): the plan here holds them too, so
     * the draft stands on them. The plan's `loadedAt` stays, so the next read of the server still lands.
     */
    confirm(activities: P['activities']) {
      if (state.saving) return;
      standOn({ ...state.plan, activities });
    },

    /**
     * The one send. Null when nothing was sent. `around` runs as an answer that stored something is taken in:
     * it calls `publish` and does the caller's own update with it, so the two can be drawn together.
     */
    async save(around?: (result: Extract<SaveDraftResult, { items: unknown }>, publish: () => void) => void): Promise<SaveDraftResult | null> {
      if (!editable()) return null;
      const before = state.draft;
      if (draftErrors(state.plan, before).length > 0 || draftConflicts(state.plan, before).length > 0) return null;
      const input = toSaveInput(state.plan, before);
      if (!input) return null;
      // Kept as sent while it is on its way: the page can close before the answer.
      const sending = markSent(before);
      set({ outcome: null, saving: true, draft: sending });
      persist(sending);
      let result: SaveDraftResult | null = null;
      try {
        result = await send(input);
      } catch {
        set({ saving: false, outcome: { status: 'failed' } });
      }
      if (result?.status === 'failed') {
        // Nothing was written.
        const { draft } = takeAnswer(state.plan, before, result);
        set({ saving: false, outcome: { status: 'failed', error: result.error }, draft });
        persist(draft);
      } else if (result) {
        const answer = takeAnswer(state.plan, before, result);
        const stored = result.items.filter((item) => item.state === 'stored').length;
        const outcome: SaveOutcome =
          result.status === 'partial' ? { status: 'partial', stored, notStored: result.items.length - stored } : { status: result.status };
        // Draft row ids run on: the screen still knows the stored rows by the ids they had.
        const left = { ...answer.draft, nextId: Math.min(answer.draft.nextId, before.nextId) };
        const publish = () => set({ saving: false, outcome, plan: answer.plan, draft: left });
        if (around) around(result, publish);
        else publish();
        persist(left);
      }
      const arrived = waiting;
      waiting = null;
      if (arrived) rebase(arrived);
      return result;
    },

    continueFound() {
      const { found } = state;
      if (!found) return;
      view = found.view;
      const draft = rebaseDraft(state.plan, found.draft);
      set({ found: null, draft });
      persist(draft);
    },
    discardFound() {
      if (!state.found) return;
      set({ found: null });
      persist(state.draft);
    },
  };
}

export type DraftController<P extends CachedServicePlan> = ReturnType<typeof createDraftController<P>>;

export interface UseRunsheetDraftOptions<P extends CachedServicePlan> {
  plan: P;
  identity: OfflineIdentity | null;
  view: DraftView;
  send: (input: SaveDraftInput) => Promise<SaveDraftResult>;
  /** The device copy; this page's own when unset. */
  device?: DraftDevice;
}

export function useRunsheetDraft<P extends CachedServicePlan>({ plan, identity, view, send, device }: UseRunsheetDraftOptions<P>) {
  const on = useSaveCancel();
  const sendRef = useRef(send);
  sendRef.current = send;
  const personId = identity?.personId;
  const campus = identity?.campus;

  // One controller per runsheet and person. A newer plan or another view reaches it below.
  const controller = useMemo(
    () =>
      createDraftController<P>({
        plan,
        identity: personId === undefined || campus === undefined ? null : { personId, campus },
        view,
        send: (input) => sendRef.current(input),
        device: on ? () => (device ? Promise.resolve(device) : getDraftDevice()) : null,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan.channelId, personId, campus, on, device],
  );
  useEffect(() => void controller.load(), [controller]);
  useEffect(() => controller.setPlan(plan), [controller, plan]);
  useEffect(() => controller.setView(view), [controller, view]);

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const shown = useMemo(() => {
    const { plan: base, draft } = snapshot;
    return {
      /** The plan with the draft on it. */
      shownPlan: draftPlan(base, draft),
      count: draftCount(draft),
      conflicts: draftConflicts(base, draft),
      errors: draftErrors(base, draft),
      rowMarks: draftRowMarks(base, draft),
      cellMarks: draftCellMarks(base, draft),
      canUndo: draft.past.length > 0,
      canRedo: draft.future.length > 0,
    };
  }, [snapshot]);

  return { ...snapshot, ...shown, controller };
}
