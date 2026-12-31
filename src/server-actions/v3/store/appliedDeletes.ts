import 'server-only';

import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { APPLY_DELETE_FIELD_KEY, APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { canonicalFieldKey, normalizeDuration } from '@/lib/v3/plan';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot } from '@/lib/v3/plan/types';
import { RESET_POINT_FIELD_KEY } from '@/lib/v3/reset/types';
import { buildV3StoreNames } from '@/lib/v3/store/config';
import type { V3ApplyPointSnapshot, V3ChangeEntryInput, V3ChangeLogEntry, V3StoreConfig } from '@/lib/v3/store/types';
import { canRecreate, restoredFrom, restoredFromPoint, restoreKey } from '@/server-actions/v3/apply/restorable';
import { postgrestRequest } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { opMarker, readChannelRows, storedRaw, type RockItem } from '@/server-actions/v3/plan/operations';
import { readAllChanges } from '@/v3/awareness/changeLogPages';
import { valuesAtVersion, type VersionValue } from '@/v3/history/model';

export interface AppliedDelete {
  itemId: number;
  /** Names the request, so however often it is sent the activity is made once. */
  marker: string;
  /** What to recreate: the activity as deleted, with the values it had at the chosen version. */
  snapshot: ActivitySnapshot;
  /** The activity as deleted. */
  deleted: ActivitySnapshot;
  /** Every id this activity has had, oldest first: its own, and those of its restored copies. */
  family: number[];
}

export interface FoundAppliedDeletes {
  /** In the order to recreate them: an activity comes after the one it sits below. */
  gone: AppliedDelete[];
  /** Old id -> new id of those already recreated. */
  back: Record<number, number>;
}

type Listed = ActivitySnapshot & { itemId: number };

interface Listing {
  point: V3ChangeLogEntry;
  activity: Listed;
}

async function readLog(config: V3StoreConfig, channelId: number): Promise<V3ChangeLogEntry[]> {
  const log = await readAllChanges(async (query) => ({ success: true, available: true, entries: await fetchChannelChangeLog(config, channelId, query) }));
  return log.entries ?? [];
}

/** The activities each apply-point listed, oldest apply-point first per activity. */
async function readListings(config: V3StoreConfig, channelId: number, points: V3ChangeLogEntry[]): Promise<Map<number, Listing[]>> {
  const rows = await postgrestRequest<Array<{ revision: number | string; snapshot: Partial<V3ApplyPointSnapshot> | null }> | null>(config, {
    method: 'GET',
    path: buildV3StoreNames(config.tablePrefix).versionSnapshots,
    query: {
      channel_id: `eq.${channelId}`,
      revision: `in.(${points.map((point) => point.revision).join(',')})`,
      select: 'revision,snapshot',
      order: 'revision.asc',
    },
  });
  const listings = new Map<number, Listing[]>();
  for (const row of rows ?? []) {
    const point = points.find((p) => p.revision === Number(row.revision));
    if (!point) continue;
    for (const activity of row.snapshot?.activities ?? []) {
      listings.set(activity.itemId, [...(listings.get(activity.itemId) ?? []), { point, activity }]);
    }
  }
  return listings;
}

/**
 * The listing whose apply deleted this activity after `revision`, or undefined. The apply-point is
 * written before the first delete, so being listed is not enough: a logged delete is an apply's only
 * with the link to its apply-point, and any other one is Undo's.
 */
function deletedByApply(listings: Listing[], mine: V3ChangeLogEntry[], revision: number): Listing | undefined {
  if (mine.some((e) => e.fieldKey === 'activity' && e.afterValue === null)) {
    const link = mine.find((e) => e.fieldKey === APPLY_DELETE_FIELD_KEY && e.afterValue !== null);
    if (!link || link.revision <= revision) return undefined;
    return listings.find((l) => l.point.revision === Number(link.afterValue));
  }
  // A delete whose log write was lost leaves no entry, and nothing can be saved on the activity after it.
  const listing = listings.at(-1);
  return listing && listing.point.revision >= revision && !mine.some((e) => e.revision > listing.point.revision) ? listing : undefined;
}

/** Whether a row is this activity: under an id it has had, or recreated from one. */
export function isCopyOf(row: RockItem, family: number[], channelId: number): boolean {
  const from = restoredFrom(row, channelId);
  return family.includes(row.Id) || (from !== null && family.includes(from));
}

/** A row this same request began and did not finish: asking again finishes it. */
export function isHalfMade(row: RockItem, marker: string): boolean {
  const key = marker.slice(marker.indexOf(':'));
  return row.ForeignKey !== marker && Boolean(row.ForeignKey?.endsWith(key));
}

/** Every id each activity has had, from the copies restores made: those still there and those applied away. */
function families(entries: V3ChangeLogEntry[], rows: RockItem[], channelId: number): (itemId: number) => number[] {
  const known = new Map<number, Set<number>>();
  const join = (copy: number, from: number) => {
    const family = new Set([...(known.get(from) ?? [from]), ...(known.get(copy) ?? [copy])]);
    for (const id of family) known.set(id, family);
  };
  for (const { fieldKey, itemId, beforeValue } of entries) {
    if (fieldKey === APPLY_DELETE_FIELD_KEY && itemId !== null && beforeValue !== null) join(itemId, Number(beforeValue));
  }
  for (const row of rows) {
    const from = restoredFrom(row, channelId);
    if (from !== null) join(row.Id, from);
  }
  return (itemId) => [...(known.get(itemId) ?? [itemId])].sort((a, b) => a - b);
}

/** The revisions that saved the whole runsheet, for a reset or a put back. */
function resetRevisions(entries: V3ChangeLogEntry[]): Set<number> {
  return new Set(entries.filter((e) => e.fieldKey === RESET_POINT_FIELD_KEY).map((e) => e.revision));
}

/** Every id each activity has had, how many logged links say so, and the revisions of resets and put backs. */
export async function readFamilies(config: V3StoreConfig, channelId: number, rows: RockItem[]): Promise<{ familyOf: (itemId: number) => number[]; links: number; resets: Set<number> }> {
  const entries = await readLog(config, channelId);
  const links = entries.filter((e) => e.fieldKey === APPLY_DELETE_FIELD_KEY && e.beforeValue !== null).length;
  return { familyOf: families(entries, rows, channelId), links, resets: resetRevisions(entries) };
}

/** Added after the version, so it was never part of it. */
function madeAfter(mine: V3ChangeLogEntry[], revision: number): boolean {
  return mine.some(
    (e) => e.revision > revision && e.beforeValue === null && (e.fieldKey === 'activity' || canonicalFieldKey(e.fieldKey) === TITLE_FIELD_KEY),
  );
}

function withValue(activity: ActivitySnapshot, field: string, value: string): ActivitySnapshot {
  if (field === DURATION_FIELD_KEY) return { ...activity, durationMinutes: normalizeDuration(value) };
  if (field === SONG_FIELD_KEY) return { ...activity, songItemId: Number(value) > 0 ? Number(value) : value === '0' ? 0 : null };
  const attributeValues = { ...activity.attributeValues };
  if (value) attributeValues[field] = value;
  else delete attributeValues[field];
  return { ...activity, title: field === TITLE_FIELD_KEY ? value : activity.title, attributeValues };
}

/** A value the recreate would refuse, a blank title among them, stays as the activity was deleted. */
function withValues(activity: ActivitySnapshot, values: VersionValue[]): ActivitySnapshot {
  let result = activity;
  for (const { field, value } of values) {
    if (value === null) continue;
    const next = withValue(result, field, value);
    if (canRecreate(next)) result = next;
  }
  return result;
}

function fieldValues({ title, durationMinutes, songItemId, attributeValues }: ActivitySnapshot): Record<string, string> {
  return {
    ...attributeValues,
    [TITLE_FIELD_KEY]: title,
    [DURATION_FIELD_KEY]: String(durationMinutes),
    [SONG_FIELD_KEY]: String(songItemId ?? ''),
  };
}

/**
 * The change-log entries for the values a recreated activity does not share with the one deleted.
 * Without them, restoring a later version would not know what the new activity held before.
 */
export function changedSinceDelete({ deleted, snapshot }: Pick<AppliedDelete, 'deleted' | 'snapshot'>, newId: number): V3ChangeEntryInput[] {
  const was = fieldValues(deleted);
  const now = fieldValues(snapshot);
  const itemLabel = htmlToPlainText(snapshot.title);
  return Object.keys({ ...was, ...now })
    .filter((key) => (was[key] ?? '') !== (now[key] ?? ''))
    .map((fieldKey) => ({ itemId: newId, fieldKey, beforeValue: was[fieldKey] ?? '', afterValue: now[fieldKey] ?? '', itemLabel }));
}

/**
 * The row that already stands in for a deleted activity: the one an earlier restore of this delete
 * made, any other copy of it, or one with its sibling key made since the apply (Undo).
 */
function standIn(
  rows: RockItem[],
  entries: V3ChangeLogEntry[],
  marker: string,
  family: number[],
  channelId: number,
  { point, activity }: Listing,
): RockItem | undefined {
  const siblingKey = activity.attributeValues[SIBLINGKEY_ATTRIBUTE_KEY];
  return (
    rows.find((row) => isCopyOf(row, family, channelId) && !isHalfMade(row, marker)) ??
    rows.find(
      (row) =>
        Boolean(siblingKey) &&
        storedRaw(row, SIBLINGKEY_ATTRIBUTE_KEY) === siblingKey &&
        entries.some((e) => e.itemId === row.Id && e.fieldKey === 'activity' && e.beforeValue === null && e.revision > point.revision),
    )
  );
}

/** What applies deleted after `revision`: what is still gone, and what a restore has already remade. */
export async function findAppliedDeletes(config: V3StoreConfig, channelId: number, revision: number): Promise<FoundAppliedDeletes> {
  const entries = await readLog(config, channelId);
  const points = entries.filter((e) => e.fieldKey === APPLY_POINT_FIELD_KEY);
  const resets = resetRevisions(entries);
  if (points.length === 0 && resets.size === 0) return { gone: [], back: {} };

  const [listings, rows] = await Promise.all([
    points.length > 0 ? readListings(config, channelId, points) : new Map<number, Listing[]>(),
    readChannelRows(channelId),
  ]);
  const live = new Set(rows.map((row) => row.Id));
  const values = [...valuesAtVersion(entries, revision).values()];
  const familyOf = families(entries, rows, channelId);

  const gone: Array<AppliedDelete & { point: number }> = [];
  const back: Record<number, number> = {};
  // What a reset took out and a put back made again goes on as its copy.
  for (const row of rows) {
    if (!resets.has(restoredFromPoint(row, channelId) ?? 0)) continue;
    for (const id of familyOf(row.Id)) {
      if (!live.has(id) && !madeAfter(entries.filter((e) => e.itemId === id), revision)) back[id] = row.Id;
    }
  }
  for (const [itemId, listed] of listings) {
    if (live.has(itemId)) continue;
    const mine = entries.filter((e) => e.itemId === itemId);
    const listing = deletedByApply(listed, mine, revision);
    if (!listing || madeAfter(mine, revision)) continue;
    // With no logged delete, a later reset may be what took it out. That is put back as a whole, never one by one.
    if (!mine.some((e) => e.fieldKey === 'activity' && e.afterValue === null) && [...resets].some((reset) => reset > listing.point.revision)) continue;
    const point = listing.point.revision;
    const marker = opMarker(restoreKey(channelId, point, itemId));
    const family = familyOf(itemId);
    const remade = standIn(rows, entries, marker, family, channelId, listing);
    if (remade) {
      // The other copies it has had are gone too, and their changes belong to the one there now.
      for (const id of family) if (!live.has(id)) back[id] = remade.Id;
      continue;
    }
    const { itemId: _old, ...deleted } = listing.activity;
    gone.push({ itemId, marker, point, family, deleted, snapshot: withValues(deleted, values.filter((v) => v.itemId === itemId)) });
  }
  // The latest apply is undone first: its deletes may be what an earlier one's activities sit below.
  gone.sort((a, b) => b.point - a.point || a.snapshot.position - b.snapshot.position);
  return { gone, back };
}
