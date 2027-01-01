'use server';

import { readableValue } from '@/lib/v3/apply/fit';
import {
  APPLY_DELETE_FIELD_KEY,
  APPLY_POINT_FIELD_KEY,
  type ApplyChange,
  type ApplyOutcome,
  type ApplySelection,
  type ApplyToTargetInput,
  type ApplyToTargetResult,
} from '@/lib/v3/apply/types';
import { htmlToPlainText } from '@/lib/richText';
import { extractChannelTime } from '@/lib/runsheetDate';
import { serverLog } from '@/lib/serverLog';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { canonicalFieldKey, fieldValuesEqual } from '@/lib/v3/plan/fields';
import { parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { songNumber } from '@/server-actions/v3/internal/songKeys';
import type { DeleteActivityResult, SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3ApplyPointSnapshot } from '@/lib/v3/store/types';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { appendChannelChanges, fetchActiveChannelPresence, storeWouldAlter } from '@/server-actions/v3/internal/storeRepository';
import {
  FIELD_BUSY_ERROR,
  readChannelRows,
  recordDeleted,
  recordPlanChanges,
  runDeleteActivity,
  runSaveField,
  snapshotOf,
  type PlanWriteContext,
} from '@/server-actions/v3/plan/operations';
import { fingerprintOf, gateApplyPair, NOT_A_TARGET, parseDeleteSeen, readLiveTarget, readPair, refusal, type LiveActivity, type LiveCell, type SourceRow } from './liveService';
import { canPutBack, canRecreate, restoredFrom } from './restorable';
import { ApplyToTargetSchema } from './schemas';

const log = serverLog('v3Apply');

type FieldChange = Extract<ApplyChange, { kind: 'field' }>;

/** One call's writes to one target. */
interface Run {
  ctx: PlanWriteContext;
  /** The target's service time, as the reasons name it. */
  time: string;
  /** The target's start, for a section's end as its own clock time. */
  startMinutes: number;
  /** The song this run has stored on a target activity. Storing it cleared that activity's key. */
  songs: Map<number, number>;
  /** The source activities as they are now, by id: whose song a key belongs to. */
  source: ReadonlyMap<number, SourceRow>;
  songKeysEnabled: boolean;
  changes: readonly ApplyChange[];
  /** Records the way back before the first write: its revision, or null, and then nothing is written. */
  ensurePoint: () => Promise<number | null>;
}

/** A selected change that has an activity to land on. */
interface Ready {
  index: number;
  change: ApplyChange;
  selection: ApplySelection;
  activity: LiveActivity;
}

type Result = Omit<Extract<ApplyOutcome, { status: 'left' }>, 'id'> | { status: 'saved' | 'same' };

const left = (reason: string, current?: string): Result => ({ status: 'left', reason, ...(current === undefined ? {} : { current }) });
const editingReason = (run: Run, name = 'Someone') => `${name} is editing this in ${run.time}. Not applied.`;
const editing = (run: Run) => left(editingReason(run));
const noPoint = (run: Run) => left(`Could not save a way back, so nothing was changed in ${run.time}.`);
const otherMatch = (time: string) => left(`The matching activity in ${time} changed. Not applied.`);
const changed = (run: Run, current?: string) => left(`This changed in ${run.time} since you looked. Not applied.`, current);

function reasonOf(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}

/** Why someone else's open editor keeps this activity from being written, or null. */
async function presenceRefusal(run: Run, itemId: number): Promise<string | null> {
  const config = getV3StoreConfig();
  // Without a store there is no presence, and no way back either, so nothing gets written.
  if (!config) return null;
  try {
    const present = await fetchActiveChannelPresence(config, run.ctx.channelId);
    const other = present.find(
      (entry) => entry.personId !== run.ctx.actor.personId && entry.mode === 'editing' && entry.editingItemId === itemId,
    );
    return other ? editingReason(run, other.displayName) : null;
  } catch (error) {
    log.warn('Could not read presence:', reasonOf(error));
    return `Could not check who is editing in ${run.time}. Not applied.`;
  }
}

async function recordApplyPoint(
  ctx: PlanWriteContext,
  sourceTime: string,
  snapshot: V3ApplyPointSnapshot,
  deleting: readonly LiveActivity[],
): Promise<number | null> {
  const config = getV3StoreConfig();
  if (!config) return null;
  const summary = `Before changes from ${sourceTime}`;
  // A restored copy loses its name with its row, so which activity it was is kept here.
  const copies = deleting.flatMap(({ id, item }) => {
    const from = restoredFrom(item, ctx.channelId);
    return from === null ? [] : [{ itemId: id, fieldKey: APPLY_DELETE_FIELD_KEY, beforeValue: String(from), summary }];
  });
  try {
    const { revision } = await appendChannelChanges(config, {
      channelId: ctx.channelId,
      actor: ctx.actor,
      entries: [{ itemId: null, fieldKey: APPLY_POINT_FIELD_KEY, summary }, ...copies],
      snapshot,
      snapshotSummary: summary,
    });
    return revision;
  } catch (error) {
    log.warn('Could not record the way back before applying changes:', reasonOf(error));
    return null;
  }
}

async function liveCell(run: Run, activity: LiveActivity, key: string): Promise<LiveCell | undefined> {
  return (await readLiveTarget(run.ctx.channelId)).activities.get(activity.id)?.cells.get(key);
}

/** After a save that did not answer: what Rock holds decides whether it is reported saved. */
async function confirmField(run: Run, activity: LiveActivity, key: string, before: LiveCell, after: string, busy: boolean): Promise<Result> {
  let now: LiveCell | undefined;
  try {
    now = await liveCell(run, activity, key);
  } catch {
    return left(`Could not confirm this change. Check ${run.time}.`);
  }
  if (!now || !fieldValuesEqual(before.kind, now.value, after)) {
    return busy ? editing(run) : left(`Rock could not save this in ${run.time}. Not applied.`);
  }
  // A busy answer after a confirmed write has already recorded it.
  if (!busy) {
    await recordPlanChanges(run.ctx, [
      { itemId: activity.id, fieldKey: key, beforeValue: before.value, afterValue: now.value, itemLabel: htmlToPlainText(activity.title) },
    ]);
  }
  return { status: 'saved' };
}

/** The source's key goes with a song that was applied, when the changes name no key of their own. */
async function carryKey(run: Run, change: FieldChange, activity: LiveActivity): Promise<Result> {
  const source = run.source.get(change.itemId);
  const named = run.changes.some(
    (other) => other.kind === 'field' && other.itemId === change.itemId && canonicalFieldKey(other.field) === SONG_KEYS_FIELD_KEY,
  );
  if (named || !run.songKeysEnabled || !source?.songKeys || songNumber(change.after) !== songNumber(String(source.songItemId ?? ''))) {
    return { status: 'saved' };
  }
  const saved = await runSaveField(run.ctx, { itemId: activity.id, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: source.songKeys }).catch((error) => {
    log.warn('Applying a song key did not answer:', reasonOf(error));
    return null;
  });
  return saved?.status === 'saved' ? { status: 'saved' } : left(`The song was applied in ${run.time}, but its key was not.`);
}

async function writeField(run: Run, change: FieldChange, selection: ApplySelection, activity: LiveActivity): Promise<Result> {
  const key = canonicalFieldKey(change.field);
  const held = activity.cells.get(key);
  if (!held) return left(`No matching activity in ${run.time}.`);
  // This run's own song write cleared the key, so it is written over an empty one, whatever the sheet showed.
  const cleared = key === SONG_KEYS_FIELD_KEY && run.songs.has(activity.id);
  const cell: LiveCell = cleared ? { kind: 'songKeys', value: '', stored: '', seen: '' } : held;
  if (fieldValuesEqual(cell.kind, cell.value, change.after)) return { status: cleared ? 'saved' : 'same' };
  if (key === SONG_KEYS_FIELD_KEY) {
    // A key is never set or taken off on another song than the one it belongs to.
    const source = run.source.get(change.itemId);
    const song = run.songs.get(activity.id) ?? songNumber(activity.cells.get(SONG_FIELD_KEY)?.value);
    if (source && song !== songNumber(String(source.songItemId ?? ''))) return left(`This activity has another song in ${run.time}.`);
  }
  if (!cleared && !fieldValuesEqual(cell.kind, cell.seen, selection.seen)) return changed(run, readableValue(cell.kind, cell.value, run.startMinutes));
  // The stored value is what the change log records as "before".
  if (!canPutBack(cell.kind, cell.stored)) return left(`What ${run.time} holds now could not be brought back. Change it there.`);

  const present = await presenceRefusal(run, activity.id);
  if (present) return left(present);
  // Looked at before the way back is recorded, so a field that cannot be written leaves no revision.
  const free = await acquireFieldLock(run.ctx.channelId, activity.id, key);
  if (!free) return editing(run);
  await free();
  if ((await run.ensurePoint()) === null) return noPoint(run);

  let saved: SaveFieldResult | null = null;
  try {
    // A name does not identify a person, so their cell is saved against what Rock stored.
    const baseValue = cell.raw ?? (cleared ? '' : selection.seen);
    saved = await runSaveField(run.ctx, { itemId: activity.id, field: key, baseValue, value: change.after }, undefined, undefined, {
      rawPersonBase: true,
      // Someone may have opened it while the way back was being recorded.
      beforeWrite: () => presenceRefusal(run, activity.id),
    });
  } catch (error) {
    log.warn('Applying a field did not answer:', reasonOf(error));
  }
  /** A song this run stored cleared the key there, so the source's goes with it. */
  const stored = async (result: Result): Promise<Result> => {
    if (key !== SONG_FIELD_KEY || result.status !== 'saved') return result;
    run.songs.set(activity.id, songNumber(change.after));
    return carryKey(run, change, activity);
  };
  if (saved?.status === 'saved') return saved.history.reason === 'unchanged' ? { status: 'same' } : stored({ status: 'saved' });
  if (saved?.status === 'conflict') {
    const theirs = cell.kind === 'person' ? (await liveCell(run, activity, key).catch(() => undefined))?.value : undefined;
    return changed(run, readableValue(cell.kind, theirs ?? saved.theirs, run.startMinutes));
  }
  if (saved && saved.reason !== 'rock-error') {
    return left(saved.reason === 'not-found' ? `This activity was deleted in ${run.time}.` : saved.error);
  }
  return stored(await confirmField(run, activity, key, cell, change.after, saved?.error === FIELD_BUSY_ERROR));
}

/** Deletes under the locks already held. An answer that does not confirm it is checked against Rock. */
async function removeActivity(run: Run, activity: LiveActivity, point: number, checkLocks: () => Promise<void>): Promise<Result> {
  let deleted: DeleteActivityResult | null = null;
  try {
    deleted = await runDeleteActivity(run.ctx, { itemId: activity.id }, checkLocks, point, () => presenceRefusal(run, activity.id));
  } catch (error) {
    log.warn('Applying a delete did not answer:', reasonOf(error));
  }
  if (deleted?.status === 'saved') return { status: 'saved' };
  if (deleted && deleted.reason !== 'rock-error') return left(deleted.error);
  let rows;
  try {
    rows = await readChannelRows(run.ctx.channelId);
  } catch {
    return left(`Could not confirm the delete. Check ${run.time}.`);
  }
  if (rows.some((row) => row.Id === activity.id)) return left(`Rock could not delete this in ${run.time}. Not applied.`);
  await recordDeleted(run.ctx, activity.id, activity.title, point, activity.section ? { [SECTION_FIELD_KEY]: 'none' } : {});
  return { status: 'saved' };
}

/** Deletes one activity while holding every one of its field locks, so no save can land in between. */
async function deleteUnchanged(run: Run, selection: ApplySelection, activity: LiveActivity): Promise<Result> {
  const present = await presenceRefusal(run, activity.id);
  if (present) return left(present);
  const locks: FieldLock[] = [];
  const checkLocks = async () => {
    const held = await Promise.all(locks.map((lock) => lock.renew()));
    if (held.includes(false)) throw new Error('A field lock was lost.');
  };
  try {
    for (const key of activity.cells.keys()) {
      const lock = await acquireFieldLock(run.ctx.channelId, activity.id, key);
      if (!lock) return editing(run);
      locks.push(lock);
    }
    const now = (await readLiveTarget(run.ctx.channelId)).activities.get(activity.id);
    if (!now) return { status: 'same' };
    if (now.fingerprint !== parseDeleteSeen(selection.seen).fingerprint) return changed(run);
    const stillPresent = await presenceRefusal(run, activity.id);
    if (stillPresent) return left(stillPresent);
    const point = await run.ensurePoint();
    if (point === null) return noPoint(run);
    try {
      await checkLocks();
    } catch {
      return editing(run);
    }
    return await removeActivity(run, activity, point, checkLocks);
  } finally {
    await Promise.all(locks.map((release) => release()));
  }
}

/** Whether this change makes an activity into a section heading. */
function isConvert(change: ApplyChange): boolean {
  return change.kind === 'field' && canonicalFieldKey(change.field) === SECTION_FIELD_KEY && !parseSection(change.before) && Boolean(parseSection(change.after));
}

/** Whether this is the 0 minutes a convert gives its heading. */
function isHeadingDuration(change: ApplyChange): boolean {
  return change.kind === 'field' && canonicalFieldKey(change.field) === DURATION_FIELD_KEY && Number(change.after) === 0;
}

/**
 * Writes the selected changes to one target. Each change stands alone: a refused or failed one is
 * reported as left and the rest still go. Edit access, the pairing of the two services and the
 * matching rows are all decided again here, from Rock.
 */
export async function applyToTarget(input: ApplyToTargetInput): Promise<ApplyToTargetResult> {
  const parsed = ApplyToTargetSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid changes.' };
  const { sourceChannelId, targetChannelId, changes, selected } = parsed.data;
  try {
    const pair = await gateApplyPair(sourceChannelId, targetChannelId);
    if (!pair) return { success: false, error: NOT_A_TARGET };
    const refused = callerRefusal({ method: 'PATCH', path: '/ContentChannelItems' });
    if (refused) return { success: false, error: refused };
    const { sourceRows, target, matches } = await readPair(sourceChannelId, targetChannelId, changes);
    const time = extractChannelTime(pair.target.name) || 'that service';

    const results: Result[] = [];
    const ready: Ready[] = [];
    const byId = new Map(changes.map((change) => [change.id, change]));
    selected.forEach((selection, index) => {
      const change = byId.get(selection.id)!;
      const reason = refusal(change, target, sourceRows);
      if (reason) {
        results[index] = left(reason);
        return;
      }
      // The activity the sheet showed is gone already, as after a delete whose answer was lost. Matching
      // again could land on another activity with the same title. One holding exactly what was read was put
      // back, as by Undo, so the delete is not done.
      if (change.kind === 'delete' && !target.rows.some((row) => row.Id === selection.targetItemId)) {
        const { fingerprint, twins } = parseDeleteSeen(selection.seen);
        const putBack = [...target.activities.values()].some(
          (live) => !twins.has(live.id) && fingerprintOf(selection.targetItemId, live.item, live.cells.keys()) === fingerprint,
        );
        results[index] = putBack ? otherMatch(time) : { status: 'same' };
        return;
      }
      // A rename already saved here no longer matches by the old title: the row the sheet showed may.
      const renamed = matches.renamed.get(change.itemId);
      const matched = matches.before.get(change.itemId) ?? (renamed === selection.targetItemId ? renamed : undefined);
      const activity = matched === undefined ? undefined : target.activities.get(matched);
      if (!activity) results[index] = left(`No matching activity in ${time}.`);
      else if (activity.id !== selection.targetItemId) results[index] = otherMatch(time);
      else ready.push({ index, change, selection, activity });
    });

    const deletes = ready.filter((item) => item.change.kind === 'delete');
    const deleted = new Set(deletes.map((item) => item.change.itemId));
    const snapshot: V3ApplyPointSnapshot = { activities: [] };
    const deletable: Ready[] = [];
    for (const item of deletes) {
      if (item.activity.fingerprint !== parseDeleteSeen(item.selection.seen).fingerprint) {
        results[item.index] = left(`This changed in ${time} since you looked. Not deleted.`);
        continue;
      }
      const kept = { itemId: item.activity.id, ...snapshotOf(item.activity.item, target.rows) };
      if (storeWouldAlter(kept) || !canRecreate(kept)) {
        results[item.index] = left(`This activity holds details that could not be brought back. Delete it in ${time}.`);
        continue;
      }
      snapshot.activities.push(kept);
      deletable.push(item);
    }

    let point: Promise<number | null> | undefined;
    const sourceTime = extractChannelTime(pair.source.name) || 'another service';
    const run: Run = {
      ctx: pair.ctx,
      time,
      startMinutes: target.startMinutes,
      songs: new Map(),
      source: new Map(sourceRows.map((row) => [row.id, row])),
      songKeysEnabled: target.songKeysEnabled,
      changes,
      ensurePoint: () => (point ??= recordApplyPoint(pair.ctx, sourceTime, snapshot, deletable.map((item) => item.activity))),
    };
    const converting = new Set(changes.filter(isConvert).map((change) => change.itemId));
    const headingMinutes = (change: ApplyChange) => isHeadingDuration(change) && converting.has(change.itemId);
    /** A key after its song, which clears the one there; minutes before a set end, checked against them; a heading's own 0 last. */
    const rank = (change: ApplyChange) => {
      const key = change.kind === 'field' ? canonicalFieldKey(change.field) : '';
      return key === SECTION_FIELD_KEY ? 2 : headingMinutes(change) ? 3 : key === SONG_KEYS_FIELD_KEY ? 1 : 0;
    };
    const fields = ready.filter((item) => item.change.kind === 'field').sort((a, b) => rank(a.change) - rank(b.change));
    const became = (itemId: number) => selected.some((selection, index) => {
      const change = byId.get(selection.id)!;
      return change.itemId === itemId && isConvert(change) && (results[index]?.status === 'saved' || results[index]?.status === 'same');
    });
    // Deletes go first; a row being deleted takes no field writes, which would change what was read.
    for (const { index, change, selection, activity } of [...deletable, ...fields]) {
      try {
        if (change.kind === 'delete') results[index] = await deleteUnchanged(run, selection, activity);
        else if (deleted.has(change.itemId)) results[index] = left('This activity is being deleted, so it was not edited.');
        // An activity that did not become a heading, refused or not ticked, keeps its minutes.
        else if (headingMinutes(change) && !activity.section && !became(change.itemId)) results[index] = left(`Not applied, because this did not become a section in ${time}.`);
        else results[index] = await writeField(run, change, selection, activity);
      } catch (error) {
        if (error instanceof CallerRefused) {
          results[index] = left(error.message);
        } else {
          log.warn('Applying a change failed:', reasonOf(error));
          results[index] = left(`Could not apply this in ${time}. Try again.`);
        }
      }
    }
    return { success: true, outcomes: selected.map(({ id }, index) => ({ id, ...results[index] })) };
  } catch (error) {
    if (error instanceof CallerRefused) return { success: false, error: error.message };
    log.warn('Could not apply changes:', reasonOf(error));
    return { success: false, error: 'Could not read this service. Nothing was changed.' };
  }
}
