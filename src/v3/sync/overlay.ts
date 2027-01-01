import { htmlToPlainText } from '@/lib/richText';
import { durationToStored } from '@/lib/v3/plan/duration';
import { SECTION_FIELD_KEY, parseSection, sectionToStored } from '@/lib/v3/plan/sections';
import { normalizeDuration } from '@/lib/v3/plan/timeline';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type PlanColumn } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { retime } from '@/v3/workspace/model';
import type { FieldEntry, FieldSyncSnapshot } from './fieldSync';
import { splitPeople } from './values';

/** The columns that hold the activity detail (as the plan model reads them). */
const DETAIL_KEYS = ['DESCRIPTION', 'DETIAL'];

export function detailColumnKey(columns: readonly Pick<PlanColumn, 'key'>[]): string | undefined {
  return columns.find((column) => DETAIL_KEYS.includes(column.key))?.key;
}

/**
 * The stored value of a field as the plan loaded it. Plans from getServicePlan carry every field in
 * `fields`; an activity built on the client (a fresh add, fixtures) falls back to its own values.
 */
export function storedValue(activity: PlanActivity, key: string, detailKey: string | undefined): string {
  if (Object.hasOwn(activity.fields, key)) return activity.fields[key];
  if (key === TITLE_FIELD_KEY) return activity.title;
  if (key === DURATION_FIELD_KEY) return durationToStored(activity.durationMinutes);
  if (key === SONG_FIELD_KEY) return activity.songItemId === null ? '' : String(activity.songItemId);
  if (key === SONG_KEYS_FIELD_KEY) return activity.songKeys ?? '';
  if (key === detailKey) return activity.detail;
  if (key === SECTION_FIELD_KEY) return sectionToStored(activity.section);
  const cell = activity.people.find((c) => c.key === key);
  if (cell) return cell.names.join(', ');
  return activity.teamNotes.find((note) => note.key === key)?.value ?? '';
}

/**
 * Whether a local value still applies on top of the plan. Unsaved values always do. A confirmed
 * value does until the plan is reloaded with something newer for that field; from then on the
 * plan is the truth (it holds our value, or a later edit by someone else).
 */
export function isLocalValueCurrent(entry: FieldEntry, loaded: PlanActivity, detailKey: string | undefined): boolean {
  if (entry.state !== 'saved') return true;
  return storedValue(loaded, entry.field, detailKey) === entry.loaded;
}

/** The value of a field as the person sees it: their local value while it applies, else the plan's. */
export function shownValue(entry: FieldEntry | undefined, activity: PlanActivity, key: string, detailKey: string | undefined): string {
  return entry && isLocalValueCurrent(entry, activity, detailKey) ? entry.value : storedValue(activity, key, detailKey);
}

function applyField(activity: PlanActivity, entry: FieldEntry, detailKey: string | undefined): PlanActivity {
  const { field } = entry;
  // A duration that fails a client check keeps the last good one, so the times do not jump; other
  // fields show what is typed (an empty title reads empty until it is fixed).
  const value = field === DURATION_FIELD_KEY ? (entry.lastValid ?? entry.value) : entry.value;
  if (field === TITLE_FIELD_KEY) return { ...activity, title: value, titleText: htmlToPlainText(value) };
  // A heading takes no time, whatever duration is typed for it.
  if (field === DURATION_FIELD_KEY) return activity.section ? activity : { ...activity, durationMinutes: normalizeDuration(value) };
  if (field === SECTION_FIELD_KEY) {
    const { section: old, ...rest } = activity;
    const section = parseSection(value);
    // A heading takes no time. One turned back into an activity shows the duration Rock holds again.
    if (section) return { ...rest, section, durationMinutes: 0 };
    return old ? { ...rest, durationMinutes: normalizeDuration(activity.fields[DURATION_FIELD_KEY]) } : activity;
  }
  if (field === SONG_KEYS_FIELD_KEY) {
    const { songKeys: _old, ...rest } = activity;
    const fields = Object.hasOwn(rest.fields, SONG_KEYS_FIELD_KEY) ? { ...rest.fields, [SONG_KEYS_FIELD_KEY]: value } : rest.fields;
    return { ...rest, ...(value ? { songKeys: value } : {}), fields };
  }
  if (field === SONG_FIELD_KEY) {
    const id = Number(value);
    const nextSongId = Number.isSafeInteger(id) && id > 0 ? id : null;
    const nextUnpicked = value === '0';
    const sameSong = nextSongId === activity.songItemId && nextUnpicked === Boolean(activity.unpickedMusic);
    // What the person has set since stands in for the mark the plan was loaded with.
    const { unpickedMusic: _loaded, songKeys: _keys, ...rest } = activity;
    const keptKeys = sameSong && activity.songKeys ? { songKeys: activity.songKeys } : {};
    const fields = !sameSong && Object.hasOwn(rest.fields, SONG_KEYS_FIELD_KEY) ? { ...rest.fields, [SONG_KEYS_FIELD_KEY]: '' } : rest.fields;
    return { ...rest, ...keptKeys, fields, songItemId: nextSongId, ...(nextUnpicked ? { unpickedMusic: true as const } : {}) };
  }
  if (field === detailKey) return { ...activity, detail: value };
  if (activity.people.some((cell) => cell.key === field)) {
    return {
      ...activity,
      people: activity.people.map((cell) => (cell.key === field ? { ...cell, names: splitPeople(value).map((p) => p.name) } : cell)),
    };
  }
  if (activity.teamNotes.some((note) => note.key === field)) {
    return { ...activity, teamNotes: activity.teamNotes.map((note) => (note.key === field ? { ...note, value } : note)) };
  }
  return activity;
}

/**
 * The plan as the person sees it: every local value laid over the loaded activities, then planned
 * times walked again so a duration change moves everything after it at once (SPEC "Editing").
 * `fields` keeps the loaded values, which saveField needs as the base.
 */
export function applyLocalEdits(
  rows: readonly PlanActivity[],
  snapshot: FieldSyncSnapshot,
  plan: { serviceStartMinutes: number; columns: readonly Pick<PlanColumn, 'key'>[] },
): PlanActivity[] {
  if (snapshot.entries.size === 0) return [...rows];
  const byItem = new Map<number, FieldEntry[]>();
  for (const entry of snapshot.entries.values()) {
    const list = byItem.get(entry.itemId);
    if (list) list.push(entry);
    else byItem.set(entry.itemId, [entry]);
  }
  const detailKey = detailColumnKey(plan.columns);
  const next = rows.map((row) => {
    const local = byItem.get(row.id);
    if (!local) return row;
    // SECTION first (decides whether a duration counts), then SONG before SONGKEYS (a song change clears the key).
    const priority = (field: string) => (field === SECTION_FIELD_KEY ? 0 : field === SONG_FIELD_KEY ? 1 : field === SONG_KEYS_FIELD_KEY ? 2 : 3);
    const ordered = [...local].sort((a, b) => priority(a.field) - priority(b.field));
    return ordered.reduce((activity, entry) => (isLocalValueCurrent(entry, row, detailKey) ? applyField(activity, entry, detailKey) : activity), row);
  });
  return retime(next, plan.serviceStartMinutes);
}
