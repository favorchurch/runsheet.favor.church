'use client';

/**
 * Save and Cancel in Cards and the Table (runsheet 542): the draft of the open runsheet, the rows with it laid
 * in, the activity editor over it, reordering, what the grid needs of it, and every way out asking first. It is
 * called above the view switch, so a change of view can be asked about. It changes nothing for someone who
 * may not edit.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { DraftConflict, SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { canonicalFieldKey } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, walkRows } from '@/lib/v3/plan/sections';
import type { SectionChange } from '@/lib/v3/sections/change/types';
import { sectionWords } from '@/lib/v3/sections/change/words';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { OtherServiceKeyResult, OtherServiceKeyTarget } from '@/v3/songs/key';
import { DURATION_HINT } from '@/v3/bulk/cells';
import type { TableDraft } from '@/v3/bulk/tableDraft';
import type { DraftDevice, DraftView } from '@/v3/draft/device/store';
import { getPending, holdScroll, keepEditing } from '@/v3/draft/leave/guard';
import { useLeaveGuard } from '@/v3/draft/leave/useLeaveGuard';
import type { ReadLegacy } from '@/v3/draft/legacy';
import { conflictKey, draftCellMarks, draftConflicts, draftCount, draftErrors, draftPlan, type DraftOp, type DraftWrite, type RunsheetDraft, type TypedOver } from '@/v3/draft/model';
import { reviewCards } from '@/v3/draft/review';
import type { DraftTabs } from '@/v3/draft/tabs';
import { DiscardedToast } from '@/v3/draft/ui/DiscardedToast';
import { DraftConflictNote, SaveFailedNote } from '@/v3/draft/ui/editorParts';
import { FoundDialog } from '@/v3/draft/ui/FoundDialog';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { MovedDialog } from '@/v3/draft/ui/MovedDialog';
import { pickOf, ReviewList, type ReviewPicks } from '@/v3/draft/ui/ReviewList';
import { MOVED_WORDS, type DraftBarState } from '@/v3/draft/ui/words';
import { useRunsheetDraft, type DraftController } from '@/v3/draft/useRunsheetDraft';
import { switchesTo } from '@/v3/service-day/day';
import type { EditorDraft } from '@/v3/editor/draftContext';
import { displayValue, fieldLabel } from '@/v3/offline/draft';
import { NEW_SECTION_TITLE } from '@/v3/sections/sheet/model';
import { titleToStored } from '@/v3/sync/values';
import type { OfflineIdentity } from '@/v3/offline/types';
import { sameFor, type CellSync } from '@/v3/sync/fieldCells';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { fieldKey, type FieldEntry, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { SyncChip, type DraftChipState } from '@/v3/sync/SyncChip';
import { retime } from '../model';
import { keysCovered, namesActivity } from '../otherEditor/shared';
import type { WorkspaceSong } from '../types';

/** What the route (or a fixture) gives the workspace so that it can keep and save a draft. */
export interface DraftHost {
  /** Whose draft the device keeps; null keeps none. */
  identity: OfflineIdentity | null;
  /** The one Save. */
  send: (input: SaveDraftInput) => Promise<SaveDraftResult>;
  /** The draft's new row `draftId` brings a removed activity back (the Apply list takes its removal off at Save). */
  broughtBack?: (saveKey: string, draftId: number, snapshot: ActivitySnapshot) => void;
  device?: DraftDevice;
  /** The other tabs; the browser's when unset. */
  tabs?: DraftTabs | null;
  /** What the version before Save and Cancel left on the device, offered once with the draft. */
  legacy?: ReadLegacy;
  /** The draft waits while the person is on another service of the day (issue 670). */
  keep?: boolean;
  /**
   * An editor over another screen: the other service's, from Compare. Its ways out ask about this draft only,
   * and a draft found later is left to that service's page.
   */
  over?: boolean;
  /** Fixtures: how long the Table's bar says "Saved". */
  savedMs?: number;
  /** Fixtures: runs once when the draft is ready, to put a scene on screen. */
  onReady?: (screen: DraftScreen) => void;
  /** Called when a key is set in this visit, so sibling service plans load lazily (K2). */
  onKeySet?: () => void;
  /** Other same-day services that have the same song and support SONGKEYS. */
  otherServiceKeyTargets?: (songItemId: number, itemId: number) => readonly OtherServiceKeyTarget[];
  /** Applies a key to another service through its own saveDraft, access check, and lock. */
  applyKeyToOtherService?: (target: OtherServiceKeyTarget, keys: string) => Promise<OtherServiceKeyResult>;
}

export interface DraftScreen {
  controller: DraftController<ServicePlan>;
  openEditor: (id: number) => void;
  startReorder: (id?: number) => void;
  moveBy: (id: number, delta: -1 | 1) => void;
  save: () => Promise<boolean>;
}

/** The parts of the reorder state the draft ends or starts. */
export interface ReorderHandle {
  active: boolean;
  /** The state holds moves of its own. */
  canUndo: boolean;
  start: (select?: number) => void;
  moveBy: (id: number, delta: -1 | 1) => void;
  finish: (announce?: boolean, saved?: boolean) => void;
}

export type StoredResult = Extract<SaveDraftResult, { items: unknown }>;

/** Without a route's host (a fixture, a test) the draft is kept nowhere, and a Save cannot store it. */
const NO_HOST: DraftHost = { identity: null, tabs: null, send: () => Promise.reject(new Error('No server to save to.')) };

export interface CardsDraftOptions {
  host: DraftHost | undefined;
  /** The plan as the server read it. */
  plan: ServicePlan;
  /** The rows the workspace holds: what is stored. */
  rows: PlanActivity[];
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  view: DraftView;
  offline: boolean;
  /** The field save engine, which Undo and Redo write through. */
  fieldSync?: CellSync;
  editingId: number | null;
  setEditingId: (next: number | null | ((current: number | null) => number | null)) => void;
  /** The workspace's one-write-at-a-time guard. */
  busyRef: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  /** A Save stored something: `before` is the draft it was made from, `snapshot` the fieldSync values on screen when the Save began. */
  onStored: (before: RunsheetDraft, result: StoredResult, snapshot?: FieldSyncSnapshot) => void;
  reorder: MutableRefObject<ReorderHandle | null>;
  openTable: () => void;
  openCards: () => void;
  /** The values a new activity of the Table starts with. */
  newRow: () => Record<string, string>;
}

interface Discarded {
  key: number;
  count: number;
  title?: string;
  /** The offer holds while the draft's history is still the one the discard left. */
  past: RunsheetDraft['past'];
  undo: () => void;
}

const nothing = () => undefined;

/** What the screens of one draft share: it can be left for another service and opened again with a Save on its way. */
interface DraftMemo {
  /** Rows a Save made: their draft ids still name them in what was asked before it. */
  made: Map<number, number>;
  /** Songs by the names this visit knows them by. */
  known: Map<number, WorkspaceSong>;
  /** The activity whose editor was open. */
  editing: number | null;
  /** The screen that is up now: a Save that ends hands it what was stored. */
  screen: Pick<CardsDraftOptions, 'onStored' | 'setEditingId'> | null;
}

const memos = new WeakMap<object, DraftMemo>();

function memoOf(controller: object): DraftMemo {
  let memo = memos.get(controller);
  if (!memo) memos.set(controller, (memo = { made: new Map(), known: new Map(), editing: null, screen: null }));
  return memo;
}

/**
 * A section change as the draft records it: one step, stored whole at its Save or not at all. `seen`: its base
 * values are what the person saw, so what someone else saves meanwhile is asked about and never written over.
 */
const sectionOp = ({ fields, insert, remove }: SectionChange, resolve: (id: number) => number, seen = false) => ({
  kind: 'section' as const,
  fields: fields.map(({ itemId, field, value, baseValue }) => ({ id: resolve(itemId), field, value, ...(seen ? { base: baseValue } : {}) })),
  ...(insert ? { insert: { beforeId: insert.beforeItemId === null ? null : resolve(insert.beforeItemId), title: insert.title, section: insert.section } } : {}),
  ...(remove ? { remove: { id: resolve(remove.itemId) } } : {}),
});

/** A new heading above `before` (null: at the end), named and with no set time. */
const newSection = (before: number | null): SectionChange => ({ fields: [], insert: { beforeItemId: before, title: titleToStored(NEW_SECTION_TITLE), section: { kind: 'none' } } });

/** A heading as an ordinary activity again. The draft takes its base from its own plan. */
const asActivity = (itemId: number): SectionChange => ({ fields: [{ itemId, field: SECTION_FIELD_KEY, baseValue: null, value: '' }] });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const LIBRARY_SONG = 'Song from the library';

/** The one stored or new row a draft is about, when it is about one row only. A new heading counts as one. */
function onlyRow(draft: RunsheetDraft): number | undefined {
  const { cells, added, placed, deleted, groups } = draft.edits;
  if (Object.keys(deleted).length > 0 || groups.some((group) => group.remove) || placed.some((place) => place.id > 0)) return undefined;
  const ids = new Set([
    ...Object.values(cells).map((cell) => cell.itemId),
    ...Object.keys(added).map(Number),
    ...groups.flatMap((group) => [...(group.insert ? [group.id] : []), ...group.fields.map((cell) => cell.itemId)]),
  ]);
  return ids.size === 1 ? [...ids][0] : undefined;
}

export function useCardsDraft(options: CardsDraftOptions) {
  const { plan, rows, songs, view, offline, editingId, setEditingId } = options;
  const host = options.host ?? NO_HOST;
  /** Every editor works on a draft (runsheet 542). */
  const on = plan.canEdit;
  const draftState = useRunsheetDraft<ServicePlan>({
    plan,
    identity: on ? host.identity : null,
    view,
    send: (input) => host.send(input),
    device: host.device,
    tabs: host.tabs,
    legacy: host.legacy,
    keep: host.keep,
  });
  const { controller, draft, plan: base, found, saving, outcome, ready, returned } = draftState;
  const memo = memoOf(controller);
  const moved = on && draftState.moved;
  const count = on ? draftState.count : 0;
  const dirty = on && count > 0 && found === null;
  /** The last Save got no answer (issue 786): the server may hold the changes. */
  const unanswered = outcome?.status === 'failed' && outcome.error === undefined;
  /** The last Save came from a tab older than the app (issue 795): nothing was written, and only a reload helps. */
  const outdated = outcome?.status === 'failed' && outcome.outdated === true;
  const conflicts = on ? draftState.conflicts : [];

  const latest = useRef(options);
  latest.current = options;
  const editingRef = useRef(editingId);
  editingRef.current = editingId;
  const made = useRef(memo.made);
  const resolve = (id: number) => made.current.get(id) ?? id;

  const [movedNotice, setMovedNotice] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [picks, setPicks] = useState<ReviewPicks>({});
  const [discarded, setDiscarded] = useState<Discarded | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** The Table's bar says "Saved" for a moment. */
  const [barSaved, setBarSaved] = useState(false);
  /** The cell the Table's Save stopped at. */
  const [invalid, setInvalid] = useState<TableDraft['invalid']>(null);
  /** Shared "just set" key state across Cards, Editor, Table line, and SongPicker (K2). */
  const [justSetKeys, setJustSetKeys] = useState<Record<number, { songItemId: number; keys: string }>>({});
  /** Changes of one cell between two seals are one step of the draft. */
  const sealed = useRef(0);
  const [last, setLast] = useState<StoredResult | null>(null);
  const [known] = useState(memo.known);
  for (const list of Object.values(songs ?? {})) for (const song of list) known.set(Number(song.id), song);
  // Undo and Redo in Cards store at once, through the field save. The draft and its editor stand on each value
  // while its write is under way, so what is typed next is typed over it, and go back when Rock did not take it.
  const { fieldSync } = options;
  /** By field: what Rock is known to hold, and what was laid onto the draft's plan. */
  // Another controller (another service, another person) knows of nothing laid.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const laid = useMemo(() => new Map<string, { stored: string; value: string }>(), [controller]);
  useEffect(() => {
    if (!on || !fieldSync) return;
    const follow = () => {
      const held = controller.getSnapshot().plan;
      const byId = new Map(held.activities.map((row) => [row.id, row]));
      const detailKey = detailColumnKey(held.columns);
      const values: Array<{ itemId: number; field: string; value: string }> = [];
      const replaced: TypedOver[] = [];
      for (const { key, itemId, field, value: written, loaded, state } of fieldSync.getSnapshot().entries.values()) {
        const row = byId.get(itemId);
        if (!row) continue;
        const current = storedValue(row, field, detailKey);
        const known = laid.get(key);
        // A later read of the plan that says something else wins.
        const mine = known && (current === known.value || current === known.stored) ? known : undefined;
        if (!mine && current !== loaded) continue;
        const stored = mine?.stored ?? current;
        const value = state === 'failed' || state === 'conflict' || state === 'invalid' ? stored : written;
        laid.set(key, { stored: state === 'saved' ? written : stored, value });
        if (value === current) continue;
        values.push({ itemId, field, value });
        // Laid before Rock confirmed it, and replaced now: what was typed over it is over the new one.
        if (mine && mine.value !== mine.stored) replaced.push({ itemId, field, from: current, to: value });
        if (field === SONG_FIELD_KEY || field === SONG_KEYS_FIELD_KEY) {
          setJustSetKeys((prev) => {
            const just = prev[itemId];
            if (!just) return prev;
            if (field === SONG_KEYS_FIELD_KEY && just.keys === value) return prev;
            const { [itemId]: _gone, ...rest } = prev;
            return rest;
          });
        }
      }
      confirmValues(values, replaced);
    };
    follow();
    return fieldSync.subscribe(follow);
    // confirmValues reads only the controller, which is listed. `base`: a read during a write is laid over again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, fieldSync, controller, laid, base]);
  /** A value a Save stored replaces what a step of Undo or Redo wrote there before: that write is forgotten. */
  const forgetWritten = (items: StoredResult['items']) => {
    const stored = new Set(items.flatMap(({ target, state }) => (target.kind === 'field' && state === 'stored' ? [fieldKey(target.itemId, canonicalFieldKey(target.field))] : [])));
    latest.current.fieldSync?.settle((entry) => {
      if (!stored.has(fieldKey(entry.itemId, canonicalFieldKey(entry.field)))) return false;
      laid.delete(entry.key);
      return true;
    });
  };
  /** A step of Undo or Redo is still being written: a Save waits for it, and is made over what it leaves. */
  const writing = () =>
    [...(latest.current.fieldSync?.getSnapshot().entries.values() ?? [])].some((entry) => entry.state === 'pending' || entry.state === 'saving');

  // A later read of the plan says its own time.
  useEffect(() => setSavedAt(null), [plan.loadedAt]);

  useEffect(() => {
    if (on) import('@/v3/draft/ui/styles').catch(nothing);
  }, [on]);

  /** The stored rows in the draft's order, with its new rows at their places. Drafted song and song keys show immediately. */
  const listRows = useMemo(() => {
    if (!on || draftCount(draft) === 0) return rows;
    const stored = new Map(rows.map((row) => [row.id, row]));
    const shown = draftPlan({ ...base, activities: rows }, draft).activities;
    return retime(
      shown.flatMap((row) => {
        if (row.id < 0) return [row];
        const original = stored.get(row.id);
        if (!original) return [];
        const hasSongDraft = draft.edits.cells[fieldKey(row.id, SONG_FIELD_KEY)] !== undefined;
        const hasKeyDraft = draft.edits.cells[fieldKey(row.id, SONG_KEYS_FIELD_KEY)] !== undefined;
        const hasTitleDraft = draft.edits.cells[fieldKey(row.id, TITLE_FIELD_KEY)] !== undefined;
        const origTitleKey = hasTitleDraft ? (titleKeys(original.titleText ?? '')?.text ?? '') : '';
        const nextTitleKey = hasTitleDraft ? (titleKeys(row.titleText ?? '')?.text ?? '') : '';
        const titleKeyChanged = hasTitleDraft && origTitleKey !== nextTitleKey;
        if (!hasSongDraft && !hasKeyDraft && !titleKeyChanged) return [original];
        const { songKeys: _old, ...rest } = original;
        return [
          {
            ...rest,
            ...(hasSongDraft ? { songItemId: row.songItemId } : {}),
            ...(row.songKeys ? { songKeys: row.songKeys } : {}),
            ...(hasTitleDraft ? { title: row.title, titleText: row.titleText } : {}),
            fields: {
              ...rest.fields,
              ...(hasSongDraft ? { [SONG_FIELD_KEY]: row.fields[SONG_FIELD_KEY] ?? '' } : {}),
              [SONG_KEYS_FIELD_KEY]: row.fields[SONG_KEYS_FIELD_KEY] ?? '',
              ...(hasTitleDraft ? { [TITLE_FIELD_KEY]: row.fields[TITLE_FIELD_KEY] ?? row.title } : {}),
            },
          },
        ];
      }),
      base.serviceStartMinutes,
    );
  }, [on, rows, base, draft]);

  const titleOf = (id: number): string => {
    const row = latest.current.rows.find((one) => one.id === id) ?? draftPlan(controller.getSnapshot().plan, controller.getSnapshot().draft).activities.find((one) => one.id === id);
    return row?.titleText ?? '';
  };

  const needsReview = (list: readonly DraftConflict[]) => list.some((conflict) => conflict.kind !== 'value' || conflict.itemId !== editingRef.current);

  const save = async (): Promise<boolean> => {
    if (!on) return true;
    while (writing()) await sleep(30);
    let state = controller.getSnapshot();
    if (state.saving) return false;
    if (draftCount(state.draft) === 0) return true;
    if (latest.current.offline || !state.ready || state.found) return false;
    const [error] = draftErrors(state.plan, state.draft);
    if (error) {
      // The editor shows its own words; the Table opens the cell.
      if (latest.current.view === 'table') {
        setInvalid((was) => ({ id: error.id, field: error.field, message: error.field === DURATION_FIELD_KEY ? DURATION_HINT : error.error, press: (was?.press ?? 0) + 1 }));
      }
      return false;
    }
    const clashes = draftConflicts(state.plan, state.draft);
    if (clashes.length > 0) {
      if (needsReview(clashes)) setReviewOpen(true);
      return false;
    }
    const { busyRef, setBusy } = latest.current;
    while (busyRef.current) await sleep(30);
    busyRef.current = true;
    setBusy(true);
    state = controller.getSnapshot();
    const before = state.draft;
    const seen = latest.current.fieldSync?.getSnapshot();
    let result: SaveDraftResult | null = null;
    try {
      result = await controller.save((answer, publish) => {
        for (const [ref, id] of Object.entries(answer.newIds)) made.current.set(-Number(ref.slice(1)), id);
        forgetWritten(answer.items);
        // Drawn in one go: a new activity is never for a moment in neither the draft nor the rows.
        flushSync(() => {
          publish();
          memo.screen?.onStored(before, answer, seen);
          memo.screen?.setEditingId((current) => (current === null ? null : resolve(current)));
        });
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    // Nothing was sent, or no answer came: the draft stands.
    if (!result || result.status === 'failed') return false;
    setLast(result);
    if (result.status === 'review') {
      // What the answer says they saved is what the plan holds now, so a pick settles it without a reload.
      takeTheirs(result.conflicts);
      if (needsReview(result.conflicts)) setReviewOpen(true);
      return false;
    }
    if (result.status !== 'saved') return false;
    setSavedAt(Date.now());
    if (latest.current.view === 'table') setBarSaved(true);
    setDiscarded(null);
    setReviewOpen(false);
    const reorder = latest.current.reorder.current;
    if (reorder?.active) reorder.finish(true, true);
    return true;
  };

  /** Lays values the server is known to hold onto the draft's plan. */
  function confirmValues(values: ReadonlyArray<{ itemId: number; field: string; value: string }>, replaced: readonly TypedOver[] = []) {
    if (values.length === 0) return;
    const held = controller.getSnapshot().plan;
    const byId = new Map(held.activities.map((row) => [row.id, row]));
    const entries = new Map<string, FieldEntry>();
    for (const { itemId, field, value } of values) {
      const row = byId.get(itemId);
      if (!row || storedValue(row, field, detailColumnKey(held.columns)) === value) continue;
      const key = fieldKey(itemId, field);
      entries.set(key, { key, itemId, field, value, base: value, loaded: '', state: 'local' });
    }
    if (entries.size === 0) return;
    const shown = applyLocalEdits(held.activities, { entries, lastSavedAt: null, online: true }, held);
    controller.confirm(
      shown.map((row) => {
        const fields = { ...row.fields };
        for (const entry of entries.values()) if (entry.itemId === row.id) fields[entry.field] = entry.value;
        return { ...row, fields };
      }),
      replaced,
    );
  }

  /** What a review says others saved, laid onto the draft's plan: values, places and deleted rows. */
  function takeTheirs(conflicts: readonly DraftConflict[]) {
    confirmValues(
      conflicts.flatMap(({ itemId, ...conflict }) =>
        conflict.kind === 'value'
          ? [{ itemId, field: conflict.field, value: conflict.theirs }]
          : conflict.kind === 'changed'
            ? conflict.changes.map((change) => ({ itemId, field: change.field, value: change.theirs }))
            : [],
      ),
    );
    const held = controller.getSnapshot().plan;
    let activities = held.activities;
    for (const conflict of conflicts) {
      const row = activities.find((one) => one.id === conflict.itemId);
      if (!row || (conflict.kind !== 'moved' && conflict.kind !== 'deleted')) continue;
      activities = activities.filter((one) => one !== row);
      if (conflict.kind === 'deleted') continue;
      const at = conflict.theirsAfterItemId === null ? 0 : activities.findIndex((one) => one.id === conflict.theirsAfterItemId) + 1;
      activities = [...activities.slice(0, at), row, ...activities.slice(at)];
    }
    if (activities !== held.activities) controller.confirm(retime(activities, held.serviceStartMinutes));
  }

  const offerUndo = (dropped: number, title: string | undefined, undo: () => void) => {
    const { past } = controller.getSnapshot().draft;
    setDiscarded((was) => ({ key: (was?.key ?? 0) + 1, count: dropped, title, past, undo }));
  };

  /** Cancel in the editor: the activity's changes go, and Undo brings them back into the editor. */
  const cancelRow = (id: number) => {
    const title = titleOf(id);
    const before = draftCount(controller.getSnapshot().draft);
    if (!controller.drop(id)) return;
    offerUndo(before - draftCount(controller.getSnapshot().draft), title, () => {
      if (controller.undo()) setEditingId(id);
    });
  };

  /** Cancel while reordering: the moves go, and Undo brings them back into the state. */
  const cancelReorder = () => {
    const dropped = draftCount(controller.getSnapshot().draft);
    if (dropped > 0 && !controller.drop()) return;
    latest.current.reorder.current?.finish(true, false);
    if (dropped === 0) return;
    offerUndo(dropped, undefined, () => {
      if (controller.undo()) latest.current.reorder.current?.start();
    });
  };

  /** Undo of a Table draft that was let go: it comes back with the Table, where its Save and Cancel are. */
  const backToTable = () => {
    if (controller.undo()) latest.current.openTable();
  };

  /** Cancel in the Table's bar: the whole draft goes, and Undo brings it back. */
  const cancelTable = () => {
    const dropped = draftCount(controller.getSnapshot().draft);
    if (dropped === 0 || !controller.drop()) return;
    offerUndo(dropped, undefined, backToTable);
  };

  /** Discard in the leave question. */
  const discard = () => {
    const dropped = draftCount(controller.getSnapshot().draft);
    const id = editingRef.current;
    const title = id === null ? undefined : titleOf(id);
    if (dropped === 0 || !controller.drop()) return;
    const reorder = latest.current.reorder.current;
    const reordering = Boolean(reorder?.active);
    if (reorder?.active) reorder.finish(false, false);
    offerUndo(dropped, title, () => {
      // Neither the editor's nor reordering's: the Table's.
      if (!reordering && id === null) return backToTable();
      if (!controller.undo()) return;
      // The editor and the reorder bar are the Cards view's: the changes are never left without Save and Cancel.
      afterCards.current = () => (reordering ? latest.current.reorder.current?.start() : setEditingId(id));
      if (latest.current.view === 'table') latest.current.openCards();
      else runAfterCards();
    });
    // The way out waits for the device: a sign out must not leave before the draft is gone from it.
    return controller.written();
  };
  const afterCards = useRef<(() => void) | null>(null);
  function runAfterCards() {
    const action = afterCards.current;
    afterCards.current = null;
    action?.();
  }
  useEffect(() => {
    if (view === 'cards') runAfterCards();
  });

  const guard = useLeaveGuard({
    dirty,
    save,
    discard,
    // Compare's link to an activity is asked about by whoever follows it. Asked by the link itself, a Save could
    // draw the link anew and turn the click into a page load.
    keeps: (href) => namesActivity(href) || (Boolean(host.keep) && switchesTo(plan.channelId, href)),
    dialog: (question) => (
      <LeaveDialog
        open
        count={count}
        activity={editingId === null ? undefined : titleOf(editingId)}
        saving={question.saving || saving}
        onKeep={question.keepEditing}
        onDiscard={question.discard}
        onSave={question.save}
      />
    ),
  });
  /** Runs `action` at once when nothing is unsaved, else asks first. */
  // Also for someone who may not change this runsheet: another service's editor over it may hold changes.
  const ask = (action: () => void) => (host.over ? guard.askOwn(action) : guard.ask(action));

  // A draft from another tab has its own rows: none of them is one this page has stored.
  useEffect(() => {
    if (moved || found !== null) made.current.clear();
  }, [moved, found]);

  // Another tab took the draft: what edits it closes, and the person is told.
  useEffect(() => {
    setMovedNotice(moved);
    if (!moved) return;
    setEditingId(null);
    const reorder = latest.current.reorder.current;
    if (reorder?.active) reorder.finish(false, false);
    setReviewOpen(false);
    setDiscarded(null);
  }, [moved, setEditingId]);
  /** True when another tab holds the draft, which is then said again in place of the edit. */
  const elsewhere = () => {
    if (moved) setMovedNotice(true);
    return moved;
  };

  // The row under the editor was deleted by someone else while it had changes: Review asks.
  const goneUnderEditor = editingId !== null && conflicts.some((conflict) => conflict.kind === 'deleted' && conflict.itemId === editingId);
  useEffect(() => {
    if (!goneUnderEditor) return;
    setReviewOpen(true);
    setEditingId(null);
  }, [goneUnderEditor, setEditingId]);

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      // The other service's editor is over this screen: Save is about that service only.
      if (keysCovered()) return;
      // The editor hears its own; here are the Table and reordering.
      if (latest.current.view !== 'table' && !latest.current.reorder.current?.active) return;
      event.preventDefault();
      if (!getPending()) void saveRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [on]);

  const openEditor = (id: number) => {
    if (elsewhere() || id === editingRef.current) return;
    ask(() => setEditingId(resolve(id)));
  };

  const ran = useRef(false);
  useEffect(() => {
    if (!on || !ready || !host.onReady || ran.current) return;
    ran.current = true;
    host.onReady({ controller, openEditor: (id) => setEditingId(id), startReorder: (id) => latest.current.reorder.current?.start(id), moveBy: (id, delta) => latest.current.reorder.current?.moveBy(id, delta), save });
  });

  // ---- one field ----------------------------------------------------------------------------

  /** A new song asks again about its key: what was set for the song before is forgotten. */
  const forgetKeySet = (id: number) => {
    const resolvedId = resolve(id);
    setJustSetKeys((prev) => {
      if (!(resolvedId in prev)) return prev;
      const { [resolvedId]: _gone, ...rest } = prev;
      return rest;
    });
  };

  const recordKeySet = (id: number, songItemId: number | null, nextKeys: string) => {
    const resolvedId = resolve(id);
    if (!nextKeys || songItemId === null) {
      setJustSetKeys((prev) => {
        if (!(resolvedId in prev)) return prev;
        const { [resolvedId]: _gone, ...rest } = prev;
        return rest;
      });
      return;
    }
    setJustSetKeys((prev) => ({ ...prev, [resolvedId]: { songItemId, keys: nextKeys } }));
    host.onKeySet?.();
  };

  /** Returns sibling key targets ONLY when this row's key was just set in this visit and still matches. */
  const offerKeyTargets = (songItemId: number, itemId: number, currentKeys?: string): readonly OtherServiceKeyTarget[] => {
    const resolvedId = resolve(itemId);
    const just = justSetKeys[resolvedId];
    if (!just || just.songItemId !== songItemId || !currentKeys || just.keys !== currentKeys) return [];
    return host.otherServiceKeyTargets?.(songItemId, itemId) ?? [];
  };

  /** A value typed into a field of a stored row (`row`) or a new one (no `row`), as the draft takes it. */
  const typedWrite = (row: PlanActivity | undefined, id: number, field: string, typed: string): DraftWrite => {
    const key = canonicalFieldKey(field);
    if (key === SONG_FIELD_KEY) forgetKeySet(id);
    let value = typed;
    if (row) {
      // A rich text value the editor reads alike is not a change.
      const was = storedValue(row, key, detailColumnKey(base.columns));
      if (sameFor(base, key)(was, value)) value = was;
    } else if (key === DURATION_FIELD_KEY && value === '') {
      // An emptied box of a new row is refused, not sent as no length.
      value = ' ';
    }
    return { id: resolve(id), field: key, value };
  };
  /** One field as typed, `step` naming the run of changes Undo takes back. */
  const setField = (id: number, field: string, typed: string, step: string) => {
    const row = controller.getSnapshot().plan.activities.find((one) => one.id === id);
    controller.apply({ kind: 'set', ...typedWrite(row, id, field, typed) }, { step });
  };
  /** Cells of any activities as one change and one step, which the typing before and after never joins. */
  const setCells = (writes: ReadonlyArray<readonly [itemId: number, field: string, value: string]>) => {
    const stored = new Map(controller.getSnapshot().plan.activities.map((row) => [row.id, row]));
    sealed.current += 1;
    controller.apply({ kind: 'cells', writes: writes.map(([id, field, value]) => typedWrite(stored.get(id), id, field, value)) }, { step: `bk:${sealed.current}:cells` });
    sealed.current += 1;
  };

  /** The song a row holds, by the name this visit knows it by. */
  const named = (row: PlanActivity): readonly WorkspaceSong[] =>
    row.songItemId === null ? [] : [known.get(row.songItemId) ?? { id: String(row.songItemId), title: LIBRARY_SONG }];
  /**
   * True when the song list read with the plan is out: the row holds another song, as after a Save, or a step of
   * Undo or Redo has written its song.
   */
  const otherSong = (row: PlanActivity) => {
    const read = plan.activities.find((one) => one.id === row.id);
    return laid.has(fieldKey(row.id, SONG_FIELD_KEY)) || (read !== undefined && read.songItemId !== row.songItemId);
  };
  /** The songs of a row as the draft has them: the plan's, until this draft or a Save of it changed them. */
  const songList = (row: PlanActivity): readonly WorkspaceSong[] => {
    const changed = row.id < 0 || draft.edits.cells[fieldKey(row.id, SONG_FIELD_KEY)] !== undefined;
    if (!changed && !otherSong(row) && songs?.[row.id]) return songs[row.id];
    return named(row);
  };
  const show = (field: string, value: string) => {
    // A set time reads in words: its stored form never shows.
    if (field === SECTION_FIELD_KEY) return sectionWords(value, base.serviceStartMinutes);
    return (field === SONG_FIELD_KEY && known.get(Number(value))?.title) || displayValue(field, value);
  };

  // ---- the Table ----------------------------------------------------------------------------

  /** The workspace's rows as the draft's plan holds them: what its changes are made over. */
  const onPlan = (shown: readonly PlanActivity[], plan: ServicePlan) => {
    const held = new Map(plan.activities.map((row) => [row.id, row]));
    return retime(
      shown.map((row) => held.get(row.id) ?? row),
      plan.serviceStartMinutes,
    );
  };
  /** The Table's rows as they are this moment, deleted ones in their places. */
  const tableRowsNow = (): PlanActivity[] => {
    const state = controller.getSnapshot();
    return draftPlan({ ...state.plan, activities: onPlan(latest.current.rows, state.plan) }, state.draft).activities;
  };
  const shownInTable = useMemo(
    () => (on && view === 'table' ? draftPlan({ ...base, activities: onPlan(rows, base) }, draft).activities : rows),
    [on, view, rows, base, draft],
  );

  const apply = (op: Parameters<DraftController<ServicePlan>['apply']>[0]) => !elsewhere() && controller.apply(op);

  const table = (): TableDraft => {
    const { rowMarks, cellMarks } = draftState;
    const live = shownInTable.filter((row) => !rowMarks.get(row.id)?.deleted);
    let state: DraftBarState | null = null;
    if (saving) state = { kind: 'saving', count };
    else if (conflicts.length > 0) state = { kind: 'review', review: conflicts.length, count };
    else if (count === 0 || found !== null) state = barSaved ? { kind: 'saved' } : null;
    else if (offline) state = { kind: 'offline', count, unkept: !draftState.kept };
    else if (outcome?.status === 'failed') state = { kind: 'failed', count, unanswered, outdated };
    else if (outcome?.status === 'partial') state = { kind: 'partly', notSaved: outcome.notStored, saved: outcome.stored };
    else state = { kind: 'changed', count };

    return {
      rows: shownInTable,
      plannedEndMinutes: walkRows(live, base.serviceStartMinutes).plannedEndMinutes,
      locked: saving || !ready || found !== null || moved,
      rowMarks,
      cellMarks,
      theirs: (itemId, field) => {
        const clash = conflicts.find((conflict) => conflict.kind === 'value' && conflict.itemId === itemId && conflict.field === field);
        return clash && clash.kind === 'value' ? { name: clash.by?.displayName ?? '', value: show(field, clash.theirs) } : null;
      },
      set: (itemId, field, value) => setField(itemId, field, value, `bk:${sealed.current}:${itemId}:${field}`),
      setMany: (itemId, writes) => setCells(writes.map(([field, value]) => [itemId, field, value])),
      setCells,
      seal: () => {
        sealed.current += 1;
      },
      mark: () => {
        const then = controller.getSnapshot().draft;
        return () => void controller.revert(then);
      },
      resolve,
      add: (after) => {
        const { nextId } = controller.getSnapshot().draft;
        return apply({ kind: 'add', after: after === null ? null : resolve(after), values: latest.current.newRow() }) ? nextId : null;
      },
      remove: (itemId) => void apply({ kind: 'delete', id: resolve(itemId) }),
      removeMany: (itemIds) => void apply({ kind: 'delete-rows', ids: itemIds.map(resolve) }),
      restore: (itemId) => void apply({ kind: 'restore', id: resolve(itemId) }),
      move: (itemId, after) => void apply({ kind: 'move', id: resolve(itemId), after: after === null ? null : resolve(after) }),
      addSection: (before) => {
        const { nextId } = controller.getSnapshot().draft;
        return apply(sectionOp(newSection(before), resolve)) ? nextId : null;
      },
      section: (change) => apply(sectionOp(change, resolve, true)),
      toActivity: (itemId) => apply(sectionOp(asActivity(itemId), resolve)),
      newHeading: (itemId) => draft.edits.groups.some((group) => group.id === itemId && group.insert !== undefined),
      songs: Object.fromEntries(shownInTable.map((row) => [row.id, songList(row)])),
      holdsKey: (itemId) => Boolean(controller.getSnapshot().plan.activities.find((row) => row.id === resolve(itemId))?.songKeys),
      onSongPicked: (song) => known.set(Number(song.id), { ...known.get(Number(song.id)), ...song }),
      // What the clipboard says of a song counts only where nothing is known of it: any web page can write it.
      onSongPasted: (song) => {
        // A copy can carry the stand-in for a song not loaded yet: it names nothing, so a later copy still can.
        if (song.title !== LIBRARY_SONG && !known.has(Number(song.id))) known.set(Number(song.id), song);
      },
      onKeySet: recordKeySet,
      otherServiceKeyTargets: offerKeyTargets,
      applyKeyToOtherService: host.applyKeyToOtherService,
      invalid,
      bar: {
        state,
        onCancel: cancelTable,
        onSave: () => void save(),
        onReview: () => setReviewOpen(true),
        onLeft: () => setBarSaved(false),
        savedMs: host.savedMs,
      },
    };
  };
  // "Saved" is over once the Table is left or something new is changed.
  useEffect(() => {
    if (view !== 'table' || count > 0) setBarSaved(false);
  }, [view, count]);

  // ---- the editor ---------------------------------------------------------------------------

  /** The row and what the editor needs of the draft. `shown` are the workspace's rows as they read now. */
  const editor = (id: number, shown: readonly PlanActivity[]): { activity: PlanActivity; draft: EditorDraft } | undefined => {
    if (!on) return undefined;
    // Each stored row as the draft's plan holds it: the one its changes are made over.
    const held = new Map(base.activities.map((row) => [row.id, row]));
    const stored = retime(
      shown.filter((row) => row.id > 0).map((row) => held.get(row.id) ?? row),
      base.serviceStartMinutes,
    );
    const composed = draftPlan({ ...base, activities: stored }, draft).activities;
    const deleted = new Set(Object.keys(draft.edits.deleted).map(Number));
    const all = composed.filter((row) => !deleted.has(row.id));
    const activity = all.find((row) => row.id === id);
    if (!activity) return undefined;
    const isNew = id < 0;
    const keyOf = (field: string) => fieldKey(id, canonicalFieldKey(field));
    const marks = draftCellMarks(base, draft);
    const bad = new Set(draftErrors(base, draft).filter((error) => error.id === id).map((error) => error.field));
    const rawOf = (field: string) => (isNew ? draft.edits.added[id]?.[field] : draft.edits.cells[keyOf(field)]?.value);
    const mine = conflicts.filter((conflict) => conflict.itemId === id);

    let failure: ReactNode = null;
    // A later read can show that an unanswered Save was stored: nothing is left to try again.
    if (outcome?.status === 'failed' && (dirty || !unanswered)) failure = <SaveFailedNote unanswered={unanswered} outdated={outdated} />;
    else if (outcome?.status === 'partial') {
      const items = (last?.items ?? []).flatMap((item) => (item.target.kind === 'field' && item.target.itemId === id ? [{ state: item.state, label: fieldLabel(base, item.target.field) }] : []));
      failure = (
        <SaveFailedNote
          partly={{ notSaved: items.filter((item) => item.state !== 'stored').map((item) => item.label), saved: items.filter((item) => item.state === 'stored').map((item) => item.label) }}
        />
      );
    }

    return {
      activity,
      draft: {
        isNew,
        rows: all,
        songs: songList(activity),
        onSongPicked: (song) => known.set(Number(song.id), song),
        set: (field, value) => setField(id, field, value, `${id}:${canonicalFieldKey(field)}`),
        setMany: (writes) => {
          sealed.current += 1;
          const step = `ed:${sealed.current}:${id}`;
          for (const [field, value] of writes) setField(id, field, value, step);
          sealed.current += 1;
        },
        songKeysEnabled: Boolean(base.songKeysEnabled),
        onKeySet: (songItemId, nextKeys) => recordKeySet(id, songItemId, nextKeys),
        otherServiceKeyTargets: offerKeyTargets,
        applyKeyToOtherService: host.applyKeyToOtherService,
        changed: (field) => !isNew && (marks.get(keyOf(field)) === 'changed' || marks.get(keyOf(field)) === 'review'),
        notSaved: (field) => marks.get(keyOf(field)) === 'notSaved',
        invalid: (field) => (bad.has(field) ? (rawOf(field) ?? '').trim() : undefined),
        conflict: (field, label) => {
          const clash = mine.find((conflict) => conflict.kind === 'value' && conflict.field === canonicalFieldKey(field));
          if (!clash || clash.kind !== 'value') return null;
          return (
            <DraftConflictNote
              fieldLabel={label}
              name={clash.by?.displayName ?? ''}
              theirs={show(clash.field, clash.theirs)}
              mine={show(clash.field, clash.yours)}
              onKeepMine={() => controller.resolve(clash, 'mine')}
              onUseTheirs={() => controller.resolve(clash, 'theirs')}
            />
          );
        },
        dirty,
        saving,
        ready,
        offline,
        kept: draftState.kept,
        failure,
        outdated,
        blocked: mine.some((conflict) => conflict.kind === 'value'),
        review: conflicts.some((conflict) => conflict.kind !== 'value' || conflict.itemId !== id) ? () => setReviewOpen(true) : null,
        save,
        cancel: () => cancelRow(resolve(id)),
        ask,
      },
    };
  };

  // ---- the header chip ----------------------------------------------------------------------

  const newRows = Object.keys(draft.edits.added).length + draft.edits.groups.filter((group) => group.insert).length;
  let chipDraft: DraftChipState | null = null;
  if (saving) chipDraft = { kind: 'saving' };
  else if (conflicts.length > 0) chipDraft = { kind: 'review', count: conflicts.length };
  else if (outcome?.status === 'partial') chipDraft = { kind: 'partly', count: outcome.notStored };
  else if (count > 0) chipDraft = view === 'cards' && count === 1 && newRows === 1 ? { kind: 'new' } : { kind: 'changed', count };
  let chip: ReactNode = null;
  // Offline, the workspace's own chip says why nothing is saved.
  if (moved) {
    chip = (
      <button type="button" className="v3-sync v3-sync-btn v3-ws-sync-warn" onClick={() => setMovedNotice(true)} aria-haspopup="dialog">
        {MOVED_WORDS.chip}
      </button>
    );
  } else if (on && !offline && found === null) {
    if (chipDraft) chip = <SyncChip summary={{ kind: 'saved', at: null }} draft={chipDraft} onRetry={nothing} onReview={() => setReviewOpen(true)} />;
    else if (savedAt !== null) chip = <SyncChip summary={{ kind: 'saved', at: savedAt }} onRetry={nothing} />;
  }

  // ---- dialogs and the Undo offer -----------------------------------------------------------

  const cards = reviewOpen ? reviewCards(base, draft, conflicts) : [];
  const saveReview = () => {
    for (const card of cards) {
      const conflict = conflicts.find((one) => conflictKey(one) === card.id);
      const pick = pickOf(card, picks);
      if (conflict && pick) controller.resolve(conflict, pick);
    }
    setReviewOpen(false);
    setPicks({});
    void save();
  };

  // A Table draft is about the runsheet, also when it changed one row only.
  const foundRow = found && found.view !== 'table' ? onlyRow(found.draft) : undefined;
  /** Opens what the continued draft is about. */
  const showContinued = (keptView: DraftView) => {
    const state = controller.getSnapshot();
    // Saved or discarded in the other tab meanwhile.
    if (state.found || draftCount(state.draft) === 0) return;
    if (keptView === 'table') return latest.current.openTable();
    const only = onlyRow(state.draft);
    if (only !== undefined) setEditingId(only);
    else if (state.draft.edits.placed.some((place) => place.id > 0)) latest.current.reorder.current?.start();
  };
  const continueFound = () => {
    if (!found) return;
    const taking = controller.continueFound();
    if (taking) void taking.then(() => showContinued(found.view));
    else showContinued(found.view);
  };

  // Runsheet 670: back from another service of the day, what was being changed is open again.
  const reopened = useRef(false);
  useEffect(() => {
    if (reopened.current) return;
    reopened.current = true;
    const state = controller.getSnapshot();
    if (returned === null || state.found || draftCount(state.draft) === 0) return;
    if (returned === 'cards' && memo.editing !== null) {
      if (latest.current.view === 'table') latest.current.openCards();
      setEditingId(resolve(memo.editing));
    } else if (returned !== latest.current.view || returned === 'cards') showContinued(returned);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // After the effect above, which reads what the screen before this one had open.
  useEffect(() => {
    memo.editing = editingId;
  }, [memo, editingId]);
  useLayoutEffect(() => {
    const screen = { onStored: options.onStored, setEditingId };
    memo.screen = screen;
    return () => {
      if (memo.screen === screen) memo.screen = null;
    };
  });

  const elements: ReactNode = on ? (
    <>
      {guard.dialog}      {found && !host.over ? (
        <FoundDialog
          open
          count={draftCount(found.draft)}
          savedAt={found.told?.at ?? found.updatedAt}
          typedEarlier={found.told?.unknown}
          activity={
            foundRow === undefined
              ? undefined
              : foundRow < 0
                ? (found.draft.edits.added[foundRow]?.[TITLE_FIELD_KEY] ?? found.draft.edits.groups.find((group) => group.id === foundRow)?.insert?.title ?? '')
                : titleOf(foundRow)
          }
          onDiscard={() => void controller.discardFound()}
          onContinue={continueFound}
        />
      ) : null}
      <MovedDialog open={movedNotice && moved} onClose={() => setMovedNotice(false)} />
      <ReviewList
        open={reviewOpen}
        cards={cards}
        picks={picks}
        count={count}
        onPick={(key, choice) => setPicks((was) => ({ ...was, [key]: choice }))}
        onBack={() => setReviewOpen(false)}
        onSave={saveReview}
      />
      {discarded && draft.past === discarded.past ? (
        <DiscardedToast
          key={discarded.key}
          count={discarded.count}
          activity={discarded.title}
          onUndo={() => {
            setDiscarded(null);
            discarded.undo();
          }}
          onExpire={() => setDiscarded(null)}
        />
      ) : null}
    </>
  ) : null;

  return {
    on,
    rows: listRows,
    dirty,
    saving: on && saving,
    /** A draft from an earlier visit or another tab waits for Continue or Discard. */
    found: on && found !== null,
    /** A toast or a dialog of this draft is on screen. */
    showing: on && ((movedNotice && moved) || reviewOpen || (discarded !== null && draft.past === discarded.past)),
    /** A draft is open, found or on its way: the Runsheet tab stays on its day. */
    open: on && (count > 0 || found !== null || saving),
    /** The device copy has been read, so whether a draft is open or found is known. */
    ready: !on || ready,
    /** True when another tab holds the draft, which is then said again: nothing is changed here meanwhile. */
    elsewhere,
    ask,
    resolve,
    openEditor,
    /**
     * A new row directly under the first of `above` that is still there, nearest first (none: the top): the rows
     * above its place when it was asked for. Its draft id, or null when it was not added.
     */
    addRow(above: readonly number[], values: Record<string, string>): number | null {
      if (elsewhere()) return null;
      const { draft: now } = controller.getSnapshot();
      const after = above.map(resolve).find((id) => (id < 0 ? Object.hasOwn(now.edits.added, id) : latest.current.rows.some((row) => row.id === id)));
      return controller.apply({ kind: 'add', after: after ?? null, values }) ? now.nextId : null;
    },
    move: (id: number, after: number | null) => !elsewhere() && controller.apply({ kind: 'move', id, after }),
    /** True when the draft takes no change now, whatever it is: another tab holds it, or it is being read or saved. */
    busy(): boolean {
      const { ready: read, found: offered, moved: away, saving: sending } = controller.getSnapshot();
      return !read || offered !== null || away || sending;
    },
    /**
     * One change of a step that writes several things (issue 543): those of one `step` are one Undo of the draft.
     * Null when it was not applied, else the draft id of an added row, or the id changed.
     */
    stepped(op: DraftOp, step: string): number | null {
      if (elsewhere()) return null;
      const { nextId } = controller.getSnapshot().draft;
      if (!controller.apply(op, { step })) return null;
      return op.kind === 'add' ? nextId : 'id' in op ? op.id : 0;
    },
    /** A value typed into a field of a stored or new row, outside the editor (the section sheet of a new one). */
    set: (id: number, field: string, value: string) => setField(id, field, value, `${id}:${canonicalFieldKey(field)}`),
    /** Several field edits on one row recorded as one Undo step (e.g. moving a key out of the title). */
    setMany: (id: number, writes: ReadonlyArray<readonly [string, string]>) => {
      sealed.current += 1;
      const step = `cd:${sealed.current}:${id}`;
      for (const [field, value] of writes) setField(id, field, value, step);
      sealed.current += 1;
    },
    /** Several field edits across one or more rows recorded as a single draft Undo step. */
    setBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => {
      sealed.current += 1;
      const step = `batch:${sealed.current}`;
      for (const [id, field, value] of writes) setField(id, field, value, step);
      sealed.current += 1;
    },
    cancelTable,
    conflictCount: conflicts.length,
    openReview: () => setReviewOpen(true),
    onKeySet: recordKeySet,
    otherServiceKeyTargets: offerKeyTargets,
    applyKeyToOtherService: host.applyKeyToOtherService,
    /** A section change as one step of the draft. `seen`: made over the values the person was looking at. */
    section: (change: SectionChange, seen?: boolean): boolean => apply(sectionOp(change, resolve, seen)),
    /** A new section above the stored row `before` (null: at the end). Its draft id, or null when it was not added. */
    addSection(before: number | null): number | null {
      const { nextId } = controller.getSnapshot().draft;
      return apply(sectionOp(newSection(before), resolve)) ? nextId : null;
    },
    /** Whether the draft holds a set time or minutes of one of these rows, which a change stored at once would cross. */
    writes: (ids: ReadonlySet<number>): boolean => {
      const { cells, groups } = controller.getSnapshot().draft.edits;
      return on && [...Object.values(cells), ...groups.flatMap((group) => group.fields)].some((cell) => ids.has(cell.itemId) && (cell.field === DURATION_FIELD_KEY || cell.field === SECTION_FIELD_KEY));
    },
    /** A heading back to an activity, unsaved. */
    toActivity: (id: number): boolean => apply(sectionOp(asActivity(id), resolve)),
    /** The stored rows as the server now holds them after a change stored at once: an open draft stands on them. */
    stored: (update: (rows: readonly PlanActivity[]) => PlanActivity[]) => controller.confirm(update(controller.getSnapshot().plan.activities)),
    /** The new row `id` of this draft brings back the activity `snapshot` was taken from. */
    broughtBack: (id: number, snapshot: ActivitySnapshot) => host?.broughtBack?.(controller.getSnapshot().draft.saveKey, id, snapshot),
    /** A row deleted at once takes its changes with it. */
    dropRow(id: number) {
      if (on) controller.drop(id);
    },
    /** Something else was stored since the last Save: the chip is the workspace's own again. */
    clearSaved: () => {
      setSavedAt(null);
      setBarSaved(false);
    },
    table: on && view === 'table' ? table() : undefined,
    tableRowsNow,
    /** Undo and Redo of the Table's draft. */
    steps: {
      canUndo: on && !saving && draftState.canUndo,
      canRedo: on && !saving && draftState.canRedo,
      empty: count === 0,
      undo: () => void controller.undo(),
      redo: () => void controller.redo(),
    },
    count,
    deleted: (id: number) => controller.getSnapshot().draft.edits.deleted[id] !== undefined,
    restore: (id: number) => controller.apply({ kind: 'restore', id }),
    /** The songs a row of the list shows. */
    songsFor: (row: PlanActivity): readonly WorkspaceSong[] => (row.id < 0 || otherSong(row) ? named(row) : (songs?.[row.id] ?? [])),
    /**
     * True when the editor may close on Back; else it asks first and `close` runs after the answer. This Back can
     * reach the editor's overlay before the leave guard hears it, so the guard must not find a question this step
     * opened: it would take the step for its answer. Asking waits for the step to end, and a question already
     * open is answered here with Keep editing.
     */
    canClose(close: () => void): boolean {
      if (!dirty) return true;
      if (getPending()) keepEditing();
      else {
        // WebKit moves the page to the popped entry's own scroll after this: the place is held meanwhile.
        holdScroll();
        if (!controller.getSnapshot().saving) window.setTimeout(() => ask(close), 0);
      }
      return false;
    },
    editor,
    save,
    cancelReorder,
    movedCount: draft.edits.placed.filter((place) => place.id > 0).length,
    failed: outcome?.status === 'failed' || outcome?.status === 'partial',
    unanswered,
    outdated,
    chip,
    elements,
  };
}

export type CardsDraft = ReturnType<typeof useCardsDraft>;
