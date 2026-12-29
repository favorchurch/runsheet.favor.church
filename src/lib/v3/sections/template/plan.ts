/**
 * The rows of "Sunday Template" (runsheet 255), worked out from the rows of a campus's current
 * default Sunday template: the same rows, notes and order, with Fast Songs and Slow Songs turned into
 * section headings, their songs timed and named Song 1, Song 2 and so on, and the headings Pre-service, Welcome and Message added. Pure:
 * no Rock. Relative imports only (ts-node).
 */
import { htmlToPlainText } from '../../../richText';
import { durationSeconds, durationToStored, formatDuration, normalizeDuration } from '../../plan/duration';
import { SECTION_FIELD_KEY, parseSection, sectionState, sectionToStored, walkRows, type SectionTiming } from '../../plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '../../plan/types';

export const TEMPLATE_DISPLAY_NAME = 'Sunday Template';

/** Fast Songs ends this many minutes after the start: 9:15 AM on a sheet that starts at 8:00 AM. */
const FAST_SONGS_END: SectionTiming = { kind: 'end', minutes: 75 };
/** Minutes of the first and second fast song. */
const FAST_SONG_MINUTES = [5, 10];
/** Slow Songs takes this many minutes for each song under it. */
const SLOW_SONG_MINUTES = 10;

/** The source template cannot be turned into the new one. Nothing may be written. */
export class TemplateShapeError extends Error {}

export interface SourceRow {
  id: number;
  /** Rock's plain-text Title column. */
  title: string;
  /** Item attribute values by key; empty values are left out. */
  values: Record<string, string>;
}

export interface PlannedRow {
  title: string;
  values: Record<string, string>;
  /** The source row this one is made from. Null for an added heading. */
  sourceId: number | null;
  song: boolean;
}

export interface TemplatePlan {
  rows: PlannedRow[];
  /** What the source's times do not fit. Empty when nothing moves and every section is exactly full. */
  mismatches: string[];
  /** Activities (songs aside) that start at another time than in the source, in minutes after the start. */
  moved: Array<{ title: string; from: number; to: number }>;
  /** What else to check: songs renamed from a title or linked song, and timed rows not taken as songs. */
  notes: string[];
}

const titleOf = (row: { title: string; values: Record<string, string> }) =>
  htmlToPlainText(row.values[TITLE_FIELD_KEY] || row.title).replace(/\s+/g, ' ').trim();
const minutesOf = (row: { values: Record<string, string> }) => normalizeDuration(parseFloat(row.values[DURATION_FIELD_KEY] ?? ''));
const timingRow = (row: { values: Record<string, string> }) => ({
  durationMinutes: minutesOf(row),
  section: parseSection(row.values[SECTION_FIELD_KEY]),
});

function findOne(rows: readonly SourceRow[], label: string, pattern: RegExp): number {
  const found = rows.flatMap((row, index) => (pattern.test(titleOf(row).toLowerCase()) ? [index] : []));
  if (found.length !== 1) {
    throw new TemplateShapeError(
      `The source template needs exactly one "${label}" row and has ${found.length}. Its rows: ${rows.map((row) => titleOf(row) || '(no title)').join(', ')}.`,
    );
  }
  return found[0];
}

/** The songs of the row at `index`: the rows right under it with no time, before `end`. */
function songsUnder(rows: readonly SourceRow[], index: number, end: number): number[] {
  const songs: number[] = [];
  for (let i = index + 1; i < end && minutesOf(rows[i]) === 0; i++) songs.push(i);
  return songs;
}

const heading = (title: string): PlannedRow => ({
  title,
  sourceId: null,
  song: false,
  values: {
    [TITLE_FIELD_KEY]: title,
    [DURATION_FIELD_KEY]: '0',
    [SECTION_FIELD_KEY]: sectionToStored({ kind: 'none' }),
  },
});

export function planSundayTemplate(source: readonly SourceRow[], clock: (minutesAfterStart: number) => string): TemplatePlan {
  if (source.some((row) => row.values[SECTION_FIELD_KEY])) {
    throw new TemplateShapeError('The source template already has section headings.');
  }
  const fast = findOne(source, 'Fast Songs', /^fast songs$/);
  const mc1 = findOne(source, 'MC1', /^mc ?1\b/);
  const slow = findOne(source, 'Slow Songs', /^slow songs$/);
  const mc2 = findOne(source, 'MC2', /^mc ?2\b/);
  if (!(fast < mc1 && mc1 < slow && slow < mc2)) {
    throw new TemplateShapeError('The source template must have Fast Songs, MC1, Slow Songs and MC2 in that order.');
  }
  const notes: string[] = [];
  // A row with its own time is not taken as a song, so say which ones those are.
  const timed = (index: number, end: number) =>
    source
      .slice(index + 1, end)
      .filter((row) => minutesOf(row) > 0)
      .map((row) => `"${titleOf(row) || '(no title)'}" (${formatDuration(minutesOf(row))})`);
  const requireSongs = (label: string, found: number[], needed: number, index: number, end: number) => {
    const own = timed(index, end);
    if (found.length >= needed) {
      if (own.length) notes.push(`Under ${label}, ${own.join(', ')} has its own time and is not taken as a song.`);
      return;
    }
    throw new TemplateShapeError(
      `${label} has ${found.length} song row(s) with no time under it; it needs at least ${needed}.${own.length ? ` Rows with their own time there: ${own.join(', ')}.` : ''}`,
    );
  };
  const fastSongs = songsUnder(source, fast, mc1);
  requireSongs('Fast Songs', fastSongs, FAST_SONG_MINUTES.length, fast, mc1);
  const slowRows = songsUnder(source, slow, mc2);
  requireSongs('Slow Songs', slowRows, 1, slow, mc2);
  // A template names no real song: the timed ones read Song 1, Song 2 and so on, through Slow Songs.
  const songs = [
    ...FAST_SONG_MINUTES.map((minutes, i) => ({ index: fastSongs[i], minutes })),
    ...slowRows.map((index) => ({ index, minutes: SLOW_SONG_MINUTES })),
  ].map((song, i) => ({ ...song, title: `Song ${i + 1}` }));
  const slowSongsLength: SectionTiming = { kind: 'length', minutes: slowRows.length * SLOW_SONG_MINUTES };

  const rows: PlannedRow[] = [heading('Pre-service')];
  source.forEach((row, index) => {
    if (index === mc1) rows.push(heading('Welcome'));
    if (index === mc2) rows.push(heading('Message'));
    const planned: PlannedRow = { title: row.title, values: { ...row.values }, sourceId: row.id, song: false };
    if (index === fast || index === slow) {
      planned.values[DURATION_FIELD_KEY] = '0';
      planned.values[SECTION_FIELD_KEY] = sectionToStored(index === fast ? FAST_SONGS_END : slowSongsLength);
    }
    const named = songs.find((song) => song.index === index);
    if (named) {
      planned.song = true;
      planned.values[DURATION_FIELD_KEY] = durationToStored(named.minutes);
      const was = titleOf(row);
      const renamed = was.toLowerCase() !== named.title.toLowerCase();
      if (renamed) {
        planned.title = named.title;
        planned.values[TITLE_FIELD_KEY] = named.title;
      }
      const linked = Number(row.values[SONG_FIELD_KEY]) > 0;
      // A template links no song; the row stays a music slot.
      if (linked) planned.values[SONG_FIELD_KEY] = '0';
      const changes = [renamed && (was || linked) ? `becomes ${named.title}` : '', linked ? 'loses its linked song' : ''].filter(Boolean);
      if (changes.length) notes.push(`"${was || '(no title)'}" ${changes.join(' and ')}.`);
    }
    rows.push(planned);
  });

  return { rows, notes, ...compare(source, rows, clock) };
}

/** How the planned times differ from what the source has and from the sections' set ends. */
function compare(source: readonly SourceRow[], rows: readonly PlannedRow[], clock: (minutes: number) => string) {
  const timing = rows.map(timingRow);
  const after = walkRows(timing, 0).rows;
  const before = walkRows(source.map(timingRow), 0).rows;
  const beforeStart = new Map(source.map((row, i) => [row.id, before[i].plannedStartMinutes]));

  const mismatches: string[] = [];
  rows.forEach((row, index) => {
    // Only a section with a set end has one to miss.
    const state = sectionState(timing, index);
    if (!state || state.setEndMinutes === null) return;
    const gap = state.overMinutes || state.freeMinutes;
    if (!gap) return;
    const how = state.overMinutes ? 'run past' : 'stop short of';
    mismatches.push(`${titleOf(row)}: its songs ${how} its end at ${clock(state.setEndMinutes)} by ${formatDuration(gap)}.`);
  });

  const moved = rows.flatMap((row, index) => {
    const from = row.sourceId === null || row.song ? undefined : beforeStart.get(row.sourceId);
    const to = after[index].plannedStartMinutes;
    return from === undefined || durationSeconds(from) === durationSeconds(to) ? [] : [{ title: titleOf(row), from, to }];
  });
  if (moved.length) mismatches.push(`${moved.length} row(s) start at another time than in the source template.`);
  return { mismatches, moved };
}

/** One line per row, as the sheet will show it. */
export function describeRows(rows: readonly PlannedRow[], clock: (minutesAfterStart: number) => string): string[] {
  const times = walkRows(rows.map(timingRow), 0).rows;
  return rows.map((row, index) => {
    const start = clock(times[index].plannedStartMinutes).padStart(8);
    const title = titleOf(row) || (row.song ? '(song)' : '(no title)');
    const { section, durationMinutes } = timingRow(row);
    if (!section) return `${start}  ${row.song ? '  ' : ''}${title}${durationMinutes ? `  ${formatDuration(durationMinutes)}` : ''}`;
    const set =
      section.kind === 'end' ? `  ends ${clock(section.minutes)}` : section.kind === 'length' ? `  ${formatDuration(section.minutes)}` : '';
    return `${start}  [${title}]${set}`;
  });
}
