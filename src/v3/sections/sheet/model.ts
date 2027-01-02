/**
 * What the section sheet works out (runsheet 255, DESIGN.md A4 and A5): where a heading starts, the rows
 * under it and their share of its minutes, the set time as the person typed it (a clock time on the
 * runsheet's day), what moves before anything is saved, and the change it stores. Pure: nothing sends.
 */
import { htmlToPlainText } from '@/lib/richText';
import { durationSeconds, durationToStored, formatDuration, formatShift, parseDurationText, secondsToMinutes } from '@/lib/v3/plan/duration';
import { parseSection, SECTION_FIELD_KEY, sectionToStored, walkRows, type SectionTiming } from '@/lib/v3/plan/sections';
import { normalizeDuration } from '@/lib/v3/plan/timeline';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { changeSectionTiming, convertToSection } from '@/lib/v3/sections/change/builders';
import type { SectionChange, SectionFieldChange } from '@/lib/v3/sections/change/types';
import { blankRow } from '@/v3/draft/model';
import { storedValue } from '@/v3/sync/overlay';
import { titleToStored } from '@/v3/sync/values';
import { formatClock, retime } from '@/v3/workspace/model';

export type TimingKind = SectionTiming['kind'];
export type SheetMode = 'convert' | 'timing';

/** Title of a section added from Add row or Add section above, before it is edited. */
export const NEW_SECTION_TITLE = 'New section';

const DAY = 24 * 60;
const SHIFT_EPSILON = 1 / 60;

/** What a person has typed into the sheet. Everything is as typed: nothing here is parsed yet. */
export interface SheetForm {
  kind: TimingKind;
  /** The end as a time input holds it, "09:15". */
  at: string;
  /** Minutes, as typed. */
  length: string;
  /** What each row listed under the heading holds, as typed. */
  minutes: Record<number, string>;
  /** Start the next section at the first row that is not one of the heading's own. */
  split: boolean;
  nextTitle: string;
  /** The end, or the length, was typed: it then stays where it is when the next section's box is pressed. */
  typedAt?: boolean;
  typedLength?: boolean;
}

/** What a fixture opens the sheet with, over what it would open with. */
export type SheetStart = Partial<SheetForm>;

type Row = PlanActivity;

/** "09:15" for the clock `offset` minutes after the runsheet's start. A day that wraps shows its clock. */
export function clockInput(offset: number, serviceStart: number): string {
  const minutes = Math.round((((serviceStart + offset) % DAY) + DAY) % DAY);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The clock time in a time input as minutes past midnight, or null for anything else. */
export function parseClockInput(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** A clock time before the start is the next day's when it is at most this far on. */
const NEXT_DAY_REACH = 6 * 60;

/**
 * The end a person typed as minutes after the runsheet's start. A clock time before the start is the next
 * day's when that is a few hours on, or when the runsheet already runs past midnight (`reach`: its last
 * minute, after the start), so a morning service still refuses an end before its start.
 */
export function endAfterStart(text: string, serviceStart: number, reach: number): number | null {
  const clock = parseClockInput(text);
  if (clock === null) return null;
  // A Global runsheet's start on the viewer's clock can fall on the day before.
  const start = ((serviceStart % DAY) + DAY) % DAY;
  const minutes = clock - start;
  return minutes < 0 && (minutes + DAY <= NEXT_DAY_REACH || start + reach > DAY) ? minutes + DAY : minutes;
}

/** The last minute any row or set time of the runsheet reaches, after its start. */
export function reachOf(rows: readonly Row[]): number {
  const times = walkRows(rows, 0);
  let reach = times.plannedEndMinutes;
  rows.forEach((row, index) => {
    const { section } = row;
    if (!section || section.kind === 'none') return;
    reach = Math.max(reach, section.kind === 'end' ? section.minutes : times.rows[index].plannedStartMinutes + section.minutes);
  });
  return reach;
}

/** The rows under the row at `index`, up to the next heading, as if it were a heading. */
export function rowsUnder(rows: readonly Row[], index: number): Row[] {
  let end = index + 1;
  while (end < rows.length && !rows[end].section) end += 1;
  return rows.slice(index + 1, end);
}

/** The rows right under the row that hold no time yet: the songs, which take the row's minutes. */
export function bareRows(under: readonly Row[]): Row[] {
  const first = under.findIndex((row) => durationSeconds(row.durationMinutes) > 0);
  return under.slice(0, first < 0 ? under.length : first);
}

/** `total` minutes over `count` rows in whole minutes, as R1 draws it. The first takes what does not divide. */
export function shareMinutes(total: number, count: number): number[] {
  if (count === 0) return [];
  const seconds = durationSeconds(total);
  const each = Math.floor(seconds / count / 60) * 60;
  return Array.from({ length: count }, (_, index) => secondsToMinutes(index === 0 ? seconds - each * (count - 1) : each));
}

export const nextSectionTitle = (row: Pick<Row, 'titleText'>): string => `After ${row.titleText || 'this section'}`;

/** The row with the values a change is typed over, also for a row built on the client, which lists none. */
function withStored(row: Row): Row {
  const fields = { ...row.fields };
  for (const key of [SECTION_FIELD_KEY, DURATION_FIELD_KEY]) {
    const value = storedValue(row, key, undefined);
    if (value !== '' && !Object.hasOwn(fields, key)) fields[key] = value;
  }
  return { ...row, fields };
}

/**
 * The end nobody typed, in minutes after the start. To convert, it is the row's own planned end; with songs
 * under the row and the next section's box unticked, the end of every row then listed. A heading with a set
 * end keeps it; with none, its rows' end.
 */
function untypedEnd(rows: readonly Row[], index: number, mode: SheetMode, split: boolean): number {
  const times = walkRows(rows, 0).rows;
  const current = rows[index].section;
  if (mode === 'convert') {
    const under = rowsUnder(rows, index);
    return times[!split && bareRows(under).length > 0 ? index + under.length : index].plannedEndMinutes;
  }
  if (current?.kind === 'end') return current.minutes;
  if (current?.kind === 'length') return times[index].plannedStartMinutes + current.minutes;
  return times[index + rowsUnder(rows, index).length].plannedEndMinutes;
}

/** What the sheet opens with. `start` is a fixture's choice, laid over it. */
export function openForm(rows: readonly Row[], id: number, mode: SheetMode, serviceStart: number, start: SheetStart = {}): SheetForm {
  const index = rows.findIndex((row) => row.id === id);
  const row = rows[index];
  const under = rowsUnder(rows, index);
  const times = walkRows(rows, 0).rows;
  const here = times[index].plannedStartMinutes;
  const bare = mode === 'convert' ? bareRows(under) : [];
  const share = mode === 'convert' && row.durationMinutes > 0 ? shareMinutes(row.durationMinutes, bare.length) : [];
  const minutes = {
    ...Object.fromEntries(under.map((one) => [one.id, formatMinutes(one.durationMinutes)])),
    ...Object.fromEntries(bare.map((one, i) => [one.id, formatMinutes(share[i] ?? 0)])),
  };
  const current = row.section;
  const kind: TimingKind = current ? current.kind : row.durationMinutes > 0 ? 'end' : 'none';
  // The first row after the songs, when other rows follow them with no heading between.
  const breaks = bare.length < under.length;
  // A row with no time and no songs heads what follows: a next heading there would leave it empty.
  const split = mode === 'convert' && breaks && (bare.length > 0 || row.durationMinutes > 0);
  const was = untypedEnd(rows, index, mode, start.split ?? split);
  const length = current?.kind === 'length' ? current.minutes : Math.max(1, Math.round(was - here));
  const opened: SheetForm = {
    kind,
    at: clockInput(was, serviceStart),
    length: formatMinutes(length),
    minutes,
    split,
    nextTitle: nextSectionTitle(row),
    typedAt: start.at !== undefined,
    typedLength: start.length !== undefined,
  };
  return { ...opened, ...start, minutes: { ...minutes, ...start.minutes } };
}

/** The form after `patch`. An end and a length nobody typed follow the next section's box. */
export function editForm(rows: readonly Row[], id: number, mode: SheetMode, serviceStart: number, form: SheetForm, patch: Partial<SheetForm>): SheetForm {
  const next = { ...form, ...patch, typedAt: form.typedAt || patch.at !== undefined, typedLength: form.typedLength || patch.length !== undefined };
  if (patch.split === undefined) return next;
  const followed = openForm(rows, id, mode, serviceStart, { split: patch.split });
  return { ...next, at: next.typedAt ? next.at : followed.at, length: next.typedLength ? next.length : followed.length };
}

/** What the form says, without who filled it in: what was changed and changed back is no change. */
export const formValues = ({ typedAt: _at, typedLength: _length, ...values }: SheetForm) => values;

/** What the converted row had, and what becomes of it. */
export function shareHint(rows: readonly Row[], id: number): string {
  const index = rows.findIndex((row) => row.id === id);
  const text = `${rows[index].titleText} had ${formatDuration(rows[index].durationMinutes)}.`;
  const songs = bareRows(rowsUnder(rows, index)).length;
  if (songs === 0) return `${text} No activity right under it is missing a time.`;
  return `${text} It is shared by the ${songs === 1 ? 'activity' : `${songs} activities`} with no time.`;
}

const formatMinutes = (minutes: number): string => {
  const total = durationSeconds(minutes);
  return total % 60 === 0 ? String(total / 60) : `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export interface Evaluation {
  row: Row;
  /** The rows the sheet lists, with their own minutes to change. */
  under: Row[];
  /** The first row that would start the next section. Null when none follows. */
  breakAt: Row | null;
  closed: boolean;
  /** Each listed row's minutes, null for text that is not minutes. */
  parsed: Map<number, number | null>;
  badRows: boolean;
  badEnd: boolean;
  badLength: boolean;
  badNext: boolean;
  /** The minimum clock an end may take: the section's own start, as "9:15 AM". */
  startClock: string;
  /** The set time the form says, null while it cannot be read. */
  section: SectionTiming | null;
  total: number;
  /** "3 min over. " or "3 min free. ", else nothing. */
  off: string;
  /** What moves, as a sentence, else nothing. */
  moves: string;
  /** The line the foot says: the total and what moves. */
  say: string;
  warn: boolean;
  /** What Save stores; null while the form cannot be saved or holds no change. */
  change: SectionChange | null;
  canSave: boolean;
  /** Where each listed row starts, in the section as it would be. */
  starts: Map<number, number>;
}

function movesText(rows: readonly Row[], after: readonly Row[], serviceStart: number, skip: ReadonlySet<number>): string {
  const was = walkRows(rows, serviceStart);
  const now = walkRows(after, serviceStart);
  const before = new Map(rows.map((row, i) => [row.id, was.rows[i].plannedStartMinutes]));
  const at = after.findIndex((row, i) => !row.section && !skip.has(row.id) && before.has(row.id) && Math.abs(now.rows[i].plannedStartMinutes - before.get(row.id)!) >= SHIFT_EPSILON);
  if (at >= 0) {
    const by = now.rows[at].plannedStartMinutes - before.get(after[at].id)!;
    return `${after[at].titleText || 'Untitled activity'} and what follows start ${formatShift(by)} ${by > 0 ? 'later' : 'earlier'}, ${formatClock(now.rows[at].plannedStartMinutes)}.`;
  }
  return Math.abs(now.plannedEndMinutes - was.plannedEndMinutes) >= SHIFT_EPSILON ? `Planned end moves to ${formatClock(now.plannedEndMinutes)}.` : '';
}

/** Works the form out against the rows it opened over. Every row has its planned time on `serviceStart`. */
export function evaluate(rows: readonly Row[], id: number, mode: SheetMode, serviceStart: number, form: SheetForm): Evaluation {
  const index = rows.findIndex((row) => row.id === id);
  const row = rows[index];
  const all = rowsUnder(rows, index);
  const bare = mode === 'convert' ? bareRows(all) : [];
  const times = walkRows(rows, 0).rows;
  const from = times[index].plannedStartMinutes;
  // With rows after the songs, the next section can start there: the heading then holds the songs only.
  const breakAt = mode === 'convert' && bare.length < all.length ? all[bare.length] : null;
  const closed = breakAt !== null && form.split;
  const under = closed ? bare : all;

  const parsed = new Map(under.map((one) => [one.id, parseDurationText(form.minutes[one.id] ?? '')] as const));
  const badRows = [...parsed.values()].some((value) => value === null);
  const minutesOf = (one: Row) => parsed.get(one.id) ?? 0;
  const total = under.reduce((sum, one) => sum + minutesOf(one), 0);

  // A time input holds whole minutes: at the minute of an end the rows have, it is that end, to the second.
  const had = [form.split, true].map((split) => untypedEnd(rows, index, mode, split)).find((one) => form.at === clockInput(one, serviceStart));
  const end = had ?? endAfterStart(form.at, serviceStart, reachOf(rows));
  const length = parseDurationText(form.length);
  const badEnd = form.kind === 'end' && (end === null || end <= from);
  const badLength = form.kind === 'length' && (length === null || length <= 0);
  const badNext = closed && !form.nextTitle.trim();
  const section: SectionTiming | null = form.kind === 'none' ? { kind: 'none' } : form.kind === 'end' ? (badEnd ? null : { kind: 'end', minutes: end! }) : badLength ? null : { kind: 'length', minutes: length! };

  const setEnd = section?.kind === 'end' ? section.minutes : section?.kind === 'length' ? from + section.minutes : null;
  const gap = setEnd === null ? 0 : setEnd - from - total;
  const off = setEnd === null || Math.abs(gap) < SHIFT_EPSILON ? '' : `${formatShift(gap)} ${gap < 0 ? 'over' : 'free'}. `;

  // The rows as they would be: the heading, the typed minutes, and the next heading.
  const after: Row[] = rows.flatMap((one) => {
    const next: Row = one.id === id ? { ...one, durationMinutes: 0, ...(section ? { section } : {}) } : parsed.has(one.id) ? { ...one, durationMinutes: minutesOf(one) } : one;
    return closed && one.id === breakAt!.id ? [{ ...one, id: -1, titleText: form.nextTitle, durationMinutes: 0, section: { kind: 'none' as const } }, next] : [next];
  });
  const skip = new Set(mode === 'convert' ? bare.map((one) => one.id) : []);
  const moves = section && !badRows ? movesText(rows, after, serviceStart, skip) : '';
  const say = badEnd || badLength ? '' : badRows ? 'Enter minutes, or minutes and seconds like 3:17.' : `Activities total ${formatDuration(total)}. ${moves || 'Later activities keep their times.'}`;

  const songs = under.map((one) => ({ row: withStored(one), minutes: minutesOf(one) }));
  let change: SectionChange | null = null;
  if (section && !badRows && !badNext) {
    if (mode === 'convert') {
      change = convertToSection(withStored(row), { section, songs, ...(closed ? { next: { beforeItemId: breakAt!.id, title: titleToStored(form.nextTitle.trim()) } } : {}) });
    } else {
      const base = changeSectionTiming(withStored(row), section);
      const typed = songs.flatMap(({ row: one, minutes }) =>
        durationSeconds(one.durationMinutes) === durationSeconds(minutes) ? [] : [{ itemId: one.id, field: DURATION_FIELD_KEY, baseValue: one.fields[DURATION_FIELD_KEY] ?? null, value: durationToStored(minutes) }],
      );
      change = { fields: [...base.fields, ...typed] };
    }
    if (change.fields.length === 0 && !change.insert) change = null;
  }

  const starts = new Map<number, number>();
  let clock = from;
  for (const one of under) {
    starts.set(one.id, clock);
    clock += minutesOf(one);
  }

  return {
    row,
    under,
    breakAt,
    closed,
    parsed,
    badRows,
    badEnd,
    badLength,
    badNext,
    startClock: formatClock(serviceStart + from),
    section,
    total,
    off,
    moves,
    say,
    warn: Boolean(off || moves),
    change,
    canSave: change !== null,
    starts,
  };
}

/** What moves when the row, or the rows, are taken out, as a sentence, else nothing. */
export function removalMoves(rows: readonly Row[], ids: number | readonly number[], serviceStart: number): string {
  const gone = new Set(typeof ids === 'number' ? [ids] : ids);
  return movesText(
    rows,
    rows.filter((row) => !gone.has(row.id)),
    serviceStart,
    new Set(),
  );
}

/**
 * The rows once Rock holds `change`: the values it says it stored (`saved`), a heading it made (`insertedId`)
 * at its place, and one it took out gone. Other fields of a row are kept as they were.
 */
export function rowsAfter(
  plan: ServicePlan,
  rows: readonly Row[],
  change: SectionChange,
  saved: ReadonlyArray<Pick<SectionFieldChange, 'itemId' | 'field' | 'value'>>,
  insertedId: number | null,
): Row[] {
  let next = rows.map((row) => {
    const mine = saved.filter((one) => one.itemId === row.id);
    if (mine.length === 0) return row;
    const fields = { ...row.fields, ...Object.fromEntries(mine.map((one) => [one.field, one.value])) };
    const { section: was, ...rest } = row;
    const section = mine.some((one) => one.field === SECTION_FIELD_KEY) ? parseSection(fields[SECTION_FIELD_KEY]) : was;
    const duration = mine.find((one) => one.field === DURATION_FIELD_KEY)?.value ?? (was && !section ? fields[DURATION_FIELD_KEY] : undefined);
    const durationMinutes = section ? 0 : duration === undefined ? row.durationMinutes : normalizeDuration(duration);
    return { ...rest, ...(section ? { section } : {}), fields, durationMinutes };
  });
  const { insert, remove } = change;
  if (insert && insertedId !== null && !next.some((row) => row.id === insertedId)) {
    const made: Row = {
      ...blankRow(plan, insertedId),
      title: insert.title,
      titleText: htmlToPlainText(insert.title),
      section: insert.section,
      fields: { [TITLE_FIELD_KEY]: insert.title, [SECTION_FIELD_KEY]: sectionToStored(insert.section) },
    };
    const before = next.findIndex((row) => row.id === insert.beforeItemId);
    const at = before < 0 ? next.length : before;
    next = [...next.slice(0, at), made, ...next.slice(at)];
  }
  if (remove) next = next.filter((row) => row.id !== remove.itemId);
  return retime(next, plan.serviceStartMinutes);
}

/** What the heading is called in the sheet: its Section field's stored form is never shown. */
export const sheetTitle = (mode: SheetMode): string => (mode === 'convert' ? 'Convert to section' : 'Section timing');
