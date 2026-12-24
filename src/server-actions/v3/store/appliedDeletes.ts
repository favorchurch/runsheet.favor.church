import 'server-only';

import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import { canonicalFieldKey, normalizeDuration, validateFieldValue } from '@/lib/v3/plan';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot } from '@/lib/v3/plan/types';
import { buildV3StoreNames } from '@/lib/v3/store/config';
import type { V3ApplyPointSnapshot, V3ChangeEntryInput, V3ChangeLogEntry, V3StoreConfig } from '@/lib/v3/store/types';
import { postgrestRequest } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { opMarker, readChannelRows, storedRaw, type RockItem } from '@/server-actions/v3/plan/operations';
import { readAllChanges } from '@/v3/awareness/changeLogPages';
import { valuesAtVersion, type VersionValue } from '@/v3/history/model';

/**
 * An apply records its deletes in the same server call as its apply-point, which the platform ends
 * after 300 s. A later delete of a listed activity was made by hand, and Undo owns it.
 */
const APPLY_WINDOW_MS = 5 * 60_000;

export interface AppliedDelete {
  itemId: number;
  /** Names the request, so however often it is sent the activity is made once. */
  marker: string;
  /** What to recreate: the activity as deleted, with the values it had at the chosen version. */
  snapshot: ActivitySnapshot;
  /** The activity as deleted. */
  deleted: ActivitySnapshot;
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
 * written before the first delete, so being listed is not enough: a delete the apply left (the
 * activity is still there, or someone removed it later by hand) is not one of its deletes.
 */
function deletedByApply(listings: Listing[], mine: V3ChangeLogEntry[], revision: number): Listing | undefined {
  const deletion = mine.find((e) => e.fieldKey === 'activity' && e.afterValue === null);
  const listing = listings.findLast((l) => !deletion || l.point.revision < deletion.revision);
  if (!listing) return undefined;
  const { point } = listing;
  if (deletion) {
    const byApply = deletion.actorPersonId === point.actorPersonId && Date.parse(deletion.changedAt) - Date.parse(point.changedAt) <= APPLY_WINDOW_MS;
    return byApply && deletion.revision > revision ? listing : undefined;
  }
  // A delete Rock never confirmed leaves no entry, and nothing can be saved on the activity after it.
  return point.revision >= revision && !mine.some((e) => e.revision > point.revision) ? listing : undefined;
}

/** Added after the version, so it was never part of it. */
function madeAfter(mine: V3ChangeLogEntry[], revision: number): boolean {
  return mine.some(
    (e) => e.revision > revision && e.beforeValue === null && (e.fieldKey === 'activity' || canonicalFieldKey(e.fieldKey) === TITLE_FIELD_KEY),
  );
}

function withValues(activity: ActivitySnapshot, values: VersionValue[]): ActivitySnapshot {
  let { title, durationMinutes, songItemId } = activity;
  const attributeValues = { ...activity.attributeValues };
  for (const { field, value } of values) {
    // A title that was blank then cannot be recreated blank: the one deleted stays.
    if (value === null || (field === TITLE_FIELD_KEY && validateFieldValue('title', value))) continue;
    if (field === DURATION_FIELD_KEY) durationMinutes = normalizeDuration(value);
    else if (field === SONG_FIELD_KEY) songItemId = Number(value) > 0 ? Number(value) : null;
    else {
      if (field === TITLE_FIELD_KEY) title = value;
      if (value) attributeValues[field] = value;
      else delete attributeValues[field];
    }
  }
  return { ...activity, title, durationMinutes, songItemId, attributeValues };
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
export function changedSinceDelete({ deleted, snapshot }: AppliedDelete, newId: number): V3ChangeEntryInput[] {
  const was = fieldValues(deleted);
  const now = fieldValues(snapshot);
  const itemLabel = htmlToPlainText(snapshot.title);
  return Object.keys({ ...was, ...now })
    .filter((key) => (was[key] ?? '') !== (now[key] ?? ''))
    .map((fieldKey) => ({ itemId: newId, fieldKey, beforeValue: was[fieldKey] ?? '', afterValue: now[fieldKey] ?? '', itemLabel }));
}

/**
 * The row that already stands in for a deleted activity: the one an earlier restore of this delete
 * made, or one with its sibling key made since the apply (a restore of a later copy, or Undo).
 */
function standIn(rows: RockItem[], entries: V3ChangeLogEntry[], marker: string, { point, activity }: Listing): RockItem | undefined {
  const siblingKey = activity.attributeValues[SIBLINGKEY_ATTRIBUTE_KEY];
  return (
    rows.find((row) => row.ForeignKey === marker) ??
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
  if (points.length === 0) return { gone: [], back: {} };

  const [listings, rows] = await Promise.all([
    readListings(config, channelId, points),
    readChannelRows(channelId),
  ]);
  const live = new Set(rows.map((row) => row.Id));
  const values = [...valuesAtVersion(entries, revision).values()];

  const gone: Array<AppliedDelete & { point: number }> = [];
  const back: Record<number, number> = {};
  for (const [itemId, listed] of listings) {
    if (live.has(itemId)) continue;
    const mine = entries.filter((e) => e.itemId === itemId);
    const listing = deletedByApply(listed, mine, revision);
    if (!listing || madeAfter(mine, revision)) continue;
    const point = listing.point.revision;
    const marker = opMarker(`ap-${channelId}-${point}-${itemId}`);
    const remade = standIn(rows, entries, marker, listing);
    if (remade) {
      back[itemId] = remade.Id;
      continue;
    }
    const { itemId: _old, ...deleted } = listing.activity;
    gone.push({ itemId, marker, point, deleted, snapshot: withValues(deleted, values.filter((v) => v.itemId === itemId)) });
  }
  // The latest apply is undone first: its deletes may be what an earlier one's activities sit below.
  gone.sort((a, b) => b.point - a.point || a.snapshot.position - b.snapshot.position);
  return { gone, back };
}
