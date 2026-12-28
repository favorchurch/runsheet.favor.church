import { normalizeDuration } from '@/lib/v3/plan/duration';
import { parseSection, SECTION_FIELD_KEY, walkRows, type TimingRow } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { endsTooEarly, endTooEarlyError } from '@/lib/v3/sections/change/timing';
import { planCopyRows, SECTION_UNAVAILABLE_NOTE, selectedCopyUpdates, type CopyPreviewRow, type CopyRowsPreview } from './copyRows';
import type { PlanFieldValue } from './fieldModel';

/** One row of the service being copied from, as it is offered for choosing. */
export interface CopySourceRow {
  id: number;
  number: number;
  title: string;
  section: boolean;
  durationMinutes: number;
  /** The song's title is read on its own (loadSong). */
  songItemId: number | null;
}

export type LoadCopySourceResult = { success: true; rows: CopySourceRow[] } | { success: false; error: string };

/** What decides the times in the runsheet being copied into. */
export interface CopyHere {
  startMinutes: number;
  rows: Array<TimingRow & { id: number }>;
}

export type CopyFromPreview = CopyRowsPreview & { here: CopyHere };
export type CopyFromPreviewResult = { success: true; preview: CopyFromPreview } | { success: false; error: string };

/** Where a row is in this runsheet after the copy. */
export interface CopyPlace {
  number: number;
  startMinutes: number;
}

type LandingRow = Pick<CopyPreviewRow, 'sourceId' | 'targetId' | 'kind' | 'addFields' | 'updates'>;

function applyTiming(row: TimingRow, field: PlanFieldValue): void {
  if (field.key === DURATION_FIELD_KEY) row.durationMinutes = normalizeDuration(field.raw);
  if (field.key === SECTION_FIELD_KEY) row.section = parseSection(field.raw);
}

/**
 * Where each chosen row lands with these replacements ticked, keyed by source row: matched rows keep
 * their place, new ones go at the end in order. Times come from walkRows. A new heading whose set end
 * would not be after its start is left out and reported in `tooEarly`; a row that does not land has no place.
 */
export function landCopyFrom(
  here: CopyHere,
  rows: readonly LandingRow[],
  replacements: ReadonlySet<string>,
): { places: Map<number, CopyPlace>; tooEarly: Set<number> } {
  const after = here.rows.map((row) => ({ ...row }));
  const byId = new Map(after.map((row) => [row.id, row]));
  for (const row of rows) {
    const matched = row.targetId === undefined ? undefined : byId.get(row.targetId);
    if (matched) for (const { field } of selectedCopyUpdates(row, replacements)) applyTiming(matched, field);
  }
  const tooEarly = new Set<number>();
  // A new row has no id yet: its source row's, negated, cannot meet one of this runsheet's.
  for (const row of rows) {
    if (row.kind !== 'add') continue;
    const added = { id: -row.sourceId, durationMinutes: 0 };
    for (const field of row.addFields) applyTiming(added, field);
    if (endsTooEarly([...after, added], new Set([added.id])) === null) after.push(added);
    else tooEarly.add(row.sourceId);
  }
  const times = walkRows(after, here.startMinutes).rows;
  const placeById = new Map(after.map((row, index) => [row.id, { number: index + 1, startMinutes: times[index].plannedStartMinutes }]));
  const places = new Map<number, CopyPlace>();
  for (const row of rows) {
    const place = placeById.get(row.kind === 'add' ? -row.sourceId : row.targetId ?? 0);
    if (place) places.set(row.sourceId, place);
  }
  return { places, tooEarly };
}

/**
 * The copy-to plan read the other way round, plus what only matters when rows arrive here: no heading
 * where sections are not switched on, and a new heading is checked against the new rows before it too.
 */
export function planCopyFrom(
  source: ServicePlan,
  target: ServicePlan,
  itemIds: readonly number[],
  includePeople: boolean,
  targetHasSong: boolean,
  lineage: Parameters<typeof planCopyRows>[5],
): { rows: CopyPreviewRow[]; here: CopyHere } {
  const here: CopyHere = {
    startMinutes: target.serviceStartMinutes,
    rows: target.activities.map(({ id, durationMinutes, section }) => ({ id, durationMinutes, ...(section ? { section } : {}) })),
  };
  const headings = new Set(source.activities.filter((activity) => activity.section).map((activity) => activity.id));
  const planned = planCopyRows(source, target, itemIds, includePeople, targetHasSong, lineage).map((row): CopyPreviewRow =>
    !target.sectionsEnabled && headings.has(row.sourceId)
      ? { ...row, kind: 'conflict', addFields: [], updates: [], notes: [SECTION_UNAVAILABLE_NOTE] }
      : row);
  const { tooEarly } = landCopyFrom(here, planned, new Set());
  const rows = planned.map((row): CopyPreviewRow =>
    tooEarly.has(row.sourceId) ? { ...row, kind: 'conflict', notes: [...row.notes, endTooEarlyError(row.title)] } : row);
  return { rows, here };
}
