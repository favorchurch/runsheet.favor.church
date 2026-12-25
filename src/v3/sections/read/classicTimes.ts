/**
 * Section headings in the Classic table, its diff, its compare and its PDF (runsheet 255). Times come
 * from the one walk (walkRows). This adds only what Classic has of its own: a timed row and the 0-minute
 * rows under it share one Start and Duration. A heading is never part of such a block.
 */
import { formatDuration, normalizeDuration } from '@/lib/v3/plan/duration';
import { SECTION_FIELD_KEY, parseSection, walkRows, type SectionTiming, type Walk } from '@/lib/v3/plan/sections';
import { formatClock } from '@/v3/workspace/model';

interface ClassicRow {
  duration?: number;
  attributeValues?: Record<string, string>;
}

/** The row's set time when it is a section heading, else undefined. */
export function rowSection(row: ClassicRow | null | undefined): SectionTiming | undefined {
  return parseSection(row?.attributeValues?.[SECTION_FIELD_KEY]);
}

/** "Ends 9:15 AM", "20 min", or nothing for a section with no set time. */
export function setTimeText(section: SectionTiming, startMinutes: number): string {
  if (section.kind === 'none') return '';
  return section.kind === 'end' ? `Ends ${formatClock(startMinutes + section.minutes)}` : formatDuration(section.minutes);
}

/** Every row's own times, for a reader that does not merge blocks (compare). */
export function walkClassicRows(rows: readonly ClassicRow[], startMinutes: number): Walk {
  return walkRows(
    rows.map((row) => ({ durationMinutes: Number(row.duration) || 0, section: rowSection(row) })),
    startMinutes,
  );
}

export interface ClassicRowTimes {
  /** Set on a heading. */
  section?: SectionTiming;
  /** The planned times of the row's block, as clock minutes. */
  startMinutes: number;
  endMinutes: number;
  /** The row is live from liveStartMinutes until liveEndMinutes. A heading is never live: the two are equal. */
  liveStartMinutes: number;
  liveEndMinutes: number;
  /** The index of the row that opens this row's block: the row itself when it opens one. */
  blockStart: number;
  /** The row's own minutes: 0 for a heading and for a row inside a block. */
  duration: number;
}

export interface ClassicTimes {
  rows: ClassicRowTimes[];
  plannedEndMinutes: number;
  /** Activity time only, each activity once. A heading's stored duration and set time are not in it. */
  totalMinutes: number;
}

export function classicTimes(rows: readonly ClassicRow[], startMinutes: number): ClassicTimes {
  const walk = walkClassicRows(rows, startMinutes);
  const sections = rows.map(rowSection);
  let blockStart = 0;
  let totalMinutes = 0;
  const times = rows.map((row, index): ClassicRowTimes => {
    const section = sections[index];
    const minutes = section ? 0 : normalizeDuration(row.duration);
    const inBlock = index > 0 && !section && minutes === 0 && !sections[blockStart];
    if (!inBlock) blockStart = index;
    totalMinutes += minutes;
    const head = walk.rows[blockStart];
    return {
      section,
      startMinutes: head.plannedStartMinutes,
      endMinutes: head.plannedEndMinutes,
      liveStartMinutes: head.plannedStartMinutes,
      liveEndMinutes: head.liveEndMinutes,
      blockStart,
      duration: minutes,
    };
  });
  // A heading greys once every row of its section has. liveEndMinutes never goes backwards down the
  // list, so that is when its last row does.
  let sectionLiveEnd: number | null = null;
  for (let index = times.length - 1; index >= 0; index--) {
    const own = times[index];
    sectionLiveEnd ??= own.liveEndMinutes;
    if (!own.section) continue;
    own.liveStartMinutes = own.liveEndMinutes = sectionLiveEnd;
    sectionLiveEnd = null;
  }
  return { rows: times, plannedEndMinutes: walk.plannedEndMinutes, totalMinutes };
}
