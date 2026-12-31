import 'server-only';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { serverLog } from '@/lib/serverLog';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { resolveFieldKind } from '@/lib/v3/plan';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { activityRows, differingKeys, nameOf, sameContent, savedRow, stableText } from '@/lib/v3/reset/model';
import type { ResetRecord, RowContent, SavedRow, StepResetResult, WantedRow } from '@/lib/v3/reset/types';
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID } from '@/lib/v3/templates/model';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { restoreKey } from '@/server-actions/v3/apply/restorable';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import {
  FALLBACK_DURATION_ATTRIBUTE_ID,
  isFailure,
  opMarker,
  pendingMarker,
  readChannelRows,
  readItemColumns,
  resolveOwnedItem,
  type RockItem,
} from '@/server-actions/v3/plan/operations';
import type { DynamicAttributeColumn } from '@/types/Runsheet';

const log = serverLog('v3Reset');

/** No new row is begun after this long: a page action ends at 60 s, and one Rock call may take 15 s. */
export const STEP_BUDGET_MS = 20_000;
const APPROVED_STATUS = 2;

/** Stops a step with an answer for the person. */
class Stopped extends Error {
  constructor(readonly reason: 'edited' | 'busy', readonly activity: string, message: string) {
    super(message);
  }
}

export interface Work {
  channelId: number;
  revision: number;
  record: ResetRecord;
}

/** Names the row a step makes, so that however often it is sent there is one. A copy's name says what it is a copy of. */
export function markerOf({ channelId, revision }: Work, wanted: WantedRow, index: number): string {
  return opMarker(wanted.was === null ? `rs-${channelId}-${revision}-${index}` : restoreKey(channelId, revision, wanted.was));
}

interface Placed {
  row: RockItem;
  /** `half`: made by an earlier call that did not finish its fields. */
  state: 'kept' | 'made' | 'half';
}

export function placeOf(work: Work, rows: readonly RockItem[], wanted: WantedRow, index: number): Placed | null {
  const kept = wanted.liveId === null ? undefined : rows.find((row) => row.Id === wanted.liveId);
  if (kept) return { row: kept, state: 'kept' };
  const marker = markerOf(work, wanted, index);
  const made = rows.find((row) => row.ForeignKey === marker);
  if (made) return { row: made, state: 'made' };
  const half = rows.find((row) => row.ForeignKey === pendingMarker(marker));
  return half ? { row: half, state: 'half' } : null;
}

/** Half-made rows beside the one that counts: a create Rock finished only after it was sent again. */
function surplus(work: Work, rows: readonly RockItem[]): RockItem[] {
  const placed = new Set<number | undefined>();
  const pending = new Set<string>();
  work.record.wanted.forEach((wanted, index) => {
    placed.add(placeOf(work, rows, wanted, index)?.row.Id);
    pending.add(pendingMarker(markerOf(work, wanted, index)));
  });
  return rows.filter((row) => pending.has(row.ForeignKey ?? '') && !placed.has(row.Id));
}

/** The saved rows the operation takes out, that are still there. */
function leaving(work: Work, rows: readonly RockItem[]): SavedRow[] {
  const staying = new Set(work.record.wanted.map((wanted) => wanted.liveId));
  const live = new Set(rows.map((row) => row.Id));
  return work.record.activities.filter((row) => !staying.has(row.id) && live.has(row.id));
}

const asWanted = (row: RockItem, wanted: WantedRow) => sameContent(savedRow(row), wanted) && (row.Order ?? 0) === wanted.order;

function unplaced(work: Work, rows: readonly RockItem[]): WantedRow[] {
  return work.record.wanted.filter((wanted, index) => {
    const place = placeOf(work, rows, wanted, index);
    return !place || place.state === 'half' || (place.state === 'kept' && !asWanted(place.row, wanted));
  });
}

export interface Progress {
  done: number;
  total: number;
  /** Whether the runsheet differs from the saved one in a way its writes would leave. Asked only right after they were sent. */
  landed: boolean;
  /** Every row it makes was there at some point, as far as the saved ones that are gone can tell. For showing only. */
  allMade: boolean;
}

export function progressOf(work: Work, rows: readonly RockItem[]): Progress {
  const { activities, wanted } = work.record;
  const staying = wanted.filter((row) => row.liveId !== null);
  const toLeave = activities.length - staying.length;
  const stillThere = leaving(work, rows).length;
  const left = unplaced(work, rows);
  const places = wanted.map((row, index) => placeOf(work, rows, row, index));
  const allMade = left.length === 0 || stillThere < toLeave;
  const touched = staying.some((row) => {
    const live = rows.find((r) => r.Id === row.liveId);
    const saved = activities.find((a) => a.id === row.liveId);
    return !live || !saved || !sameContent(savedRow(live), saved) || (live.Order ?? 0) !== saved.order;
  });
  return {
    // Once saved rows are leaving, a made row that is gone was deleted by someone, not left to make.
    done: (allMade ? wanted.length : wanted.length - left.length) + toLeave - stillThere,
    total: wanted.length + toLeave,
    landed: stillThere < toLeave || touched || places.some((place) => place && place.state !== 'kept'),
    allMade,
  };
}

/** One step's writes. Only this runsheet's own rows and their attribute values: never the channel, a schedule, group or location. */
class RowWriter {
  sent = false;

  constructor(
    private readonly work: Work,
    private readonly columns: readonly DynamicAttributeColumn[],
  ) {}

  private attributeId(key: string): number {
    const id = this.columns.find((column) => column.key === key)?.id ?? (key === DURATION_FIELD_KEY ? FALLBACK_DURATION_ATTRIBUTE_ID : undefined);
    if (!id) throw new Error(`Rock has no field ${key} on this runsheet.`);
    return id;
  }

  /** Writes exactly the values that differ, as Rock stored them before. */
  private async writeValues(row: RockItem, wanted: RowContent): Promise<void> {
    const keys = differingKeys(savedRow(row), wanted);
    if (keys.length === 0) return;
    const ids = new Map(keys.map((key) => [key, this.attributeId(key)]));
    const stored = (await rockGet(
      '/AttributeValues',
      { $filter: `EntityId eq ${row.Id} and (${[...ids.values()].map((id) => `AttributeId eq ${id}`).join(' or ')})`, $select: 'Id,AttributeId' },
      true,
      { mustBeList: true },
    )) as Array<{ Id: number; AttributeId: number }>;
    this.sent = true;
    const writes = await Promise.allSettled(
      keys.map((key) => {
        const Value = wanted.values[key] ?? '';
        const existing = stored.find((value) => value.AttributeId === ids.get(key));
        if (existing) return rockPatch(`/AttributeValues/${existing.Id}`, { Value });
        return Value ? rockPost('/AttributeValues', { AttributeId: ids.get(key), EntityId: row.Id, Value }) : undefined;
      }),
    );
    const refused = writes.find((write) => write.status === 'rejected');
    if (refused) throw refused.reason;
  }

  /** Makes a row, or finishes the one an earlier call began. It reads as made only once it holds everything. */
  async make(wanted: WantedRow, marker: string, half: RockItem | undefined): Promise<void> {
    let row = half;
    if (!row) {
      const fields = {
        ...wanted.item,
        ContentChannelId: this.work.channelId,
        ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
        Title: wanted.title,
        Order: wanted.order,
        Status: wanted.item?.Status ?? APPROVED_STATUS,
        ForeignKey: pendingMarker(marker),
      };
      this.sent = true;
      const created = (await rockPost('/ContentChannelItems', fields)) as number | { Id?: number } | null;
      const id = Number(typeof created === 'object' ? created?.Id : created);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Rock did not return the new row.');
      row = { ...fields, Id: id };
    }
    await this.writeValues(row, wanted);
    this.sent = true;
    await rockPatch(`/ContentChannelItems/${row.Id}`, { ForeignKey: marker });
  }

  /** Gives a row that stayed what it held. A value that is neither the saved nor the wanted one is someone's edit since. */
  async mend(id: number, wanted: WantedRow, saved: SavedRow): Promise<void> {
    await this.guarded(id, saved, async (row) => {
      const now = savedRow(row);
      const either = (value: string | number, a: string | number, b: string | number) => value === a || value === b;
      const mine =
        either(now.title, saved.title, wanted.title) &&
        either(now.order, saved.order, wanted.order) &&
        [...differingKeys(now, wanted)].every((key) => (now.values[key] ?? '') === (saved.values[key] ?? ''));
      if (!mine) throw edited(saved);
      const item = {
        ...(now.title === wanted.title ? {} : { Title: wanted.title }),
        ...(now.order === wanted.order ? {} : { Order: wanted.order }),
      };
      if (Object.keys(item).length > 0) {
        this.sent = true;
        await rockPatch(`/ContentChannelItems/${id}`, item);
      }
      await this.writeValues(row, wanted);
    });
  }

  /** Takes out a saved row, only while it still reads as it was saved. */
  async remove(saved: SavedRow): Promise<void> {
    await this.guarded(saved.id, saved, async (row) => {
      const now = savedRow(row);
      if (!sameContent(now, saved) || stableText(now.item) !== stableText(saved.item) || now.order !== saved.order) throw edited(saved);
      this.sent = true;
      await rockDelete(`/ContentChannelItems/${saved.id}`);
    });
  }

  /** Takes out a surplus half-made row, which holds nothing of anyone's. */
  async drop(row: RockItem): Promise<void> {
    this.sent = true;
    await rockDelete(`/ContentChannelItems/${row.Id}`);
  }

  /** Runs `write` on a fresh read of the row, holding its field locks so that no save lands in between. */
  private async guarded(id: number, saved: SavedRow, write: (row: RockItem) => Promise<void>): Promise<void> {
    const keys = [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, SECTION_FIELD_KEY, ...this.columns.map((column) => column.key)];
    const editable = [...new Set(keys)].filter((key) => resolveFieldKind(key, this.columns));
    const locks = await Promise.all(editable.map((key) => acquireFieldLock(this.work.channelId, id, key)));
    try {
      if (locks.includes(null)) throw new Stopped('busy', nameOf(saved), `"${nameOf(saved)}" is being saved by someone else.`);
      const row = await resolveOwnedItem(this.work.channelId, id);
      if (isFailure(row)) {
        // Gone already, as after a delete whose answer was lost.
        if (row.reason === 'not-found') return;
        throw new Error(row.error);
      }
      await write(row);
    } finally {
      await Promise.all(locks.filter((lock): lock is FieldLock => lock !== null).map((release) => release()));
    }
  }
}

function edited(saved: SavedRow): Stopped {
  return new Stopped('edited', nameOf(saved), `"${nameOf(saved)}" was changed since the runsheet was saved, so it was left as it is.`);
}

/** Works until the operation is complete or the time is up. True when nothing is left. */
async function workOn(work: Work, writer: RowWriter, rows: readonly RockItem[]): Promise<boolean> {
  const until = Date.now() + STEP_BUDGET_MS;
  const saved = new Map(work.record.activities.map((row) => [row.id, row]));
  // Asked of the rows themselves: a saved row someone deleted meanwhile says nothing about the ones to make.
  if (unplaced(work, rows).length > 0) {
    for (const [index, wanted] of work.record.wanted.entries()) {
      const place = placeOf(work, rows, wanted, index);
      if (place?.state === 'made' || (place?.state === 'kept' && asWanted(place.row, wanted))) continue;
      if (Date.now() >= until) return false;
      if (place?.state === 'kept') await writer.mend(place.row.Id, wanted, saved.get(place.row.Id)!);
      else await writer.make(wanted, markerOf(work, wanted, index), place?.row);
    }
    // Nothing is taken out on the word of the writes alone.
    rows = await readChannelRows(work.channelId);
    if (unplaced(work, rows).length > 0) return false;
  }
  for (const row of leaving(work, rows)) {
    if (Date.now() >= until) return false;
    await writer.remove(row);
  }
  rows = await readChannelRows(work.channelId);
  const extra = surplus(work, rows);
  for (const row of extra) await writer.drop(row);
  return extra.length === 0 && leaving(work, rows).length === 0;
}

/** The activities that do not read as they were saved, by name. */
export function differences(work: Work, rows: readonly RockItem[]): string[] {
  const live = activityRows(rows);
  const places = work.record.wanted.map((wanted, index) => ({ wanted, id: placeOf(work, rows, wanted, index)?.row.Id }));
  const expected = new Set(places.map(({ id }) => id));
  const names = live.filter((row) => !expected.has(row.Id)).map((row) => nameOf(savedRow(row)));
  const order = live.filter((row) => expected.has(row.Id)).map((row) => row.Id);
  const present = places.filter(({ id }) => id !== undefined);
  for (const { wanted, id } of places) {
    const row = live.find((r) => r.Id === id);
    const place = present.findIndex((p) => p.id === id);
    if (!row || !sameContent(savedRow(row), wanted) || order[place] !== id) names.push(nameOf(wanted));
  }
  return [...new Set(names)];
}

const ROCK_STOPPED = 'Rock stopped answering.';

/**
 * One step of a reset or put back. Safe to send again: it goes by the saved record and what Rock holds now.
 * `begun`: an earlier step has written.
 */
export async function runStep(work: Work, begun: boolean): Promise<Exclude<StepResetResult, { status: 'failed' }>> {
  let writer: RowWriter | undefined;
  try {
    const [rows, columns] = await Promise.all([
      readChannelRows(work.channelId),
      readItemColumns(work.channelId, RUNSHEET_CONTENT_CHANNEL_TYPE_ID),
    ]);
    writer = new RowWriter(work, columns);
    const finished = await workOn(work, writer, rows);
    const now = await readChannelRows(work.channelId);
    if (!finished) {
      const { done, total } = progressOf(work, now);
      return { status: 'working', done, total };
    }
    const wrong = work.record.kind === 'put-back' ? differences(work, now) : [];
    return wrong.length > 0 ? { status: 'differs', activities: wrong } : { status: 'done' };
  } catch (error) {
    if (error instanceof CallerRefused) throw error;
    const changed = begun || (writer?.sent === true && (await landed(work)));
    if (error instanceof Stopped) return { status: 'stopped', reason: error.reason, activity: error.activity, changed, error: error.message };
    log.warn('A reset step did not finish:', error instanceof Error ? error.message : error);
    return { status: 'stopped', reason: 'rock', changed, error: ROCK_STOPPED };
  } finally {
    if (writer?.sent) invalidatePlanCache(work.channelId);
  }
}

/** Whether a write that failed or did not answer reached Rock. Unknown counts as yes. */
async function landed(work: Work): Promise<boolean> {
  return readChannelRows(work.channelId).then((rows) => progressOf(work, rows).landed, () => true);
}
