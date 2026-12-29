import { durationToStored, normalizeDuration } from '@/lib/v3/plan/duration';
import { fieldValuesEqual, resolveFieldKind, validateFieldValue } from '@/lib/v3/plan/fields';
import { parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type ActivitySnapshot, type DeleteActivityResult, type PlanActivity, type PlanFieldKind, type ServicePlan } from '@/lib/v3/plan/types';
import { blankRow } from '@/v3/draft/model';
import type { CopyUndoClient } from '@/v3/draft/copyUndo';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { retime } from '@/v3/workspace/model';
import { ACT } from '@/v3/workspace/fixtures/data';
import { copyFromOrder, planCopyFrom, type CopyFromApplyResult } from '../copyFrom';
import { selectedCopyUpdates, type CopyRowsInput } from '../copyRows';
import { plainText } from '../fieldModel';
import type { CopyFromApi, ServiceActionsApi, ServiceOption } from '../types';
import { fixtureServiceApi, laterPlan, sourcePlan } from './data';

/**
 * Made-up data for "Copy rows from another service" (issue 543): this service, the ones to copy from, and a Rock
 * in memory that previews, copies and takes back the way the server does. All names are fictional.
 */

/** The service copied from in the stamped pictures. */
export const FROM_ID = 2280;
export const SONG_TITLES: Readonly<Record<number, string>> = { 4: 'Steadfast', 7: 'Morning Mercies', 12: 'Anchor of My Soul' };
export const OUTDATED = 'This plan changed since preview. Review it again before copying.';
export const ROWS_CHANGED = 'The selected rows or services changed. Reload and try again.';
const UNANSWERED = 'Rock did not answer.';
export const ROW_CHANGED = 'It was changed since, so it was left as it is. Check it and try again.';
/** A person cell stores a person's key, not the name: the one key of the made-up Rock. */
export const PERSON_KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PERSON_NAMES: Readonly<Record<string, string>> = { [PERSON_KEY]: 'Liza Ramos' };

const service = (channelId: number, name: string): ServiceOption => ({ channelId, name: `MNL ${name}`, time: name.split('// ')[2] ?? '' });
export const COPY_SOURCES: ServiceOption[] = [
  service(2292, 'Sunday Service // December 13, 2026 // 11AM'),
  service(2293, 'Sunday Service // December 13, 2026 // 4PM'),
  service(2320, 'Presence // December 16, 2026 // 7PM'),
  service(2300, 'Sunday Service // December 20, 2026 // 9AM'),
  service(2321, 'Christmas Eve Candlelight Service // December 24, 2026 // 6PM'),
  service(2322, 'Presence // December 9, 2026 // 7PM'),
  service(FROM_ID, 'Sunday Service // December 6, 2026 // 9AM'),
  service(2281, 'Sunday Service // December 6, 2026 // 11AM'),
  service(2323, 'Presence // December 2, 2026 // 7PM'),
  service(2282, 'Sunday Service // November 29, 2026 // 9AM'),
  service(2283, 'Sunday Service // November 29, 2026 // 11AM'),
  service(2324, 'Presence // November 25, 2026 // 7PM'),
  service(2284, 'Sunday Service // November 22, 2026 // 9AM'),
  service(2325, 'Presence // November 18, 2026 // 7PM'),
];

/** A row with these stored values, read back the way a plan read from Rock would show them. */
function written(plan: Pick<ServicePlan, 'columns'>, row: PlanActivity, values: Readonly<Record<string, string>>): PlanActivity {
  const detailKey = detailColumnKey(plan.columns);
  const next: PlanActivity = { ...row, fields: { ...row.fields, ...values } };
  for (const [key, value] of Object.entries(values)) {
    const column = plan.columns.find((one) => one.key === key);
    if (key === TITLE_FIELD_KEY) Object.assign(next, { title: value, titleText: plainText(value) });
    else if (key === DURATION_FIELD_KEY) next.durationMinutes = Number(value) || 0;
    else if (key === SONG_FIELD_KEY) next.songItemId = Number(value) > 0 ? Number(value) : null;
    else if (key === SECTION_FIELD_KEY) next.section = parseSection(value);
    else if (column?.kind === 'person') {
      const names = value ? value.split(', ') : [];
      next.people = next.people.some((cell) => cell.key === key) ? next.people.map((cell) => (cell.key === key ? { ...cell, names } : cell)) : [...next.people, { key, label: column.name, names }];
    } else if (column) {
      if (key === detailKey) next.detail = value;
      else next.teamNotes = next.teamNotes.some((note) => note.key === key) ? next.teamNotes.map((note) => (note.key === key ? { ...note, value } : note)) : [...next.teamNotes, { key, label: column.name, value }];
    }
  }
  if (!next.section) delete next.section;
  return next;
}

/** A stored value as a plan read from Rock shows it. */
function shownOf(plan: Pick<ServicePlan, 'columns'>, key: string, raw: string): string {
  if (key === DURATION_FIELD_KEY) return durationToStored(normalizeDuration(raw));
  if (key === SONG_FIELD_KEY) return Number(raw) > 0 ? String(Number(raw)) : '';
  return plan.columns.some((column) => column.key === key && column.kind === 'person') ? (PERSON_NAMES[raw] ?? raw) : raw;
}

/** A written value as Rock stores it. */
function storedForm(kind: PlanFieldKind, value: string): string {
  if (kind === 'duration') return String(Number(value.trim()) || 0);
  if (kind === 'song') return value.trim() ? String(Number(value.trim())) : '';
  return value;
}

/** This service, 9:00 AM on 13 December: one song is picked. */
export function herePlan(canEdit = true): ServicePlan {
  const plan = sourcePlan(canEdit);
  return { ...plan, activities: plan.activities.map((row) => (row.id === ACT.slowSongs ? written(plan, row, { [SONG_FIELD_KEY]: '4' }) : row)) };
}

/** 6 December: other songs, two rows this service lacks, a shorter sermon and another MC2. */
export function fromPlan(channelId = FROM_ID, name = COPY_SOURCES.find((one) => one.channelId === channelId)?.name ?? ''): ServicePlan {
  const plan = laterPlan(channelId, name);
  const songs: Partial<Record<number, string>> = { [ACT.fastSongs]: '7', [ACT.slowSongs]: '12' };
  const rows = plan.activities.map((row) => (songs[row.id] ? written(plan, row, { [SONG_FIELD_KEY]: songs[row.id]! }) : row));
  const last = rows[rows.length - 1];
  const more = [
    ['Baptism Video', 4],
    ['Prayer for Families', 6],
  ].map(([title, minutes], index) =>
    written(plan, { ...last, id: 900 + index, songItemId: null }, { [TITLE_FIELD_KEY]: String(title), [DURATION_FIELD_KEY]: String(minutes), DESCRIPTION: '', [SONG_FIELD_KEY]: '' }),
  );
  return { ...plan, activities: retime([...rows.slice(0, 9), ...more, ...rows.slice(9)], plan.serviceStartMinutes) };
}

export interface CopyServerOptions {
  here?: ServicePlan;
  sources?: ServiceOption[];
  from?: (channelId: number) => ServicePlan;
  /** A matched row of this title does not save and is put back, as when Rock stops answering for it. */
  failOn?: string;
  /** Values Rock stores here that read otherwise: a person's key, no length, a music row with no song ("0"). */
  stored?: Readonly<Record<number, Readonly<Record<string, string>>>>;
}

type Call = 'read' | 'remove' | 'restore';

export function copyFromServer({ here = herePlan(), sources = COPY_SOURCES, from = fromPlan, failOn, stored = {} }: CopyServerOptions = {}) {
  let plan = here;
  /** The stored values written or given, apart from what the plan shows. */
  const raws = new Map<number, Record<string, string>>();
  /** For each kind of call, how many more are answered before one is not. */
  const unanswered: Partial<Record<Call, number>> = {};
  let version = 0;
  let nextId = 5000;
  /** Every write asked of Rock, in order. */
  const writes: string[] = [];
  const history = { recorded: false, reason: 'unconfigured' as const };

  /** Rock's runsheet changes: a later read says a later time. */
  const change = (activities: PlanActivity[]) => {
    version += 1;
    plan = { ...plan, activities: retime(activities, plan.serviceStartMinutes), loadedAt: new Date(Date.parse(here.loadedAt) + version * 1000).toISOString() };
  };
  const rowOf = (id: number) => plan.activities.find((row) => row.id === id);
  const value = (row: PlanActivity, key: string) => storedValue(row, key, detailColumnKey(plan.columns));
  const raw = (row: PlanActivity, key: string) => raws.get(row.id)?.[key] ?? value(row, key);
  /** The row holding these stored values, shown as Rock would show them. */
  const holding = (row: PlanActivity, values: Readonly<Record<string, string>>) => {
    raws.set(row.id, { ...raws.get(row.id), ...values });
    return written(plan, row, Object.fromEntries(Object.entries(values).map(([key, one]) => [key, shownOf(plan, key, one)])));
  };
  const set = (id: number, values: Readonly<Record<string, string>>) => change(plan.activities.map((row) => (row.id === id ? holding(row, values) : row)));
  plan = { ...plan, activities: retime(plan.activities.map((row) => (stored[row.id] ? holding(row, stored[row.id]) : row)), plan.serviceStartMinutes) };

  const kindOf = (key: string) => resolveFieldKind(key, plan.columns) ?? 'richText';
  const drops = (call: Call) => {
    const left = unanswered[call];
    if (left === undefined) return false;
    if (left > 0) unanswered[call] = left - 1;
    else delete unanswered[call];
    return left === 0;
  };
  /** A removed row as the server hands it back for Restore: stored values, length and song on their own. */
  const snapshotOf = (row: PlanActivity, position: number): ActivitySnapshot => {
    const song = Number(raw(row, SONG_FIELD_KEY));
    const keys = [TITLE_FIELD_KEY, SECTION_FIELD_KEY, ...plan.columns.map((column) => column.key)];
    return {
      title: raw(row, TITLE_FIELD_KEY),
      durationMinutes: normalizeDuration(raw(row, DURATION_FIELD_KEY)),
      songItemId: song > 0 ? song : null,
      attributeValues: Object.fromEntries(keys.map((key) => [key, raw(row, key)]).filter(([, one]) => one !== '')),
      afterItemId: plan.activities[position - 1]?.id ?? null,
      position,
    };
  };

  const planned = ({ sourceId, itemIds, includePeople }: CopyRowsInput) => {
    const source = from(sourceId);
    const { rows, here: times } = planCopyFrom(source, plan, itemIds, includePeople, true, {});
    const fingerprint = JSON.stringify([rows, plan.activities.map((row) => [row.id, row.fields])]);
    return { rows: rows.map(({ identity: _identity, ...row }) => row), here: times, fingerprint };
  };

  const api: ServiceActionsApi & CopyFromApi = {
    ...fixtureServiceApi(),
    loadSong: async ({ songId }) => {
      const title = SONG_TITLES[Number(songId)];
      return title ? { success: true, song: { id: Number(songId), title, cleanTitle: title, sheetMusicLinks: [], sections: [] } as never } : { success: false, song: null };
    },
    listCopySources: async () => ({ success: true, services: sources }),
    loadCopySource: async ({ sourceId }) => ({
      success: true,
      rows: from(sourceId).activities.map((row, index) => ({
        id: row.id,
        number: index + 1,
        title: row.titleText,
        section: Boolean(row.section),
        durationMinutes: row.durationMinutes,
        songItemId: row.songItemId,
      })),
    }),
    previewCopyFrom: async (input) => {
      const preview = planned(input);
      return preview.rows.length === input.itemIds.length ? { success: true, preview } : { success: false, error: ROWS_CHANGED };
    },
    applyCopyFrom: async (input) => {
      const result: CopyFromApplyResult = { added: 0, updated: 0, failures: [], addedItemIds: [], updatedRows: [] };
      const preview = planned(input);
      if (preview.fingerprint !== input.fingerprint) return { ...result, error: OUTDATED };
      const replace = new Set(input.replaceFields);
      for (const row of copyFromOrder(preview.rows)) {
        const updates = selectedCopyUpdates(row, replace);
        if (row.targetId === undefined) {
          if (row.kind !== 'add') continue;
          const id = nextId++;
          writes.push(`add ${row.title}`);
          change([...plan.activities, holding(blankRow(plan, id), Object.fromEntries(row.addFields.map((field) => [field.key, storedForm(field.kind, field.raw)])))]);
          result.added += 1;
          result.addedItemIds.push(id);
        } else if (updates.length > 0) {
          const target = rowOf(row.targetId)!;
          if (row.title === failOn) {
            result.failures.push(`${row.title}: Rock stopped answering. This row was put back to how it was.`);
            continue;
          }
          const fields = updates.map(({ field }) => ({ key: field.key, before: raw(target, field.key), now: storedForm(field.kind, field.raw) }));
          writes.push(`update ${row.title}`);
          set(row.targetId, Object.fromEntries(fields.map((field) => [field.key, field.now])));
          result.updated += 1;
          result.updatedRows.push({ itemId: row.targetId, fields });
        }
      }
      return result;
    },
  };

  const client: Omit<CopyUndoClient, 'remove'> & { remove: (itemId: number, baseFields?: Record<string, string>) => Promise<DeleteActivityResult> } = {
    read: async () => (drops('read') ? null : plan),
    save: async ({ itemId, field, value: next, baseValue, restoring }) => {
      const row = rowOf(itemId);
      if (!row) return { status: 'failed', reason: 'not-found', error: 'That activity is gone.' };
      const kind = kindOf(field);
      const invalid = validateFieldValue(kind, next, { restoring });
      if (invalid) return { status: 'failed', reason: 'rejected', error: invalid };
      // A person's cell is also known by the name Rock keeps beside the key.
      const held = kind === 'person' ? [raw(row, field), value(row, field)] : [raw(row, field)];
      const holds = (one: string) => held.some((candidate) => fieldValuesEqual(kind, one, candidate));
      if (!holds(baseValue)) {
        if (holds(next)) return { status: 'saved', itemId, field, value: value(row, field), history };
        return { status: 'conflict', itemId, field, theirs: value(row, field), by: null };
      }
      writes.push(`save ${row.titleText} ${field}`);
      set(itemId, { [field]: storedForm(kind, next) });
      return { status: 'saved', itemId, field, value: next, history };
    },
    remove: async (itemId, baseFields = {}) => {
      const position = plan.activities.findIndex((row) => row.id === itemId);
      const row = plan.activities[position];
      if (!row) return { status: 'failed', reason: 'not-found', error: 'That activity is gone.' };
      if (drops('remove')) return { status: 'failed', reason: 'rock-error', error: UNANSWERED };
      if (Object.entries(baseFields).some(([key, base]) => !fieldValuesEqual(kindOf(key), base, value(row, key)))) return { status: 'failed', reason: 'conflict', error: ROW_CHANGED };
      writes.push(`remove ${row.titleText}`);
      const restore = snapshotOf(row, position);
      change(plan.activities.filter((one) => one.id !== itemId));
      return { status: 'saved', itemId, restore, history };
    },
    restore: async ({ snapshot }) => {
      if (drops('restore')) return { status: 'failed', reason: 'rock-error', error: UNANSWERED };
      const id = nextId++;
      writes.push(`restore ${snapshot.title}`);
      const { afterItemId, position } = snapshot;
      const anchor = plan.activities.findIndex((row) => row.id === afterItemId);
      const at = afterItemId === null ? 0 : anchor >= 0 ? anchor + 1 : Math.min(position, plan.activities.length);
      const rows = [...plan.activities];
      rows.splice(at, 0, holding(blankRow(plan, id), {
        ...snapshot.attributeValues,
        [TITLE_FIELD_KEY]: snapshot.title,
        [DURATION_FIELD_KEY]: String(snapshot.durationMinutes),
        [SONG_FIELD_KEY]: String(snapshot.songItemId ?? ''),
      }));
      change(rows);
      return { status: 'saved', itemId: id, history };
    },
  };

  return {
    api,
    client,
    writes,
    plan: () => plan,
    /** Someone else's change in Rock. */
    elsewhere: (id: number, values: Record<string, string>) => set(id, values),
    /** What Rock stores in a cell, which may not be what the runsheet shows. */
    held: (id: number, key: string) => raw(rowOf(id)!, key),
    /** The call of this kind after `after` answered ones gets no answer, once. */
    fail: (call: Call, after = 0) => void (unanswered[call] = after),
  };
}

export type CopyFromServer = ReturnType<typeof copyFromServer>;
