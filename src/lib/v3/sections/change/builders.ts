/**
 * Turns a convert, a timing change and a convert back into the change applySectionChange takes. Base
 * values are those the plan loaded.
 */
import { durationToStored } from '@/lib/v3/plan/duration';
import { SECTION_FIELD_KEY, sectionToStored, type SectionTiming } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import type { SectionChange, SectionFieldChange } from './types';

type Row = Pick<PlanActivity, 'id' | 'fields'>;

function fieldChange(row: Row, field: string, value: string): SectionFieldChange {
  return { itemId: row.id, field, baseValue: row.fields[field] ?? null, value };
}

/** A value the row already holds is not a change. An empty SECTION reads as no section. */
function changed(change: SectionFieldChange): boolean {
  return (change.baseValue ?? '') !== change.value;
}

export interface ConvertOptions {
  section: SectionTiming;
  /** The rows under the new heading that take a share of its minutes. */
  songs?: ReadonlyArray<{ row: Row; minutes: number }>;
  /** A heading to start after the songs, so the new section does not run on. */
  next?: { beforeItemId: number | null; title: string };
}

/** An activity becomes a heading, which takes no time; its songs take the minutes. */
export function convertToSection(row: Row, { section, songs = [], next }: ConvertOptions): SectionChange {
  const fields = [
    fieldChange(row, SECTION_FIELD_KEY, sectionToStored(section)),
    fieldChange(row, DURATION_FIELD_KEY, '0'),
    ...songs.map((song) => fieldChange(song.row, DURATION_FIELD_KEY, durationToStored(song.minutes))),
  ].filter(changed);
  return { fields, ...(next ? { insert: { ...next, section: { kind: 'none' as const } } } : {}) };
}

export function changeSectionTiming(row: Row, section: SectionTiming): SectionChange {
  return { fields: [fieldChange(row, SECTION_FIELD_KEY, sectionToStored(section))].filter(changed) };
}

/** A heading becomes an activity again, at 0 minutes. The rows under it keep their own times. */
export function convertToActivity(row: Row): SectionChange {
  return { fields: [fieldChange(row, SECTION_FIELD_KEY, '')].filter(changed) };
}
