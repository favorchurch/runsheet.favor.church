import { readableValue } from '@/lib/v3/apply/fit';
import type { ApplyFit, ApplySelection, ApplyTarget } from '@/lib/v3/apply/types';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { canonicalFieldKey, resolveFieldKind } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { ApplySectionChangeInput, ApplySectionChangeResult } from '@/lib/v3/sections/change/types';
import { SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot, type PlanFieldKind, type ServicePlan } from '@/lib/v3/plan/types';
import type { EditorServices } from '@/v3/editor/types';
import type { HistoryClient } from '@/v3/history/types';
import type { OfflineServer } from '@/v3/offline/OfflineWorkspace';
import { reportActionError } from '@/v3/recovery/appUpdate';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { WorkspaceActions, WorkspaceSong } from '@/v3/workspace/types';
import type { ApplyClient, TargetPhase } from './client';
import { changesFor, chunkChanges, createChangeList, type ListedChange } from './list';

/** Row key to service to how the change fits there. */
export type Fits = ReadonlyMap<string, ReadonlyMap<number, ApplyFit>>;

export interface SheetState {
  phase: 'reading' | 'error' | 'ready' | 'applying';
  /** The list as it was when the sheet read it. */
  rows: ListedChange[];
  targets: ApplyTarget[];
  fits: Fits;
  phases: ReadonlyMap<number, TargetPhase>;
  offRows: ReadonlySet<string>;
  offTargets: ReadonlySet<number>;
  /** Set after a part failure: why each change was left, by service, and whether anything did apply. */
  left: { reasons: ReadonlyMap<string, ReadonlyMap<number, string>>; applied: boolean } | null;
}

export interface ApplySnapshot {
  rows: ListedChange[];
  added: number;
  /** The other services this person can edit; empty until they are listed. */
  targets: ApplyTarget[];
  sheet: SheetState | null;
  toast: string | null;
}

export const targetName = (target: ApplyTarget) => target.time || target.name;

/** "11AM", "11AM and 4PM", "9AM, 11AM and 4PM". */
export function joinNames(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What is still on offer: the changes some listed service wants, and the services that want one. */
export function offered(rows: readonly ListedChange[], targets: readonly ApplyTarget[]) {
  return {
    rows: rows.filter((row) => targets.some((target) => !row.done.has(target.channelId))),
    targets: targets.filter((target) => rows.some((row) => !row.done.has(target.channelId))),
  };
}

/** Whether the change can be written to the service: it still wants it and has somewhere to put it. */
export function goes(sheet: Pick<SheetState, 'fits'>, row: ListedChange, targetId: number): boolean {
  const fit = sheet.fits.get(row.key)?.get(targetId)?.fit;
  return !row.done.has(targetId) && (fit === 'ready' || fit === 'replace');
}

/** What Apply would do now: the ticked changes some ticked service takes, and the services that get one. */
export function sheetPlan(sheet: SheetState) {
  const ticked = sheet.targets.filter((target) => !sheet.offTargets.has(target.channelId));
  const rows = sheet.rows.filter((row) => !sheet.offRows.has(row.key) && ticked.some((target) => goes(sheet, row, target.channelId)));
  const reached = ticked.filter((target) => rows.some((row) => goes(sheet, row, target.channelId)));
  return { rows, reached };
}

const fitsDiffer = (rows: readonly ListedChange[], targets: readonly ApplyTarget[], shown: Fits, read: Fits) => {
  const all = (fits: Fits) => JSON.stringify(rows.map((row) => targets.map((target) => fits.get(row.key)?.get(target.channelId) ?? null)));
  return all(shown) !== all(read);
};

/**
 * The list of one visit to one service, the other services it can go to, and the sheet over them. Saves
 * reach it through the wrapped transports: the one place a save or an activity action is confirmed.
 */
export function createApplyController({ channelId, client }: { channelId: number; client: ApplyClient }) {
  const list = createChangeList();
  const listeners = new Set<() => void>();
  let targets: ApplyTarget[] | null = null;
  let listing = false;
  let sheet: SheetState | null = null;
  let toast: string | null = null;
  /** Counts sheet openings and closings, so an answer for an earlier one is dropped. */
  let run = 0;

  let plan: Pick<ServicePlan, 'activities' | 'columns'> & Partial<Pick<ServicePlan, 'serviceStartMinutes'>> = { activities: [], columns: [] };
  const songTitles = new Map<string, string>();
  /** Names this person gave since the plan was read: what it read before, and what it reads now. */
  const renames = new Map<number, { from: Set<string>; to: string }>();

  let snapshot: ApplySnapshot = { rows: [], added: 0, targets: [], sheet: null, toast: null };
  const emit = () => {
    snapshot = { rows: list.rows(), added: list.addedCount(), targets: targets ?? [], sheet, toast };
    for (const listener of listeners) listener();
  };

  const listTargets = async () => {
    listing = true;
    try {
      const result = await client.list(channelId);
      if (result.success) targets = result.targets;
    } catch (error) {
      reportActionError(error);
      // No line: the next confirmed save asks again.
    }
    listing = false;
    emit();
  };

  /** After a confirmed change: the services are listed once, on the first one. */
  const confirmed = () => {
    emit();
    if (targets === null && !listing && list.rows().length > 0) void listTargets();
  };

  const titleOf = (itemId: number): string => {
    const planned = plan.activities.find((activity) => activity.id === itemId)?.title;
    const renamed = renames.get(itemId);
    return renamed && (planned === undefined || renamed.from.has(planned)) ? renamed.to : (planned ?? '');
  };

  const named = (itemId: number, before: string, after: string) =>
    renames.set(itemId, { from: new Set([...(renames.get(itemId)?.from ?? []), before]), to: after });

  /** Lists a confirmed value, or takes its field off when that is the value it had first. */
  const record = (itemId: number, field: string, before: string, after: string) => {
    const key = canonicalFieldKey(field);
    const kind = resolveFieldKind(key, plan.columns);
    if (!kind) return false;
    const title = key === TITLE_FIELD_KEY ? before : titleOf(itemId);
    if (key === TITLE_FIELD_KEY) named(itemId, before, after);
    list.saved({ itemId, field: key, kind, before, after, title });
    return true;
  };

  const saved = (itemId: number, field: string, before: string, after: string) => {
    if (record(itemId, field, before, after)) confirmed();
  };

  const wrapSave =
    (save: FieldSaveTransport): FieldSaveTransport =>
    async (request) => {
      const result = await save(request);
      if (result.status === 'saved') saved(request.itemId, result.field, request.baseValue ?? '', result.value);
      return result;
    };

  const made = (itemId: number) => {
    list.made(itemId);
    confirmed();
  };

  /** A removed activity is in Rock again under `itemId`: its delete leaves the list. */
  const cameBack = (snapshot: ActivitySnapshot, itemId: number) => {
    list.restored(snapshot, itemId);
    if (snapshot.title) renames.set(itemId, { from: new Set(), to: snapshot.title });
  };

  /**
   * New rows of a draft that bring a removed activity back, by saveKey and the clientId their Save sends. A row
   * id never runs back under one saveKey, and another draft of this visit has another, so no later new row
   * is taken for one of these.
   */
  const returning = new Map<string, ActivitySnapshot>();
  const broughtBack = (saveKey: string, draftId: number, snapshot: ActivitySnapshot) => void returning.set(`${saveKey}:n${-draftId}`, snapshot);

  const wrapActions = (actions: WorkspaceActions): WorkspaceActions => ({
    ...actions,
    addActivity: async (input) => {
      const result = await actions.addActivity(input);
      if (result.status === 'saved') made(result.itemId);
      return result;
    },
    duplicateActivity: async (input) => {
      const result = await actions.duplicateActivity(input);
      if (result.status === 'saved') made(result.itemId);
      return result;
    },
    deleteActivity: async (input) => {
      const title = titleOf(input.itemId);
      const result = await actions.deleteActivity(input);
      if (result.status === 'saved') {
        list.deleted(input.itemId, result.restore, title);
        confirmed();
      }
      return result;
    },
    restoreActivity: async (input) => {
      const unsure = () => {
        list.restoreUnsure(input.snapshot);
        emit();
      };
      let result;
      try {
        result = await actions.restoreActivity(input);
      } catch (error) {
        unsure();
        throw error;
      }
      if (result.status === 'saved') {
        cameBack(input.snapshot, result.itemId);
        confirmed();
      } else if (result.reason === 'rock-error') unsure();
      return result;
    },
  });

  /**
   * A section change is one call that writes several fields. Its values are listed like any save, the
   * heading it adds like any added row, and one it removes like a delete.
   */
  const wrapSectionChange =
    (applySectionChange: (input: ApplySectionChangeInput) => Promise<ApplySectionChangeResult>) =>
    async (input: ApplySectionChangeInput) => {
      const removing = input.remove?.itemId;
      const removedTitle = removing === undefined ? '' : titleOf(removing);
      const result = await applySectionChange(input);
      if (result.status !== 'saved') return result;
      for (const { itemId, field, baseValue, value } of input.fields) record(itemId, field, baseValue ?? '', value);
      if (result.insertedItemId !== null) list.made(result.insertedItemId);
      // With no inverse the heading was gone before this answer, so there is nothing new to offer.
      if (removing !== undefined && result.inverse?.insert) {
        const { title, section } = result.inverse.insert;
        const attributeValues = { [SECTION_FIELD_KEY]: sectionToStored(section) };
        list.deleted(removing, { title, durationMinutes: 0, songItemId: null, attributeValues, afterItemId: null, position: 0 }, removedTitle);
      }
      confirmed();
      return result;
    };

  /**
   * Version history's Restore. A listed field follows the value it now holds; a field not on the list stays
   * off it, so a restore never raises an offer. As with any save, only a confirmed write changes the list.
   */
  const wrapHistory = (history: HistoryClient): HistoryClient => ({
    ...history,
    saveField: async (input) => {
      const result = await history.saveField(input);
      if (result.status === 'saved') {
        const key = canonicalFieldKey(result.field);
        const before = input.baseValue ?? '';
        if (list.get(`${result.itemId}:${key}`)) {
          record(result.itemId, key, before, result.value);
          emit();
        } else if (key === TITLE_FIELD_KEY) named(result.itemId, before, result.value);
      }
      return result;
    },
  });

  /** A draft's one Save (runsheet 542): everything it stored is listed at once, so one Save gives one offer. */
  const wrapDraft =
    (send: (input: SaveDraftInput) => Promise<SaveDraftResult>) =>
    async (input: SaveDraftInput) => {
      const result = await send(input);
      if (result.status === 'failed') return result;
      const back = new Map(
        Object.entries(result.newIds).flatMap(([ref, id]) => {
          const snapshot = returning.get(`${input.saveKey}:${ref}`);
          return snapshot ? [[id, snapshot] as const] : [];
        }),
      );
      for (const change of result.changes) {
        if (change.kind === 'field') record(change.itemId, change.field, change.before, change.after);
        else if (change.kind === 'deleted') list.deleted(change.itemId, change.restore, change.title);
        else {
          const snapshot = back.get(change.itemId);
          if (snapshot) cameBack(snapshot, change.itemId);
          else list.made(change.itemId);
        }
      }
      if (result.changes.length > 0) confirmed();
      return result;
    };

  /** The older offline batch, which no screen sends now, lists what it confirms. */
  const wrapServer = (server: OfflineServer): OfflineServer => ({
    ...server,
    saveField: wrapSave(server.saveField),
    actions: wrapActions(server.actions),
    applyBatch: async (ops) => {
      const response = await server.applyBatch(ops);
      const sent = new Map(ops.map((op) => [op.opId, op]));
      for (const { opId, result } of response.results) {
        const op = sent.get(opId);
        if (result.status !== 'saved') continue;
        if (op?.kind === 'add') made(result.itemId);
        else if (op?.kind === 'saveField' && 'value' in result) {
          saved(result.itemId, result.field, op.baseValue ?? '', result.value);
        }
      }
      return response;
    },
  });

  /** Song titles seen in the editor's search, so a song change can be named. */
  const wrapServices = (services: EditorServices): EditorServices => {
    const search = services.searchSongs;
    if (!search) return services;
    return {
      ...services,
      searchSongs: async (query) => {
        const found = await search(query);
        for (const song of found) songTitles.set(String(song.id), song.title);
        return found;
      },
    };
  };

  const patch = (next: Partial<SheetState>) => {
    if (!sheet) return;
    sheet = { ...sheet, ...next };
    emit();
  };

  /** Each service reads what it still wants; null when any of them cannot be read. */
  const read = async (rows: readonly ListedChange[], to: readonly ApplyTarget[]) => {
    const fits = new Map<string, Map<number, ApplyFit>>(rows.map((row) => [row.key, new Map()]));
    const phases = new Map<number, TargetPhase>();
    try {
      await Promise.all(
        to.map(async (target) => {
          const [answers, phase] = await Promise.all([
            Promise.all(chunkChanges(changesFor(rows, target.channelId)).map((chunk) => client.read({ sourceChannelId: channelId, targetChannelId: target.channelId, changes: chunk }))),
            // Only a word beside the name: without it the sheet still works.
            client.phase(target).catch(() => null),
          ]);
          phases.set(target.channelId, phase);
          for (const answer of answers) {
            if (!answer.success) throw new Error(answer.error);
            for (const fit of answer.fits) fits.get(fit.id)?.set(target.channelId, fit);
          }
        }),
      );
    } catch (error) {
      reportActionError(error);
      return null;
    }
    return { fits, phases };
  };

  const targetIds = () => (targets ?? []).map((target) => target.channelId);

  /**
   * After a part failure, a service that reads as already holding a left change (its answer was lost, or
   * someone made the same edit) has nothing left of it. Returns false when that leaves nothing at all.
   */
  const settle = (fits: Fits) => {
    if (!sheet?.left) return true;
    const left = new Map<string, Set<number>>();
    const took = new Map<string, Set<number>>();
    const reasons = new Map<string, ReadonlyMap<number, string>>();
    const settled = new Set<number>();
    for (const row of sheet.rows) {
      const still = new Map<number, string>();
      for (const [id, reason] of sheet.left.reasons.get(row.key) ?? []) {
        const fit = fits.get(row.key)?.get(id)?.fit;
        if (fit === 'same') took.set(row.key, (took.get(row.key) ?? new Set()).add(id));
        // A delete that finds no activity has nothing left to delete.
        if (fit === 'same' || (row.kind === 'delete' && fit === 'missing')) settled.add(id);
        else still.set(id, reason);
      }
      if (still.size) {
        left.set(row.key, new Set(still.keys()));
        reasons.set(row.key, still);
      }
    }
    if (settled.size === 0) return true;
    const to = sheet.targets;
    list.applied(sheet.rows, left, targetIds(), took);
    const rest = list.rows().filter((row) => left.has(row.key));
    if (rest.length === 0) {
      sheet = null;
      toast = `Applied to ${joinNames(to.filter((target) => settled.has(target.channelId)).map(targetName))}.`;
      emit();
      return false;
    }
    patch({ rows: rest, targets: to.filter((target) => rest.some((row) => reasons.get(row.key)?.has(target.channelId))), left: { reasons, applied: true } });
    return true;
  };

  const readSheet = async () => {
    if (!sheet) return;
    const mine = ++run;
    patch({ phase: 'reading' });
    const answer = await read(sheet.rows, sheet.targets);
    if (mine !== run) return;
    if (!answer) return patch({ phase: 'error' });
    if (settle(answer.fits)) patch({ phase: 'ready', ...answer });
  };

  /**
   * Reads again each time: values in the other services may have moved. Every box starts ticked, unless
   * `kept` is the sheet being read again under the person, whose choices and reasons stay.
   */
  const open = (kept?: SheetState) => {
    const { rows, targets: to } = offered(list.rows(), targets ?? []);
    // Nothing left to offer (every value was put back while the sheet was open): it has nothing to show.
    if (to.length === 0) {
      sheet = null;
      return emit();
    }
    toast = null;
    sheet = {
      phase: 'reading',
      rows,
      targets: to,
      fits: new Map(),
      phases: new Map(),
      offRows: kept?.offRows ?? new Set(),
      offTargets: kept?.offTargets ?? new Set(),
      left: kept?.left ?? null,
    };
    void readSheet();
  };

  const close = () => {
    if (!sheet || sheet.phase === 'applying') return;
    run += 1;
    sheet = null;
    emit();
  };

  const apply = async () => {
    if (sheet?.phase !== 'ready') return;
    const shown = sheet;
    const { rows, reached } = sheetPlan(shown);
    if (reached.length === 0) return;
    // Saved again while the sheet was open: show the new value before anything is written.
    if (shown.rows.some((row) => list.get(row.key)?.version !== row.version)) return open(shown);
    const mine = ++run;
    patch({ phase: 'applying' });
    if (shown.left) {
      // Try again reads first: a value that moved since it was shown is shown before it is replaced.
      const answer = await read(shown.rows, shown.targets);
      if (mine !== run) return;
      if (!answer) return patch({ phase: 'error' });
      if (!settle(answer.fits)) return;
      if (fitsDiffer(shown.rows, shown.targets, shown.fits, answer.fits)) return patch({ phase: 'ready', ...answer });
    }

    const reasons = new Map<string, Map<number, string>>();
    const took = new Map<string, Set<number>>();
    let applied = false;
    const leave = (key: string, targetId: number, reason: string) =>
      reasons.set(key, (reasons.get(key) ?? new Map()).set(targetId, reason));
    await Promise.all(
      reached.map(async (target) => {
        const id = target.channelId;
        const selected = new Map<string, ApplySelection>();
        for (const row of rows) {
          const fit = shown.fits.get(row.key)?.get(id);
          if (goes(shown, row, id) && fit && 'seen' in fit) selected.set(row.key, { id: row.key, targetItemId: fit.targetItemId, seen: fit.seen });
        }
        for (const chunk of chunkChanges(changesFor(shown.rows, id))) {
          const sending = chunk.flatMap((change) => selected.get(change.id) ?? []);
          if (sending.length === 0) continue;
          const failed = (reason: string) => sending.forEach((selection) => leave(selection.id, id, reason));
          try {
            const result = await client.apply({ sourceChannelId: channelId, targetChannelId: id, changes: chunk, selected: sending });
            if (!result.success) failed(result.error);
            else {
              for (const outcome of result.outcomes) {
                if (outcome.status === 'left') leave(outcome.id, id, outcome.reason);
                else {
                  applied = true;
                  took.set(outcome.id, (took.get(outcome.id) ?? new Set()).add(id));
                }
              }
            }
          } catch (error) {
            reportActionError(error);
            failed(`Could not reach ${targetName(target)}. Check it before you try again.`);
          }
        }
      }),
    );

    const left = new Map([...reasons].map(([key, byTarget]) => [key, new Set(byTarget.keys())]));
    list.applied(shown.rows, left, targetIds(), took);
    const rest = list.rows().filter((row) => left.has(row.key));
    if (rest.length === 0) {
      sheet = null;
      if (left.size === 0) toast = `Applied to ${joinNames(reached.map(targetName))}.`;
      emit();
      return;
    }
    patch({
      rows: rest,
      targets: shown.targets.filter((target) => rest.some((row) => reasons.get(row.key)?.has(target.channelId))),
      fits: new Map(),
      offRows: new Set(),
      offTargets: new Set(),
      left: { reasons, applied: applied || Boolean(shown.left?.applied) },
    });
    await readSheet();
  };

  const tick = <T>(set: ReadonlySet<T>, key: T, on: boolean) => {
    const next = new Set(set);
    if (on) next.delete(key);
    else next.add(key);
    return next;
  };

  return {
    channelId,
    /** The Review button, where focus goes back when the sheet closes. */
    opener: { current: null as HTMLButtonElement | null },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    /** The plan and songs as loaded, to read field kinds, activity names and song titles from. */
    setSource(source: Pick<ServicePlan, 'activities' | 'columns'> & Partial<Pick<ServicePlan, 'serviceStartMinutes'>>, songs?: Readonly<Record<number, readonly WorkspaceSong[]>>) {
      plan = source;
      for (const found of Object.values(songs ?? {})) for (const song of found) songTitles.set(String(song.id), song.title);
    },
    wrapSave,
    wrapActions,
    wrapServer,
    wrapHistory,
    wrapDraft,
    broughtBack,
    wrapSectionChange,
    wrapServices,
    open: () => open(),
    close,
    isOpen: () => sheet !== null,
    retry: () => void readSheet(),
    apply,
    dismiss() {
      run += 1;
      list.clear();
      sheet = null;
      emit();
    },
    tickRow(key: string, on: boolean) {
      if (sheet && sheet.phase !== 'applying') patch({ offRows: tick(sheet.offRows, key, on) });
    },
    tickTarget(id: number, on: boolean) {
      if (sheet && sheet.phase !== 'applying') patch({ offTargets: tick(sheet.offTargets, id, on) });
    },
    clearToast() {
      toast = null;
      emit();
    },
    fieldName(field: string, kind: PlanFieldKind): string {
      if (kind === 'duration') return 'Duration';
      if (kind === 'section') return 'Section time';
      if (field === SONG_FIELD_KEY) return 'Song';
      if (field === SONG_KEYS_FIELD_KEY) return 'Song key';
      return plan.columns.find((column) => column.key === field)?.name ?? field;
    },
    /** A stored value as the sheet shows it. */
    show(kind: PlanFieldKind, value: string): string {
      return (kind === 'song' && songTitles.get(value)) || readableValue(kind, value, plan.serviceStartMinutes);
    },
    /** A value the server read as "Song #12" named, when its title is known. */
    showRead(kind: PlanFieldKind, value: string): string {
      const id = kind === 'song' ? /^Song #(\d+)$/.exec(value)?.[1] : undefined;
      return (id && songTitles.get(id)) || value;
    },
  };
}

export type ApplyController = ReturnType<typeof createApplyController>;
