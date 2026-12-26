'use client';

import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from 'react';
import type { PendingWork } from '@/v3/live-edit/finishMessage';
import { createPortal } from 'react-dom';
import { type PlanActionFailure, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { BulkGrid } from '@/v3/bulk/BulkGrid';
import { legacyChanges } from '@/v3/draft/legacy';
import { useSaveCancel } from '@/v3/draft/switch';
import { ActivityEditor } from '@/v3/editor/ActivityEditor';
import type { EditorServices } from '@/v3/editor/types';
import { pendingWork, useShownSongs } from '@/v3/editor/useActivityEditing';
import { rowMarks, summarize, type FieldEntry, type FieldSaveTransport, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, isLocalValueCurrent, storedValue } from '@/v3/sync/overlay';
import { SyncChip } from '@/v3/sync/SyncChip';
import { useFieldSync } from '@/v3/sync/useFieldSync';
import { clearUnsaved, loadUnsaved, saveUnsaved, siteStorage, unsavedFrom, unsavedKey, type UnsavedEdit } from '@/v3/sync/unsavedStore';
import { Toast, type MenuItem, type RowSyncState } from '@/v3/ui';
import { ServiceWorkspace, type ServiceWorkspaceProps, type WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceActions, WorkspaceSong } from '@/v3/workspace/types';
import { useOnline } from '@/v3/workspace/useOnline';
import {
  createDraft,
  describeDraft,
  draftPlan,
  isDraftEmpty,
  mergeLateChanges,
  untouchedLeftovers,
  mergeStoredDraft,
  pendingCount,
  recordField,
} from './draft';
import { createDraftSync } from './draftSync';
import { AccessChangedSheet, ReviewSheet } from './ReconcileSheets';
import { applyDecisions, syncDraft, type OfflineTransport, type PrepareValue, type SyncOutcome } from './reconcile';
import { getOfflineStore, toCachedServicePlan, type OfflineStore } from './store';
import { AlertStrip, OfflineStrip } from './Strips';
import { useSlowSaves, useSlowSync } from './useSlowSaves';
import { formatClockTime } from './time';
import type { CachedServicePlan, ConflictChoice, OfflineDraft, OfflineIdentity } from './types';

const TOAST_MS = 8_000;
const CACHE_PAUSE_MS = 1_000;
const NO_HISTORY = { recorded: false, reason: 'unchanged' } as const;

/** Server bindings: the live save path, the structural writes, and reconnect reconciliation. */
export interface OfflineServer extends OfflineTransport {
  saveField: FieldSaveTransport;
  actions: WorkspaceActions;
  /** Sanitises a value before it leaves the browser (rich text). */
  prepare?: PrepareValue;
}

export interface OfflineWorkspaceProps
  extends Pick<
    ServiceWorkspaceProps,
    | 'title'
    | 'time'
    | 'sub'
    | 'campus'
    | 'backHref'
    | 'changes'
    | 'roleOptions'
    | 'onChangeRole'
    | 'initial'
    // T22 (A16): the real route composes this workspace with T21's edit visit and T12's awareness.
    | 'entry'
    | 'live'
    | 'date'
    | 'globalTime'
    | 'onPickService'
    | 'picked'
    | 'presence'
    | 'headerTools'
    | 'flash'
    | 'editing'
    | 'onEditingChange'
    | 'compare'
    | 'focusActivityId'
    | 'navigate'
    // Runsheet 542: Save and Cancel.
    | 'draft'
    | 'onDraftChange'
  > {
  plan: ServicePlan | CachedServicePlan;
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  identity: OfflineIdentity;
  server: OfflineServer;
  /** When the plan was last confirmed by the server. Defaults to the plan's loadedAt. */
  confirmedAt?: string;
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  /** The device store; defaults to IndexedDB. */
  store?: OfflineStore | Promise<OfflineStore>;
  /** Keep a copy of this plan for reading offline. False when the plan itself came from the device. */
  cachePlan?: boolean;
  services?: EditorServices;
  /** Today's services on the campus, for the Runsheet tab's title picker (ServiceWorkspace's `services`). */
  todayServices?: ServiceWorkspaceProps['services'];
  /** Set to a function that sends values still in their typing pause (before the page moves on). */
  flushRef?: MutableRefObject<(() => void) | undefined>;
  moreItems?: MenuItem[];
  debounceMs?: number;
  /** Fixtures: start from these offline changes instead of the device's, with the review open. */
  initialDraft?: OfflineDraft | null;
  initialSheet?: boolean;
  initialEditingId?: number;
}

/** Header menu entries that need a connection (SPEC: export, history, service delete). */
const NEEDS_CONNECTION = /^(pdf|export|history|delete|compare|copy|duplicate)/i;

/** Marks the menu entries that cannot work offline as disabled, saying why. */
export function offlineMenuItems(items: MenuItem[] | undefined, offline: boolean): MenuItem[] | undefined {
  if (!items || !offline) return items;
  return items.map((item) =>
    NEEDS_CONNECTION.test(item.id)
      ? {
          ...item,
          disabled: true,
          onSelect: undefined,
          label: (
            <>
              {item.label}
              <span className="v3-off-menu-why"> · Needs a connection</span>
            </>
          ),
        }
      : item,
  );
}

/**
 * The plan with every value the server already confirmed in this session laid in as the stored
 * value, plus unsent values' bases: what an offline copy may treat as last confirmed.
 */
function confirmedPlan(plan: CachedServicePlan, snapshot: FieldSyncSnapshot): CachedServicePlan {
  if (snapshot.entries.size === 0) return plan;
  const detailKey = detailColumnKey(plan.columns);
  const confirmed = new Map<string, FieldEntry>();
  for (const entry of snapshot.entries.values()) {
    const activity = plan.activities.find((a) => a.id === entry.itemId);
    if (activity && isLocalValueCurrent(entry, activity, detailKey) && entry.base !== null) {
      confirmed.set(entry.key, { ...entry, value: entry.base, state: 'local' });
    }
  }
  if (confirmed.size === 0) return plan;
  const shown = applyLocalEdits(plan.activities, { entries: confirmed, lastSavedAt: null, online: false }, plan);
  const activities = shown.map((activity) => {
    const fields = { ...activity.fields };
    for (const entry of confirmed.values()) if (entry.itemId === activity.id) fields[entry.field] = entry.value;
    return { ...activity, fields };
  });
  return { ...plan, activities };
}

function needsConnection(what: string): Promise<PlanActionFailure> {
  return Promise.resolve({
    status: 'failed',
    reason: 'rejected',
    error: `${what} needs a connection.`,
  });
}

/**
 * The service workspace with offline reading, offline editing and reconnect reconciliation
 * (SPEC "Offline and reconciliation", M10, M22, M24 to M28).
 *
 * Online it saves as you type through the live engine and keeps a copy of the last confirmed plan on
 * the device (never preacher notes). Offline, or while changes wait to be reconciled, edits to text,
 * durations and order are kept on the device ("On this device only", "Saved on this device, not
 * synced") and survive a reload; adding, duplicating and deleting activities, people search, songs and
 * roles say they need a connection. Back online, clean changes sync at once and conflicts wait in
 * "Review offline changes".
 */
export function OfflineWorkspace(props: OfflineWorkspaceProps) {
  const { plan, identity, server } = props;
  const saveCancel = useSaveCancel();
  const channelId = plan.channelId;
  const browserOnline = useOnline();
  const online = props.offline === undefined ? browserOnline : !props.offline;
  /**
   * Runsheet 542: the draft holds what is not saved. The older offline changes, their sync and their strips give
   * way to it; the draft takes over what they had kept.
   */
  const drafting = saveCancel && props.draft !== undefined && plan.canEdit;

  // ---- device store -------------------------------------------------------------------------
  const storeSource = props.store;
  const personId = identity.personId;
  const storePromise = useMemo(
    () =>
      Promise.resolve(storeSource ?? getOfflineStore()).then(async (store) => {
        await store.ensureIdentity(personId);
        return store;
      }),
    [storeSource, personId],
  );

  const identityRef = useRef(identity);
  identityRef.current = identity;
  // Nothing is written to the device until its copy has been read: a change typed meanwhile would
  // otherwise replace that copy before it can be merged back in. What was typed is written once it has.
  const [copyRead] = useState(() => ({ done: props.initialDraft !== undefined }));
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const persist = useCallback(
    (next: OfflineDraft | null) => {
      if (!copyRead.done) return chain.current;
      chain.current = chain.current
        .then(() => storePromise)
        .then((store) => (next ? store.saveDraft(next) : store.deleteDraft(identityRef.current, channelId)))
        .catch(() => undefined);
      return chain.current;
    },
    [storePromise, channelId, copyRead],
  );

  // ---- offline changes ----------------------------------------------------------------------
  const [draft, setDraftState] = useState<OfflineDraft | null>(props.initialDraft ?? null);
  const draftRef = useRef(draft);
  const [loaded, setLoaded] = useState(props.initialDraft !== undefined);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const [sheet, setSheet] = useState(Boolean(props.initialSheet));
  const [toast, setToast] = useState<string | null>(null);

  const keep = useCallback(
    (next: OfflineDraft | null) => {
      // A change made while a review waits (offline, or not sent yet) goes out on the next sync.
      const pending =
        next && next.status === 'review' && (next.fields.length > 0 || next.moves.length > 0)
          ? { ...next, status: 'local' as const }
          : next;
      const value = pending && pending.status === 'local' && isDraftEmpty(pending) ? null : pending;
      draftRef.current = value;
      setDraftState(value);
      void persist(value);
      return value;
    },
    [persist],
  );

  // The plan the next offline change is made against: confirmed values included (set below).
  const baseRef = useRef<CachedServicePlan>(toCachedServicePlan(plan));
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const [draftSync] = useState(() =>
    createDraftSync(
      {
        start: () => createDraft(identityRef.current, channelId, baseRef.current),
        onChange: (next) => keepRef.current(next),
        keepEmpty: () => syncingRef.current,
      },
      props.initialDraft ?? null,
    ),
  );
  const draftSnapshot = useSyncExternalStore(draftSync.subscribe, draftSync.getSnapshot, draftSync.getSnapshot);

  /** Replaces the offline changes from outside the editor (loaded, synced, discarded). */
  const replaceDraft = useCallback(
    (next: OfflineDraft | null) => {
      const value = keep(next);
      draftSync.setDraft(value);
    },
    [keep, draftSync],
  );

  useEffect(() => {
    if (props.initialDraft !== undefined || drafting) return;
    let live = true;
    storePromise
      .then((store) => store.loadDraft(identityRef.current, channelId))
      .catch(() => null)
      .then((stored) => {
        if (!live) return;
        copyRead.done = true;
        if (stored) {
          // Typed before the device copy finished loading: kept on top of it, never instead of it.
          const merged = mergeStoredDraft(stored, draftRef.current);
          // Typed on top: kept like any change (a waiting review with new edits goes out again).
          if (merged !== stored) replaceDraft(merged);
          else {
            draftRef.current = merged;
            setDraftState(merged);
            draftSync.setDraft(merged);
          }
        } else if (draftRef.current) void persist(draftRef.current);
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [storePromise, channelId, draftSync, replaceDraft, persist, props.initialDraft, copyRead, drafting]);

  const { draft: host } = props;
  const legacy = useMemo(() => legacyChanges(() => storePromise), [storePromise]);
  const draftHost = useMemo(() => (drafting && host ? { ...host, legacy: host.legacy ?? legacy } : host), [drafting, host, legacy]);

  // Changes made offline go through reconciliation first; a pending review lets new edits go live.
  const holding = draft !== null && draft.status !== 'review';
  const mode: 'live' | 'draft' = !drafting && (!online || holding || syncing) ? 'draft' : 'live';
  const readOnly = draft?.status === 'access';

  const { slow: slowSaves, timedSave } = useSlowSaves(server.saveField);
  const slowSync = useSlowSync(syncing);
  const { sync: liveSync, snapshot: liveSnapshot } = useFieldSync({
    save: timedSave,
    online: online && mode === 'live',
    debounceMs: props.debounceMs,
  });

  const cachedPlan = useMemo(() => toCachedServicePlan(plan), [plan]);
  const basePlan = useMemo(() => confirmedPlan(cachedPlan, liveSnapshot), [cachedPlan, liveSnapshot]);
  baseRef.current = basePlan;

  // A review waiting for decisions holds no edits of its own, and editing goes on live meanwhile. Its
  // base follows what Rock confirmed, so a later offline change is shown and made against that.
  useEffect(() => {
    if (!loaded || syncing || draft?.status !== 'review' || draft.base === basePlan) return;
    if (draft.fields.length > 0 || draft.moves.length > 0) return;
    // A field card on an activity Rock no longer has is brought back from the old base: keep it.
    const held = new Set(basePlan.activities.map((a) => a.id));
    if (draft.review?.cards.some((card) => card.kind === 'field' && !held.has(card.itemId))) return;
    if (JSON.stringify(draft.base) === JSON.stringify(basePlan)) return;
    replaceDraft({ ...draft, base: basePlan });
  }, [loaded, syncing, draft, basePlan, replaceDraft]);

  // Going offline: what the live engine had not confirmed moves onto the device.
  useEffect(() => {
    if (mode !== 'draft') return;
    const unsent = [...liveSync.getSnapshot().entries.values()].filter((entry) => entry.state !== 'saved');
    if (unsent.length === 0) return;
    for (const entry of unsent) draftSync.edit(entry.itemId, entry.field, entry.value, entry.base ?? '');
    liveSync.retain(new Set());
  }, [mode, liveSync, draftSync]);

  // ---- offline reading copy -------------------------------------------------------------------
  const confirmedAt = useMemo(() => {
    const loadedAt = props.confirmedAt ?? plan.loadedAt;
    const saved = liveSnapshot.lastSavedAt;
    return saved !== null && saved > Date.parse(loadedAt) ? new Date(saved).toISOString() : loadedAt;
  }, [props.confirmedAt, plan.loadedAt, liveSnapshot.lastSavedAt]);

  const cachePlan = props.cachePlan ?? true;
  const { title, time, sub, songs: baseSongs } = props;
  // The first copy is written at once; later ones (each confirmed save) wait for typing to pause.
  const cachedOnce = useRef(false);
  useEffect(() => {
    if (!cachePlan || !online) return;
    const timer = window.setTimeout(
      () => {
        cachedOnce.current = true;
        void storePromise
          .then((store) =>
            store.savePlan(identityRef.current, {
              channelId,
              plan: basePlan,
              title,
              time,
              sub,
              songs: Object.fromEntries(Object.entries(baseSongs ?? {}).map(([id, list]) => [id, [...list]])),
              confirmedAt,
            }),
          )
          .catch(() => undefined);
      },
      cachedOnce.current ? CACHE_PAUSE_MS : 0,
    );
    return () => window.clearTimeout(timer);
  }, [cachePlan, online, storePromise, channelId, basePlan, title, time, sub, baseSongs, confirmedAt]);

  // ---- reconnect -----------------------------------------------------------------------------
  const prepare = server.prepare;
  /** Access that changed is tried once more per visit (on load), never in a loop. */
  const accessRetried = useRef(false);
  /** Counts discards, so a sync that was on its way when the person discarded cannot bring the changes back. */
  const discards = useRef(0);
  const settle = useCallback(
    (outcome: SyncOutcome, sent: OfflineDraft, asked: boolean) => {
      const current = draftSync.getDraft();
      let kept = mergeLateChanges(outcome.draft, sent, current, identityRef.current);
      for (const field of untouchedLeftovers(outcome.leftovers, sent, current)) {
        if (kept && kept.status !== 'review')
          kept = recordField(kept, {
            itemId: field.itemId,
            field: field.field,
            value: field.value,
            loaded: field.base ?? '',
          });
        else liveSync.edit(field.itemId, field.field, field.value, field.base ?? '');
      }
      // Refused for good: back to live editing, where the refusal shows as Not saved.
      for (const field of outcome.rejected) liveSync.edit(field.itemId, field.field, field.value, field.base ?? '');
      replaceDraft(kept);
      if (outcome.kind === 'synced' || outcome.kind === 'review') server.actions.refresh?.();
      if (outcome.kind === 'access') accessRetried.current = true;
      if (outcome.kind === 'synced') {
        setSheet(false);
        if (asked) setToast('Offline changes synced.');
        else if (outcome.synced > 0) setToast(`Back online. ${outcome.synced} ${outcome.synced === 1 ? 'change' : 'changes'} synced.`);
      }
    },
    [draftSync, liveSync, replaceDraft, server.actions],
  );

  const run = useCallback(
    /** `asked`: the person pressed Apply and sync or Try again (rather than reconnecting). */
    async (step: 'sync' | 'apply', asked: boolean) => {
      const sent = draftRef.current;
      if (!sent || syncingRef.current) return;
      const discardsAtStart = discards.current;
      const discarded = () => discards.current !== discardsAtStart;
      syncingRef.current = true;
      setSyncing(true);
      try {
        const outcome =
          step === 'sync'
            ? await syncDraft(sent, server, prepare)
            : await applyDecisions(sent, server, prepare, (progress) => {
                if (discarded()) return;
                // Only the review moves on here. Changes typed since Apply stay on the editor's draft
                // (settle sends them after the apply), so the decisions are recorded on top of them.
                const typed = draftSync.getDraft();
                const next = typed ? { ...typed, status: progress.status, review: progress.review, updatedAt: progress.updatedAt } : progress;
                draftRef.current = next;
                draftSync.setDraft(next);
                // Awaited: a restore goes out only once the device knows it was sent.
                return persist(next).then(() => undefined);
              }, discarded);
        // Discarded meanwhile: what was discarded stays gone. Show what Rock holds now.
        if (discarded()) server.actions.refresh?.();
        else settle(outcome, sent, asked);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [server, prepare, persist, settle, draftSync],
  );

  const status = draft?.status;
  useEffect(() => {
    if (!online || !loaded || syncingRef.current || !status) return;
    // Back online: send what was made offline. Access that changed is tried once more per visit.
    if (status === 'local') void run('sync', false);
    else if (status === 'access' && !accessRetried.current) {
      accessRetried.current = true;
      void run('sync', false);
    }
  }, [online, loaded, status, syncing, run]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const decide = (cardId: string, choice: ConflictChoice) => {
    const current = draftRef.current;
    if (!current?.review) return;
    // A restore that may have reached Rock stays "mine": keeping it deleted would leave the copy behind.
    if (current.review.restoring?.includes(cardId) && choice !== 'mine') return;
    replaceDraft({
      ...current,
      review: {
        ...current.review,
        decisions: { ...current.review.decisions, [cardId]: choice },
      },
    });
  };

  const tryAgain = () => {
    const current = draftRef.current;
    if (!current) return;
    // Changes still to send go first; decisions are applied once nothing else is waiting.
    const step = current.fields.length > 0 || current.moves.length > 0 || current.failedStage === 'sync' ? 'sync' : 'apply';
    void run(step, true);
  };

  const copy = async () => {
    const current = draftRef.current;
    if (!current) return;
    try {
      await navigator.clipboard.writeText(describeDraft(current, props.title));
      setToast('Changes copied as text.');
    } catch {
      setToast('Could not copy on this device. Your changes are still here.');
    }
  };

  const discard = () => {
    discards.current += 1;
    replaceDraft(null);
    setSheet(false);
    setToast('Offline changes discarded.');
    server.actions.refresh?.();
  };

  // ---- workspace props -------------------------------------------------------------------------
  const engine = mode === 'draft' ? draftSync : liveSync;
  const snapshot = mode === 'draft' ? draftSnapshot : liveSnapshot;
  const shownPlan: ServicePlan = useMemo(() => {
    // Access changed: show the plan others see; the changes stay on the device to copy or discard.
    if (mode === 'live' || readOnly) return plan;
    const source = draft ? draftPlan(draft) : basePlan;
    // Entitled preacher notes stay in memory for this visit; they are never written to the device.
    return 'preacherNotes' in plan && plan.preacherNotes ? { ...source, preacherNotes: plan.preacherNotes } : source;
  }, [mode, readOnly, plan, draft, basePlan]);

  const rowsRef = useRef<readonly PlanActivity[]>(shownPlan.activities);
  const shownRef = useRef<PlanActivity[]>(shownPlan.activities);
  const { serviceStartMinutes, columns } = shownPlan;
  const overlay = useCallback(
    (rows: PlanActivity[]) => {
      const shown = applyLocalEdits(rows, snapshot, {
        serviceStartMinutes,
        columns,
      });
      shownRef.current = shown;
      return shown;
    },
    [snapshot, serviceStartMinutes, columns],
  );
  const { songs, onSongPicked, onRows } = useShownSongs(shownPlan, baseSongs, snapshot);
  const onRowsChange = useCallback(
    (rows: readonly PlanActivity[]) => {
      rowsRef.current = rows;
      onRows(rows);
      if (mode === 'live') liveSync.retain(new Set(rows.map((row) => row.id)));
    },
    [mode, liveSync, onRows],
  );

  const rowSync = useMemo(() => {
    const marks: Record<number, RowSyncState> = rowMarks(snapshot);
    for (const move of draft?.moves ?? []) marks[move.itemId] ??= 'local';
    for (const card of draft?.review?.cards ?? []) marks[card.itemId] ??= 'local';
    return marks;
  }, [snapshot, draft]);


  const offlineActions = useMemo<WorkspaceActions>(
    () => ({
      addActivity: () => needsConnection('Adding activities'),
      duplicateActivity: () => needsConnection('Duplicating activities'),
      deleteActivity: () => needsConnection('Deleting activities'),
      restoreActivity: () => needsConnection('Undo'),
      moveActivity: async ({ itemId, direction }) => {
        const order = rowsRef.current.map((row) => row.id);
        // Recorded once the timeline has moved the row itself, so the move is applied once, not twice.
        window.setTimeout(() => draftSync.move(itemId, direction, order), 0);
        return { status: 'saved', itemId, history: NO_HISTORY };
      },
      refresh: () => undefined,
    }),
    [draftSync],
  );

  const [layout, setLayout] = useState<WorkspaceLayout>('timeline');

  // The editor and grid styles load with the editing feature, as in the live editor.
  useEffect(() => {
    import('@/v3/editor/styles').catch(() => undefined);
    import('./styles').catch(() => undefined);
  }, []);

  // Edits left unconfirmed when this service was last closed (or a save that kept failing) come back
  // as an offer, never silently. Offline edits live in the device draft, not here.
  const restoreKey = unsavedKey(personId, channelId);
  // Tied to the key it was read for, so a different service or person never inherits another's offer.
  const [restore, setRestore] = useState<{ key: string; edits: UnsavedEdit[] } | null>(null);
  const restorable = restore && restore.key === restoreKey ? restore.edits : null;
  useEffect(() => {
    // Offered with the draft instead (runsheet 542).
    if (drafting) return;
    const found = loadUnsaved(siteStorage(), restoreKey);
    const detailKey = detailColumnKey(plan.columns);
    // What the service already holds as typed was saved after all: nothing to offer.
    const open = found.filter((edit) => {
      const activity = plan.activities.find((a) => a.id === edit.itemId);
      return activity !== undefined && storedValue(activity as PlanActivity, edit.field, detailKey) !== edit.value;
    });
    if (open.length === 0) clearUnsaved(siteStorage(), restoreKey);
    setRestore({ key: restoreKey, edits: open });
    // Read once per service and person: the plan moves on as saves land.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreKey]);
  // Keep what is unconfirmed in this browser. An offer not yet answered stays stored beside it
  // (a field being edited again now wins over its older offer).
  const keptLive = useRef(false);
  useEffect(() => {
    // With a draft there is no offer here, but a step of Undo that is not confirmed is still kept. Nothing is
    // cleared that this visit did not write: the draft takes the older texts over.
    if (drafting) {
      const unconfirmed = unsavedFrom(liveSnapshot);
      if (unconfirmed.length === 0 && !keptLive.current) return;
      keptLive.current = unconfirmed.length > 0;
      saveUnsaved(siteStorage(), restoreKey, unconfirmed);
      return;
    }
    if (restorable === null) return;
    const live = unsavedFrom(liveSnapshot);
    const taken = new Set(live.map((edit) => `${edit.itemId}|${edit.field}`));
    saveUnsaved(siteStorage(), restoreKey, [...live, ...restorable.filter((edit) => !taken.has(`${edit.itemId}|${edit.field}`))]);
  }, [liveSnapshot, restorable, restoreKey, drafting]);
  const restoreEdits = () => {
    const detailKey = detailColumnKey(plan.columns);
    const entries = liveSync.getSnapshot().entries;
    for (const edit of restorable ?? []) {
      const activity = plan.activities.find((a) => a.id === edit.itemId);
      // Typed again this visit: what is on screen now is newer than the offer.
      if (!activity || entries.has(`${edit.itemId}|${edit.field}`)) continue;
      // Sent against the value it was typed from, so a change made since asks Keep mine or Use theirs.
      // Loaded is what the service holds now, so the screen keeps showing the restored value.
      const current = storedValue(activity as PlanActivity, edit.field, detailKey);
      liveSync.edit(edit.itemId, edit.field, edit.value, current, edit.base ?? current);
    }
    setRestore({ key: restoreKey, edits: [] });
  };
  const discardEdits = () => {
    clearUnsaved(siteStorage(), restoreKey);
    setRestore({ key: restoreKey, edits: [] });
  };

  const pending = pendingCount(draft);
  const openSheet = () => setSheet(true);
  // Read after mount so the server render and first paint agree (the viewer's clock).
  const [savedLabel, setSavedLabel] = useState<string>();
  useEffect(() => setSavedLabel(formatClockTime(confirmedAt) || undefined), [confirmedAt]);
  const reviewCount = draft?.review?.cards.length ?? 0;

  let chip: ReactNode;
  if (!online) chip = <SyncChip summary={{ kind: 'offline', waiting: pending }} onRetry={() => undefined} />;
  else if (syncing) chip = <SyncChip summary={{ kind: 'saving' }} onRetry={() => undefined} />;
  else if (draft?.status === 'access' || draft?.status === 'failed' || draft?.status === 'review') {
    const label = draft.status === 'access' ? 'Not sent' : reviewCount > 0 ? `${reviewCount} to review` : `${pending} not synced`;
    chip = (
      <button type="button" className="v3-sync v3-sync-bad v3-sync-btn" onClick={openSheet} aria-haspopup="dialog">
        <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
        {label}
      </button>
    );
  } else chip = <SyncChip summary={summarize(liveSnapshot)} savedAt={savedLabel} onRetry={() => liveSync.retry()} />;

  /** "1 change is not saved yet.", or the count for more. */
  const notSaved = (count: number) => (count === 1 ? '1 change is' : `${count} changes are`) + ' not saved yet.';

  // The strip sits inside the service header, under its bar, as the design shows. In the Table view the header
  // scrolls away, so the grid has a place for it under the header that stays at the top (issue 520, S1).
  const rootRef = useRef<HTMLDivElement>(null);
  const [stripHost, setStripHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // The header is remounted when the workspace switches between empty, timeline and bulk.
    const find = () => setStripHost(root.querySelector<HTMLElement>('.v3-bk-strip') ?? root.querySelector<HTMLElement>('.v3-ws-top'));
    find();
    const observer = new MutationObserver(find);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  // "Saving" scrolls away with that header, so a save that drags on is said in the strip. Only where the grid is what
  // shows: its place for the strip is drawn then and only then (ServiceWorkspace's inGrid), not in Cards or a compare.
  const slow = stripHost?.matches('.v3-bk-strip') ? slowSaves + (slowSync ? pending : 0) : 0;

  let strip: ReactNode = null;
  // With a draft the bar and the draft dialog say all of this (issue 542, H5).
  if (drafting) strip = null;
  else if (!online) {
    strip = (
      <OfflineStrip
        confirmedAt={confirmedAt}
        extra={
          plan.canEdit && !readOnly
            ? 'Edits stay on this device until you reconnect.'
            : 'Team views still work.'
        }
      />
    );
  } else if (draft?.status === 'access') {
    strip = (
      <AlertStrip icon="lock" action="Options" onAction={openSheet}>
        Your edit access changed while you were offline. Your offline changes were not sent.
      </AlertStrip>
    );
  } else if (draft?.status === 'failed') {
    strip = (
      <AlertStrip action="Review" onAction={openSheet}>
        Back online, but your offline changes could not be synced. Nothing was lost: they are saved on this device only.
      </AlertStrip>
    );
  } else if (draft?.status === 'review') {
    const synced = draft.review?.synced ?? 0;
    strip = (
      <AlertStrip action="Review" onAction={openSheet}>
        {synced > 0 ? `Back online. ${synced} of your offline changes synced. ` : 'Back online. '}
        {reviewCount} {reviewCount === 1 ? 'needs' : 'need'} your decision and {reviewCount === 1 ? 'is' : 'are'} saved on this device only.
      </AlertStrip>
    );
  } else if (plan.canEdit && !readOnly) {
    // A save failing now outranks an offer from an earlier visit: the offer comes back once it clears.
    const live = summarize(liveSnapshot);
    if (live.kind === 'failed') {
      strip = (
        <AlertStrip action={live.retryable > 0 ? 'Retry' : undefined} onAction={() => liveSync.retry()}>
          {notSaved(live.count)}{' '}
          {live.retryable > 0 ? 'Stay on this page until it says Saved.' : 'The server refused it: check the field and edit it again.'}
        </AlertStrip>
      );
    } else if (live.kind === 'conflict') {
      strip = (
        <AlertStrip>
          {live.count === 1 ? '1 change needs' : `${live.count} changes need`} your decision: someone else edited the same field. Open the activity to keep yours or use theirs.
        </AlertStrip>
      );
    } else if (slow > 0) {
      strip = <AlertStrip>{notSaved(slow)} Stay on this page until it says Saved.</AlertStrip>;
    } else if (restorable && restorable.length > 0) {
      strip = (
        <AlertStrip action="Restore unsaved changes" onAction={restoreEdits} secondaryAction="Discard" onSecondaryAction={discardEdits}>
          {restorable.length === 1 ? '1 change' : `${restorable.length} changes`} you made here earlier did not finish saving.
        </AlertStrip>
      );
    }
  }

  const editable = plan.canEdit && !readOnly;
  // What Finish editing reports as still on its way (SPEC 13.4): offline changes stay on the device.
  if (props.flushRef) props.flushRef.current = () => liveSync.flush();
  const pendingWorkNow: PendingWork = pending > 0 ? { kind: 'offline', count: pending } : pendingWork(snapshot);
  const editingProps: Partial<ServiceWorkspaceProps> = editable
    ? {
        sync: chip,
        rowSync,
        overlay,
        onRowsChange,
        fieldSync: engine,
        songs,
        // Bulk edit on every width (SPEC 13.5); the switch is in the workspace bar.
        layout,
        onLayoutChange: setLayout,
        pending: pendingWorkNow,
        flushSaves: () => liveSync.flush(),
        initialEditingId: props.initialEditingId,
        renderEditor: (activity, close) => (
          <ActivityEditor
            activity={activity}
            rows={shownRef.current}
            plan={shownPlan}
            snapshot={snapshot}
            sync={engine}
            online={drafting ? online : mode === 'live'}
            songs={songs[activity.id] ?? []}
            services={props.services}
            onSongPicked={onSongPicked}
            onClose={close}
          />
        ),
        renderBulk: (rows, controls) => (
          <BulkGrid
            rows={rows}
            plan={shownPlan}
            snapshot={snapshot}
            sync={engine}
            onAddActivity={controls.readOnly ? undefined : controls.addActivity}
            busy={controls.busy}
            readOnly={controls.readOnly}
            searchPeople={props.services?.searchPeople}
            searchSongs={props.services?.searchSongs}
            onSongPicked={onSongPicked}
            rowOps={controls.readOnly ? undefined : controls.rows}
            songs={songs}
          />
        ),
        // Offline with a draft, what is stored at once says it needs a connection.
        actions: mode === 'draft' || (drafting && !online) ? offlineActions : server.actions,
      }
    : plan.canEdit
      ? { sync: chip }
      : {
          // View-only people get the same Timeline / Table switch, the table read-only (#305); songs still show (issue 351 S3).
          layout,
          onLayoutChange: setLayout,
          renderBulk: (rows) => <BulkGrid rows={rows} plan={shownPlan} snapshot={snapshot} sync={engine} songs={baseSongs} readOnly />,
        };

  return (
    <div className="v3-off-ws" ref={rootRef}>
      <ServiceWorkspace
        plan={shownPlan}
        title={props.title}
        time={props.time}
        sub={props.sub}
        campus={props.campus}
        backHref={props.backHref}
        changes={props.changes}
        roleOptions={props.roleOptions}
        onChangeRole={online ? props.onChangeRole : undefined}
        moreItems={offlineMenuItems(props.moreItems, !online)}
        offline={!online}
        savedAt={savedLabel}
        initial={props.initial}
        songs={editable ? songs : baseSongs}
        entry={props.entry}
        live={props.live}
        date={props.date}
        globalTime={props.globalTime}
        services={props.todayServices}
        onPickService={props.onPickService}
        picked={props.picked}
        presence={props.presence}
        headerTools={props.headerTools}
        compare={online ? props.compare : undefined}
        focusActivityId={props.focusActivityId}
        navigate={props.navigate}
        flash={props.flash}
        editing={props.editing}
        onEditingChange={props.onEditingChange}
        draft={draftHost}
        onDraftChange={props.onDraftChange}
        {...editingProps}
      />
      {strip ? stripHost ? createPortal(strip, stripHost) : <div className="v3-off-strips">{strip}</div> : null}
      {draft && draft.status === 'access' ? (
        <AccessChangedSheet open={sheet} draft={draft} onClose={() => setSheet(false)} onCopy={() => void copy()} onDiscard={discard} />
      ) : draft && (draft.status === 'review' || draft.status === 'failed') ? (
        <ReviewSheet
          open={sheet}
          draft={draft}
          busy={syncing}
          onClose={() => setSheet(false)}
          onDecide={decide}
          onApply={draft.status === 'failed' ? tryAgain : () => void run('apply', true)}
          onCopy={() => void copy()}
          onDiscard={discard}
        />
      ) : null}
      {toast ? <Toast>{toast}</Toast> : null}
    </div>
  );
}
