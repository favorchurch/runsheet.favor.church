import { htmlToPlainText } from '@/lib/richText';
import { readableValue } from '@/lib/v3/apply/fit';
import { APPLY_DELETE_FIELD_KEY } from '@/lib/v3/apply/types';
import { RESET_MARK_FIELD_KEY, RESET_POINT_FIELD_KEY } from '@/lib/v3/reset/types';
import { canonicalFieldKey, fieldValuesEqual, resolveFieldKind, validateFieldValue } from '@/lib/v3/plan/fields';
import { parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { sectionSummary } from '@/lib/v3/sections/change/words';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type SaveFieldInput, type ServicePlan } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { PREP_START_FIELD_KEY } from '@/server-actions/v3/prep/types';
import { givenUpResets, isApplyRecord } from '@/v3/awareness/model';
import type { AppliedDeletes } from './types';

/** One saved version: every change recorded by one save (one revision). */
export interface HistoryVersion {
  revision: number;
  at: string;
  by: string;
  summary: string;
}

/** The store keeps at most this many characters of a value: a value this long may be cut short. */
export const STORED_VALUE_MAX = 10_000;

/** Changes to the activity list itself: Restore leaves these alone (Undo and Restore activity own them). */
const STRUCTURAL_FIELDS = new Set(['activity', 'order']);

function sentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?…"”]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

type PlanLike = Pick<ServicePlan, 'columns' | 'activities'> & Partial<Pick<ServicePlan, 'serviceStartMinutes'>>;

const GENERATED_SUMMARY = /^(Set|Updated|Cleared) /;
/** The generated form for a SECTION entry, which would name the key and quote the stored value. */
const GENERATED_SECTION_SUMMARY = /^(Set|Updated|Cleared) SECTION\b/;
const PREVIEW_LENGTH = 80;
const MERGE_WINDOW_MS = 2 * 60_000;

function plain(html: string | null | undefined): string {
  return htmlToPlainText(html ?? '').replace(/\s+/g, ' ').trim();
}

function preview(text: string): string {
  return text.length <= PREVIEW_LENGTH ? text : `${text.slice(0, PREVIEW_LENGTH - 1)}…`;
}

/** "ACTIVITYTITLE" is the database key; people see "Title". Team columns use their own names. */
export function fieldLabel(fieldKey: string, plan: PlanLike | undefined): string {
  const key = canonicalFieldKey(fieldKey);
  if (key === TITLE_FIELD_KEY) return 'Title';
  if (key === DURATION_FIELD_KEY) return 'Duration';
  if (key === SONG_FIELD_KEY) return 'Song';
  if (key === SONG_KEYS_FIELD_KEY) return 'Song key';
  if (key === SECTION_FIELD_KEY) return 'Section time';
  const column = plan?.columns.find((col) => col.key === key);
  if (column?.name) return column.name;
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Field';
}

/**
 * The line a version shows for one entry. Entries the app generated ("Updated ACTIVITYTITLE on ...",
 * "Set X to \"<p>...</p>\"") are rebuilt with the field's display name and plain text; a summary
 * someone wrote is shown as written.
 */
export function readableSummary(entry: V3ChangeLogEntry, plan?: PlanLike): string {
  if (!GENERATED_SUMMARY.test(entry.summary) || !entry.fieldKey || isRestrictedPreacherNoteField(entry.fieldKey)) return entry.summary;
  // The server words a section change itself, and "Set section time on …" is already plain.
  const section = canonicalFieldKey(entry.fieldKey) === SECTION_FIELD_KEY;
  if (section && !GENERATED_SECTION_SUMMARY.test(entry.summary)) return entry.summary;
  const label = fieldLabel(entry.fieldKey, plan);
  const activity = entry.itemId === null ? undefined : plan?.activities.find((a) => a.id === entry.itemId);
  const stored = /\son "(.*?)"(?:\sto\s|$)/.exec(entry.summary)?.[1];
  const itemText = activity?.titleText || plain(stored);
  if (section) return sectionSummary(preview(itemText), entry.beforeValue, entry.afterValue, plan?.serviceStartMinutes);
  const itemSuffix = itemText ? ` on "${preview(itemText)}"` : '';
  const before = plain(entry.beforeValue);
  const after = plain(entry.afterValue);
  if (canonicalFieldKey(entry.fieldKey) === SONG_KEYS_FIELD_KEY) {
    if (!before && after) return `Set song key${itemSuffix} to ${preview(after)}`;
    if (before && !after) return `Cleared song key${itemSuffix} (was ${preview(before)})`;
    if (before && after) return `Song key${itemSuffix}: ${preview(before)} to ${preview(after)}`;
  }
  if (!before && after) return `Set ${label}${itemSuffix} to "${preview(after)}"`;
  if (before && !after) return `Cleared ${label}${itemSuffix}`;
  return `Updated ${label}${itemSuffix}`;
}

/** Whether this is the 0 minutes a convert gave its heading: the convert's own line says it. */
function saidByConvert(entry: V3ChangeLogEntry, version: readonly V3ChangeLogEntry[]): boolean {
  return (
    canonicalFieldKey(entry.fieldKey) === DURATION_FIELD_KEY &&
    Number(entry.afterValue) === 0 &&
    version.some((e) => e.itemId === entry.itemId && e.fieldKey === SECTION_FIELD_KEY && !parseSection(e.beforeValue) && parseSection(e.afterValue))
  );
}

/** The resets and put backs that saved the whole runsheet, oldest first. */
export function resetPoints(entries: readonly V3ChangeLogEntry[]): number[] {
  const gone = givenUpResets(entries);
  return entries
    .filter((e) => e.fieldKey === RESET_POINT_FIELD_KEY && !gone.has(e.revision))
    .map((e) => e.revision)
    .sort((a, b) => a - b);
}

/** Whether a restore to `revision` still has something to take back that was changed before the reset `point`. */
export function changedBefore(entries: readonly V3ChangeLogEntry[], revision: number, point: number): boolean {
  const gone = givenUpResets(entries);
  return entries.some((e) => e.revision > revision && e.revision < point && !gone.has(e.revision) && !isApplyRecord(e) && e.fieldKey !== PREP_START_FIELD_KEY);
}

/**
 * The log for a restore, once the runsheet is back as it was before the reset `point`: what was changed between that
 * reset and the last put back is undone already, on activities that are gone.
 */
export function withoutUndone(entries: readonly V3ChangeLogEntry[], point: number): V3ChangeLogEntry[] {
  const last = resetPoints(entries).at(-1) ?? point;
  return entries.filter((e) => e.revision < point || e.revision > last || isApplyRecord(e) || e.fieldKey === PREP_START_FIELD_KEY);
}

/**
 * Groups the change log into versions, newest first, one summary line per version. Neighbouring
 * versions by the same person within two minutes with the same line (one editing burst, saved as
 * several revisions) show once, under the newest revision.
 */
export function groupVersions(entries: readonly V3ChangeLogEntry[], plan?: PlanLike): HistoryVersion[] {
  const byRevision = new Map<number, V3ChangeLogEntry[]>();
  const gone = givenUpResets(entries);
  for (const entry of entries) {
    if (entry.fieldKey === RESET_MARK_FIELD_KEY || gone.has(entry.revision)) continue;
    const list = byRevision.get(entry.revision);
    if (list) list.push(entry);
    else byRevision.set(entry.revision, [entry]);
  }
  return Array.from(byRevision, ([revision, list]) => {
    const ordered = [...list].sort((a, b) => a.entryIndex - b.entryIndex);
    return {
      revision,
      at: ordered[0].changedAt,
      by: ordered[0].actorDisplayName,
      summary: Array.from(new Set(ordered.filter((e) => !saidByConvert(e, ordered)).map((e) => sentence(readableSummary(e, plan))).filter(Boolean))).join(' '),
    };
  })
    .sort((a, b) => b.revision - a.revision)
    .reduce<HistoryVersion[]>((out, version) => {
      const newer = out[out.length - 1];
      const gap = newer ? Date.parse(newer.at) - Date.parse(version.at) : NaN;
      if (newer && newer.by === version.by && newer.summary === version.summary && gap >= 0 && gap <= MERGE_WINDOW_MS) return out;
      out.push(version);
      return out;
    }, []);
}

function dayKey(date: Date, timeZone?: string): string {
  return date.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** "Today 7:48 AM", or "Sat 12 Dec 9:14 PM" (with the year when it is not this year). */
export function formatVersionTime(iso: string, now: Date, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  if (dayKey(date, timeZone) === dayKey(now, timeZone)) return `Today ${time}`;
  const sameYear = dayKey(date, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = [part('weekday'), part('day'), part('month'), part('year')].filter(Boolean).join(' ');
  return `${day} ${time}`;
}

type FieldChange = V3ChangeLogEntry & { itemId: number };

/** A change to a value, as opposed to the activity list, an apply's own records or a restricted note. */
function isFieldChange(entry: V3ChangeLogEntry): entry is FieldChange {
  return entry.itemId !== null && !STRUCTURAL_FIELDS.has(entry.fieldKey) && !isApplyRecord(entry) && !isRestrictedPreacherNoteField(entry.fieldKey);
}

function changesAfter(entries: readonly V3ChangeLogEntry[], revision: number): V3ChangeLogEntry[] {
  return entries.filter((e) => e.revision > revision).sort((a, b) => a.revision - b.revision || a.entryIndex - b.entryIndex);
}

export interface VersionValue {
  itemId: number;
  field: string;
  /** Null when the store may have cut the value short, so it cannot be restored faithfully. */
  value: string | null;
}

/**
 * For every field changed after `revision`, the value it had then: the "before" of its first later
 * change. `idOf` folds the changes of a deleted activity into the one that replaced it.
 */
export function valuesAtVersion(
  entries: readonly V3ChangeLogEntry[],
  revision: number,
  idOf: (itemId: number) => number = (itemId) => itemId,
): Map<string, VersionValue> {
  const values = new Map<string, VersionValue>();
  for (const entry of changesAfter(entries, revision)) {
    if (!isFieldChange(entry)) continue;
    const field = canonicalFieldKey(entry.fieldKey);
    const itemId = idOf(entry.itemId);
    const key = `${itemId}:${field}`;
    if (values.has(key)) continue;
    const value = entry.beforeValue ?? '';
    values.set(key, { itemId, field, value: value.length >= STORED_VALUE_MAX ? null : value });
  }
  return values;
}

export interface RestorePlan {
  /** Field writes that bring the runsheet back to the chosen version. */
  writes: SaveFieldInput[];
  /** Later changes Restore cannot undo: added, moved or deleted activities, restricted notes, gone activities. */
  skipped: number;
  /** Fields that were blank and cannot be saved blank (a title, a duration): they stay filled. */
  blankKept?: number;
  /** The prep start changed since: it is not one of the runsheet's fields, so it stays. */
  prepKept?: true;
}

/**
 * True for the two entries an apply's delete leaves that a restore answers for: the delete of an
 * activity it brings back (or already has), and the creation of the copy an earlier restore made.
 */
function answeredByRestore(entry: V3ChangeLogEntry, comingBack: ReadonlySet<number>, back: ReadonlyMap<number, number>): boolean {
  if (entry.fieldKey !== 'activity' || entry.itemId === null) return false;
  const gone = comingBack.has(entry.itemId) || back.has(entry.itemId);
  if (entry.afterValue === null) return gone;
  return entry.beforeValue === null && (gone || [...back.values()].includes(entry.itemId));
}

/** `ids` and every copy of them, or original, that an apply recorded before deleting a restored copy. */
function withCopies(entries: readonly V3ChangeLogEntry[], ids: readonly number[]): Set<number> {
  const all = new Set(ids);
  const links = entries.flatMap(({ fieldKey, itemId, beforeValue }) =>
    fieldKey === APPLY_DELETE_FIELD_KEY && itemId !== null && beforeValue !== null ? [[itemId, Number(beforeValue)]] : [],
  );
  for (let size = -1; size < all.size; ) {
    size = all.size;
    for (const [copy, from] of links) {
      if (all.has(copy) || all.has(from)) all.add(copy).add(from);
    }
  }
  return all;
}

/**
 * What restoring `revision` writes: for every field changed after it, the value it had then (the
 * "before" of its first later change). Written with the current value as `baseValue`, so a
 * restore never overwrites an edit made since the history was read, and saved as a new version.
 * The current value is the plan's, unless the log holds a change saved after the plan loaded (an
 * edit made in this tab, which does not reload the plan): then it is that change's value.
 * `deletes` names the activities an apply deleted: those come back whole, so they are not written
 * field by field, and one that is back already takes its old values on its new id. `notMusic` names
 * the activities Rock was found to hold no song value at all for, though the log still says "0".
 */
export function planRestore(
  entries: readonly V3ChangeLogEntry[],
  revision: number,
  plan: Pick<ServicePlan, 'channelId' | 'columns' | 'activities' | 'loadedAt'>,
  deletes?: AppliedDeletes,
  notMusic?: ReadonlySet<number>,
): RestorePlan {
  const loadedAt = Date.parse(plan.loadedAt);
  const comingBack = withCopies(entries, deletes?.comingBack ?? []);
  const back = new Map(Object.entries(deletes?.back ?? {}).map(([oldId, newId]) => [Number(oldId), newId]));
  const latest = new Map<string, V3ChangeLogEntry>();
  let skipped = 0;
  let blankKept = 0;
  let prepKept = false;
  for (const entry of changesAfter(entries, revision)) {
    if (isApplyRecord(entry) || entry.fieldKey === RESET_POINT_FIELD_KEY) continue;
    if (entry.fieldKey === PREP_START_FIELD_KEY) {
      prepKept = true;
      continue;
    }
    if (!isFieldChange(entry)) {
      if (!answeredByRestore(entry, comingBack, back)) skipped += 1;
    } else if (!back.has(entry.itemId)) {
      // A replaced activity's changes say nothing about what its replacement holds now.
      latest.set(`${entry.itemId}:${canonicalFieldKey(entry.fieldKey)}`, entry);
    }
  }

  const writes: SaveFieldInput[] = [];
  const atVersion = valuesAtVersion(entries, revision, (id) => back.get(id) ?? id);
  for (const [key, target] of atVersion) {
    const { value } = target;
    if (value === null) {
      skipped += 1;
      continue;
    }
    if (comingBack.has(target.itemId)) continue;
    const activity = plan.activities.find((a) => a.id === target.itemId);
    const kind = resolveFieldKind(target.field, plan.columns);
    if (!activity || !kind) {
      skipped += 1;
      continue;
    }
    const newest = latest.get(key);
    // Only a heading has a set time among its fields: on any other activity it is empty, not unknown.
    const inPlan = Object.hasOwn(activity.fields, target.field) || target.field === SECTION_FIELD_KEY;
    const planIsCurrent = inPlan && !(newest && Date.parse(newest.changedAt) > loadedAt);
    let current = planIsCurrent ? (activity.fields[target.field] ?? '') : (newest?.afterValue ?? null);
    // The plan shows Rock's "0" (music, no song yet) as empty: the log says which of the two Rock holds.
    if (kind === 'song' && current === '' && newest?.afterValue === '0' && !notMusic?.has(target.itemId)) current = '0';
    // A newer value the store may have cut short is no safe base: leave the field as it is.
    if (!planIsCurrent && (current ?? '').length >= STORED_VALUE_MAX) {
      skipped += 1;
      continue;
    }
    if (fieldValuesEqual(kind, current, value)) continue;
    // saveField would refuse the blank.
    if (readableValue(kind, value) === 'Blank' && validateFieldValue(kind, value)) {
      blankKept += 1;
      continue;
    }
    // A section's old end is put back whatever has since moved above it.
    const restoring = (kind === 'song' && value === '0') || kind === 'section' ? { restoring: true } : {};
    writes.push({ channelId: plan.channelId, itemId: target.itemId, field: target.field, baseValue: current, value, ...restoring });
  }
  // A song write clears the activity's key, so the key of that version is written after its song, over the
  // empty one it leaves, also when it reads the same now.
  for (const { itemId, channelId } of writes.filter((write) => write.field === SONG_FIELD_KEY)) {
    const own = writes.findIndex((write) => write.itemId === itemId && write.field === SONG_KEYS_FIELD_KEY);
    if (own >= 0) writes.splice(own, 1);
    // A logged key that cannot be read (null) is unknown: no key is written, and the held one is another version's.
    const logged = atVersion.get(`${itemId}:${SONG_KEYS_FIELD_KEY}`);
    const keys = logged ? logged.value : plan.activities.find((a) => a.id === itemId)?.fields[SONG_KEYS_FIELD_KEY];
    if (keys) writes.push({ channelId, itemId, field: SONG_KEYS_FIELD_KEY, baseValue: '', value: keys });
  }
  return { writes, skipped, ...(blankKept > 0 ? { blankKept } : {}), ...(prepKept ? { prepKept } : {}) };
}
