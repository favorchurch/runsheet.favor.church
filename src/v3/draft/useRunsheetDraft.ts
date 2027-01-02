'use client';

/**
 * The draft of the open runsheet (runsheet 542): changes join it, the device keeps a copy at every
 * change, and only `save` sends anything. With several tabs, one holds the draft. With Save and Cancel
 * off it never touches the device.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DraftConflict, SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { CachedServicePlan, OfflineIdentity } from '@/v3/offline/types';
import { offlineKey } from '@/v3/offline/store';
import { OUTDATED_CHANGE, reportActionError } from '@/v3/recovery/appUpdate';
import { retime } from '@/v3/workspace/model';
import { DRAFT_MAX_AGE_MS, getDraftDevice, type DeviceResult, type DraftDevice, type DraftRecord, type DraftView, type ToldTime } from './device/store';
import { keep as keepDraft, keptDraft, unkeep } from './kept';
import type { ReadLegacy } from './legacy';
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
  typedOver,
  undoDraft,
  type ConflictPick,
  type DraftOp,
  type RunsheetDraft,
  type TypedOver,
} from './model';
import { getDraftTabs, type DraftNotice, type DraftTabs } from './tabs';

/** How the last Save ended, until the next change. */
export type SaveOutcome =
  | { status: 'saved' }
  | { status: 'review' }
  | { status: 'partial'; stored: number; notStored: number }
  /** `error` is unset when no answer came: Rock may hold some of it. `outdated`: the tab must be reloaded first. */
  | { status: 'failed'; error?: string; outdated?: boolean };

export interface DraftSnapshot<P extends CachedServicePlan> {
  /** The plan the draft stands on: the server's, with what Saves have stored since. */
  plan: P;
  draft: RunsheetDraft;
  /** False until the device copy has been read: nothing can be changed before that. */
  ready: boolean;
  /** A draft kept from an earlier visit, or held by another tab, waiting for Continue or Discard. */
  found: { draft: RunsheetDraft; view: DraftView; updatedAt: string; told?: ToldTime } | null;
  /** Another tab has taken this draft: nothing is changed or sent here until it is saved or discarded there. */
  moved: boolean;
  saving: boolean;
  outcome: SaveOutcome | null;
  /** The last device read or write that did not work. */
  deviceError: 'blocked' | 'failed' | null;
  /**
   * The draft is on the device, or there is nothing of it to keep. False until a write of it has worked, where
   * the last one did not, and for a draft that is kept nowhere.
   */
  kept: boolean;
}

export interface DraftControllerOptions<P extends CachedServicePlan> {
  plan: P;
  /** Null for a person whose draft is not kept. */
  identity: OfflineIdentity | null;
  view: DraftView;
  send: (input: SaveDraftInput) => Promise<SaveDraftResult>;
  /** Opens the device copy, or null to keep none. */
  device: (() => Promise<DraftDevice>) | null;
  /** The other tabs, where the browser has a way to them. */
  tabs?: DraftTabs | null;
  /** What the version before Save and Cancel left on the device. */
  legacy?: ReadLegacy;
}

/**
 * The times of a draft that older changes just joined. `updatedAt` starts its fourteen days; `said` is what the
 * found dialog tells where that is not when the person typed.
 */
function timesOf(record: DraftRecord | null, offlineAt: string | null, textsJoined: boolean): { updatedAt: string; said?: ToldTime } {
  const now = new Date().toISOString();
  // Texts carry no time of their own: they are found now, and typed earlier.
  if (textsJoined) return { updatedAt: now, said: { at: now, unknown: true } };
  if (record?.told?.unknown) return { updatedAt: record.updatedAt, said: record.told };
  const typed = [record ? (record.told?.at ?? record.updatedAt) : null, offlineAt].filter((at): at is string => Boolean(at)).sort().pop();
  if (!typed) return { updatedAt: now };
  // Kept longer than a draft lives: its fourteen days start now, and it still says when it was typed.
  return Date.now() - Date.parse(typed) < DRAFT_MAX_AGE_MS ? { updatedAt: typed } : { updatedAt: now, said: { at: typed } };
}

/** A device record as a draft again: Undo history and server answers are not kept. */
const revived = (record: DraftRecord): RunsheetDraft => ({ ...record.draft, past: [], future: [], reported: [] });

/** A browser that has not answered for its storage by then is taken to have none: editing never waits for it. */
const DEVICE_WAIT_MS = 5_000;

export function createDraftController<P extends CachedServicePlan>(options: DraftControllerOptions<P>) {
  const { identity, send } = options;
  const channelId = options.plan.channelId;
  const open = identity ? options.device : null;
  const tabs = open ? (options.tabs ?? null) : null;
  /** Names this draft among the tabs. */
  const key = identity ? offlineKey(identity, channelId) : '';
  /** This tab wrote or took the kept draft. */
  let held = false;
  let taking = false;
  let view = options.view;
  let received: P = options.plan;
  /** A plan that arrived during a Save, taken once it has answered. */
  let waiting: P | null = null;
  let device: Promise<DraftDevice> | null = null;
  let loading: Promise<void> | null = null;
  let writes: Promise<void> = Promise.resolve();
  /** When the person last changed the draft: a newer plan or a view switch writes it too. */
  let changedAt: string | undefined;
  /** A write of this draft has worked: it is on the device. */
  let onDevice = false;
  /** How often the draft has gone empty. An answer to an earlier write says nothing of what comes after. */
  let emptyings = 0;
  /** What the found dialog is to say of the time instead, until the person changes the draft. */
  let told: ToldTime | undefined;
  const listeners = new Set<() => void>();
  let state: DraftSnapshot<P> = {
    plan: options.plan,
    draft: createDraft(options.plan),
    ready: !open,
    found: null,
    moved: false,
    saving: false,
    outcome: null,
    deviceError: null,
    kept: Boolean(open),
  };

  const keptAs = (draft: RunsheetDraft, deviceError: DraftSnapshot<P>['deviceError']) =>
    Boolean(open) && deviceError === null && (onDevice || draftCount(draft) === 0);

  const set = (patch: Partial<DraftSnapshot<P>>) => {
    const next = { ...state, ...patch };
    state = { ...next, kept: keptAs(next.draft, next.deviceError) };
    for (const listener of listeners) listener();
  };

  /** A device read or write has answered. Drawn again only where the words on screen change. */
  const deviceFailed = (result: DeviceResult) => {
    // Held by another tab is not a fault of the device, and a browser without storage stays without it.
    const deviceError = state.deviceError === 'blocked' ? 'blocked' : result.ok || result.reason === 'taken' ? null : result.reason;
    if (!result.ok && result.reason !== 'taken') onDevice = false;
    if (deviceError !== state.deviceError || keptAs(state.draft, deviceError) !== state.kept) set({ deviceError });
  };

  const openCopy = () => (device ??= open!());
  const alone = <T>(name: string, work: () => Promise<T>) => (tabs ? tabs.alone(`${name}|${key}`, work) : work());

  /** An empty draft whose row ids run on: the screen may still map the earlier ones to stored rows. */
  const emptied = (): RunsheetDraft => ({ ...createDraft(state.plan), nextId: state.draft.nextId });

  /** The draft is another tab's now. */
  const give = () => {
    held = false;
    onDevice = false;
    set({ moved: true, found: null, outcome: null, draft: emptied() });
  };

  /** Shows the draft another tab has written, instead of a second one here. */
  const offer = async () => {
    const record = await (await openCopy()).load(identity!, channelId);
    const draft = record ? rebaseDraft(state.plan, revived(record)) : null;
    if (!record || !draft || draftCount(draft) === 0) return set({ found: null });
    set({ found: { draft, view: record.view, updatedAt: record.updatedAt, told: record.told }, draft: emptied() });
  };

  /** Writes run one after another, so an older draft never lands on a newer one. */
  const persist = (draft: RunsheetDraft) => {
    if (!open || !identity || state.moved) return;
    const written = view;
    const at = changedAt;
    const said = told;
    const empty = draftCount(draft) === 0;
    if (empty) {
      emptyings += 1;
      onDevice = false;
    }
    const since = emptyings;
    writes = writes.then(async () => {
      try {
        const copy = await openCopy();
        const result = await alone('write', () => (empty ? copy.remove(identity, channelId, tabs?.id) : copy.save(identity, draft, written, at, tabs?.id, said)));
        if (!result.ok && result.reason === 'taken') {
          if (held) give();
          else await offer();
          return;
        }
        if (result.ok && since === emptyings) onDevice = !empty;
        deviceFailed(result);
        if (!result.ok) return;
        held = !empty;
        tabs?.post(key, empty ? 'removed' : 'written');
      } catch {
        deviceFailed({ ok: false, reason: 'failed' });
      }
    });
  };

  const hear = (what: DraftNotice) => {
    if (what === 'removed') {
      if (state.moved || state.found) set({ moved: false, found: null });
    } else if (what === 'taken') {
      if (held || state.found || draftCount(state.draft) > 0) give();
    } else if (state.ready && !state.moved && !state.saving && draftCount(state.draft) === 0) {
      void offer().catch(() => deviceFailed({ ok: false, reason: 'failed' }));
    }
  };

  const editable = () => state.ready && !state.found && !state.moved && !state.saving;

  /** Takes a changed draft, and writes it. */
  const change = (draft: RunsheetDraft) => {
    if (draft === state.draft) return false;
    changedAt = new Date().toISOString();
    told = undefined;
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
    // A prep start stored since that read (issue 543): the times move, and nothing else is taken from it.
    else if (plan.loadedAt === state.plan.loadedAt && plan.serviceStartMinutes !== state.plan.serviceStartMinutes) {
      standOn({
        ...state.plan,
        serviceStart: plan.serviceStart,
        serviceStartMinutes: plan.serviceStartMinutes,
        activities: retime(state.plan.activities, plan.serviceStartMinutes),
      });
    }
  };

  /** The device answered too late: what it says now is for the next visit. */
  let late = false;
  /**
   * Puts what the older version kept into the kept draft, once, and returns the draft to offer. The old copies
   * go only after the device holds the new one.
   */
  const takeLegacy = async (copy: DraftDevice, record: DraftRecord | null): Promise<DraftRecord | null> => {
    const old = options.legacy ? await options.legacy(identity!, channelId).catch(() => null) : null;
    if (!old || late) return record;
    // A tab that holds the draft gives it up here, so that it does not write over what is added.
    if (tabs && record?.holder && record.holder !== tabs.id) {
      await alone('write', () => copy.take(identity!, channelId, tabs.id));
      tabs.post(key, 'taken');
    }
    const joined = old.merge(state.plan, record ? revived(record) : createDraft(state.plan));
    const merged = rebaseDraft(state.plan, joined.draft);
    const { updatedAt, said } = timesOf(record, old.updatedAt, joined.texts.some((cell) => cell in merged.edits.cells));
    const offered = record?.view ?? 'table';
    if (draftCount(merged) > 0) {
      const written = await alone('write', () => copy.save(identity!, merged, offered, updatedAt, tabs?.id, said));
      if (!late) deviceFailed(written);
      if (written.ok) await old.clear().catch(() => undefined);
    } else {
      await old.clear().catch(() => undefined);
    }
    if (draftCount(merged) === 0) return record;
    return { version: 1, personId: identity!.personId, campus: identity!.campus, channelId, view: offered, updatedAt, draft: merged, told: said };
  };

  /** Continue, or what follows a Discard, on the draft as it is now. `record`: it as another tab left it. */
  const resume = (kept: RunsheetDraft, keptView: DraftView, record?: DraftRecord) => {
    if (record) {
      changedAt = record.updatedAt;
      told = record.told;
    }
    view = keptView;
    // Read from the device, so it is there.
    onDevice = true;
    const draft = rebaseDraft(state.plan, { ...kept, nextId: Math.min(kept.nextId, state.draft.nextId) });
    set({ found: null, moved: false, draft });
    persist(draft);
  };

  /**
   * Takes the found draft from whichever tab holds it, once that tab is not sending it, and runs `then` on it
   * as the device has it. Gone from the device: it was saved or discarded there.
   */
  const takeFound = (then: (record: DraftRecord | null) => void): Promise<void> => {
    taking = true;
    return alone('send', async () => {
      const copy = await openCopy();
      const record = await alone('write', () => copy.take(identity!, channelId, tabs!.id));
      if (!record) return set({ found: null });
      held = true;
      tabs!.post(key, 'taken');
      then(record);
    })
      .catch(() => then(null))
      .finally(() => {
        taking = false;
      });
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** The view the draft was last changed in. */
    view: (): DraftView => view,
    /** Settles once every write asked for so far has been tried. */
    written: () => writes,

    /** Hears the other tabs. Returns the way to stop. */
    listen: (): (() => void) => (tabs ? tabs.listen(key, hear) : () => undefined),

    /** Reads the device copy, once. */
    load(): Promise<void> {
      if (!open || !identity) return Promise.resolve();
      const read = async () => {
        try {
          const copy = await openCopy();
          if (late) return;
          if (copy.blocked) deviceFailed({ ok: false, reason: 'blocked' });
          const record = await takeLegacy(copy, await copy.load(identity, channelId));
          if (late) return;
          if (record) {
            const draft = rebaseDraft(state.plan, revived(record));
            changedAt = record.updatedAt;
            told = record.told;
            if (draftCount(draft) > 0) return set({ ready: true, found: { draft, view: record.view, updatedAt: record.updatedAt, told } });
            const removed = await copy.remove(identity, channelId);
            if (late) return;
            deviceFailed(removed);
          }
        } catch {
          if (late) return;
          deviceFailed({ ok: false, reason: 'failed' });
        }
        set({ ready: true });
      };
      loading ??= new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          late = true;
          // Nothing asks this device again, so a Save does not wait for it either.
          device = Promise.reject(new Error('The device did not answer.'));
          device.catch(() => undefined);
          deviceFailed({ ok: false, reason: 'failed' });
          set({ ready: true });
          resolve();
        }, DEVICE_WAIT_MS);
        void read().finally(() => {
          clearTimeout(timer);
          resolve();
        });
      });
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
    confirm(activities: P['activities'], replaced: readonly TypedOver[] = []) {
      if (state.saving) return;
      if (replaced.length > 0) state = { ...state, draft: typedOver(state.draft, replaced) };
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
      const exchange = async (): Promise<SaveDraftResult | null> => {
        if (tabs) {
          // Sent only while this tab still holds it. The notice of a takeover can come after the lock does.
          await writes;
          const record = await openCopy()
            .then((copy) => copy.load(identity!, channelId))
            .catch(() => null);
          if (record?.holder && record.holder !== tabs.id && !state.moved && !state.found) give();
          if (state.moved || state.found) {
            set({ saving: false });
            return null;
          }
        }
        let result: SaveDraftResult | null = null;
        try {
          result = await send(input);
        } catch (error) {
          if (reportActionError(error)) {
            // The server does not know this call, so none of it was written: the draft is as before it (issue 795).
            // An earlier Save that got no answer may still have been. A draft another tab took stays there.
            if (!state.moved) {
              const unsure = before.unanswered.length > 0;
              set({ saving: false, outcome: { status: 'failed', outdated: true, ...(unsure ? {} : { error: OUTDATED_CHANGE }) }, draft: before });
              persist(before);
            }
          } else set({ saving: false, outcome: { status: 'failed' } });
        }
        if (state.moved) {
          set({ saving: false });
        } else if (result?.status === 'failed') {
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
        // Another tab waits to take the draft until the device has the answer.
        if (tabs) await writes;
        const arrived = waiting;
        waiting = null;
        if (arrived) rebase(arrived);
        return result;
      };
      return tabs ? alone('send', exchange) : exchange();
    },

    /** A promise while the draft is taken from another tab; at once otherwise. */
    continueFound(): Promise<void> | void {
      const { found } = state;
      if (!found || taking) return;
      if (!tabs) return resume(found.draft, found.view);
      return takeFound((record) => (record ? resume(revived(record), record.view, record) : resume(found.draft, found.view)));
    },
    discardFound(): Promise<void> | void {
      if (!state.found || taking) return;
      const drop = () => {
        set({ found: null });
        persist(state.draft);
      };
      return tabs ? takeFound(drop) : drop();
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
  /** The other tabs; the browser's when unset. */
  tabs?: DraftTabs | null;
  /** What the version before Save and Cancel left on the device. */
  legacy?: ReadLegacy;
  /** The draft outlives this screen while the person is on another service of the day (issue 670). */
  keep?: boolean;
}

/** The send of the screen that shows a draft, or showed it last. */
const sends = new WeakMap<object, (input: SaveDraftInput) => Promise<SaveDraftResult>>();

export function useRunsheetDraft<P extends CachedServicePlan>({ plan, identity, view, send, device, tabs, legacy, keep = false }: UseRunsheetDraftOptions<P>) {
  const legacyRef = useRef(legacy);
  legacyRef.current = legacy;
  const personId = identity?.personId;
  const campus = identity?.campus;

  // One controller per runsheet and person. A newer plan or another view reaches it below.
  const keepKey = keep && personId !== undefined && campus !== undefined ? offlineKey({ personId, campus }, plan.channelId) : null;
  const { controller, returned } = useMemo(
    () => {
      const held = keepKey === null ? undefined : (keptDraft(keepKey) as DraftController<P> | undefined);
      if (held) return { controller: held, returned: held.view() };
      const made: DraftController<P> = createDraftController<P>({
        plan,
        identity: personId === undefined || campus === undefined ? null : { personId, campus },
        view,
        send: (input) => sends.get(made)!(input),
        device: () => (device ? Promise.resolve(device) : getDraftDevice()),
        tabs: tabs === undefined ? getDraftTabs() : tabs,
        legacy: async (who, channelId) => (legacyRef.current ? legacyRef.current(who, channelId) : null),
      });
      return { controller: made, returned: null };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan.channelId, personId, campus, device, tabs],
  );
  useLayoutEffect(() => void sends.set(controller, send));
  const { channelId } = plan;
  useLayoutEffect(() => {
    if (keepKey === null) return;
    unkeep(keepKey);
    return () => keepDraft(keepKey, channelId, controller);
  }, [controller, keepKey, channelId]);
  // A draft that was kept stands on the plan as it was then: the new reading comes before the first paint.
  useLayoutEffect(() => {
    if (returned) controller.setPlan(plan);
  }, [controller, returned, plan]);
  useEffect(() => controller.listen(), [controller]);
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

  /** `returned`: the view this draft was left in, when it was kept through a switch. */
  return { ...snapshot, ...shown, controller, returned };
}
