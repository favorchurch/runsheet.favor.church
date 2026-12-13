/**
 * View model for batch create in the New service sheet (batch-addition SPEC section 12): which
 * "Create for" options show, their hints, the preview rows and the copy of the Creating and
 * result states. Pure, so the sheet, the fixtures and the tests share one source.
 */
import {
  MIN_UPCOMING,
  type BatchMode,
  type BatchOptions,
  type BatchRow,
} from '@/lib/v3/batch/batchPlan';
import { formatClock, formatShortDate, type ServiceGroupView } from '@/v3/services/model';

/** "This service only", or one of the batch modes. */
export type CreateFor = 'one' | BatchMode;

export const NEEDS_CONNECTION = 'Needs a connection.';
export const RETRY_OFFLINE = 'Trying again needs a connection.';
export const KEEP_OPEN = 'Keep this open until it finishes.';
export const OPEN_ONE = 'Open one to start planning.';
export const BATCH_VISIBILITY = 'Each runsheet is visible to people with access as soon as it is created.';

/** "1 runsheet", "3 runsheets". */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A runsheet the app already knows (the Services list), used to mark preview rows. */
export interface KnownRunsheet {
  id: number;
  title: string;
  date: string | null;
  time: string;
}

export function knownRunsheets(groups: ServiceGroupView[]): KnownRunsheet[] {
  return groups.flatMap((g) => g.services.map(({ id, title, date, time }) => ({ id, title, date, time })));
}

const titlePrefix = (title: string) => title.split('//')[0].replace(/\s+/g, ' ').trim().toLowerCase();

/** The known runsheet for a batch row: the same Rock title, or the same title prefix, date and start. */
export function findExisting(row: BatchRow, known: KnownRunsheet[]): KnownRunsheet | undefined {
  const title = row.title.trim().toLowerCase();
  const prefix = titlePrefix(row.title);
  const time = formatClock(row.time);
  return known.find(
    (k) =>
      k.title.trim().toLowerCase() === title ||
      (k.date === row.date && formatClock(k.time) === time && titlePrefix(k.title) === prefix),
  );
}

/** The options that apply, in SPEC order. Grow offers "course" in place of "upcoming". */
export function availableModes(options: BatchOptions | null): BatchMode[] {
  if (!options) return [];
  const modes: BatchMode[] = [];
  if (options.sessions) modes.push('sessions');
  if (options.upcoming) modes.push('upcoming');
  else if (options.course) modes.push('course');
  return modes;
}

/** A schedule name without its start time, keeping its case: "Sunday Service 9AM" -> "Sunday Service". */
export function serviceName(name: string): string {
  return name
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\b/gi, ' ')
    .replace(/\s*[·|-]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const OPTION_LABELS: Record<CreateFor, string> = {
  one: 'This service only',
  sessions: 'All sessions on this date',
  upcoming: 'Upcoming dates',
  course: 'All remaining sessions of this course',
};

/** The hint line under an option (SPEC section 12 table). `schedule` is the radio label, e.g. "Sunday Service · 9:00 AM". */
export function optionHint(
  mode: CreateFor,
  ctx: { options: BatchOptions | null; schedule: string; scheduleName: string; date: string; online: boolean },
): string {
  if (mode !== 'one' && !ctx.online) return NEEDS_CONNECTION;
  const day = formatShortDate(ctx.date);
  if (mode === 'one') return `${ctx.schedule}, ${day}`;
  if (mode === 'upcoming') return `This date and the ones after it for ${ctx.schedule}`;
  const rows = (mode === 'sessions' ? ctx.options?.sessions : ctx.options?.course) ?? [];
  if (mode === 'sessions') {
    return `${rows.length} ${serviceName(ctx.scheduleName)} sessions on ${day}: ${rows.map((r) => formatClock(r.time)).join(', ')}`;
  }
  if (rows.length === 0) return '';
  return `${rows.length} sessions, ${formatShortDate(rows[0].date)} to ${formatShortDate(rows[rows.length - 1].date)}`;
}

export interface PreviewRow extends BatchRow {
  /** The runsheet that already exists for this row, or null when it is new. */
  existingId: number | null;
}

export interface Preview {
  mode: BatchMode;
  rows: PreviewRow[];
  newCount: number;
  skipCount: number;
}

/** The rows a batch would create for the mode, each marked New or Has a runsheet. */
export function buildPreview(
  options: BatchOptions | null,
  mode: CreateFor,
  count: number,
  known: KnownRunsheet[],
): Preview | null {
  if (!options || mode === 'one') return null;
  const source = mode === 'upcoming' ? options.upcoming?.rows.slice(0, count) : options[mode];
  if (!source || source.length === 0) return null;
  const rows = source.map((r) => ({ ...r, existingId: findExisting(r, known)?.id ?? null }));
  const skipCount = rows.filter((r) => r.existingId !== null).length;
  return { mode, rows, newCount: rows.length - skipCount, skipCount };
}

/** A row's text: the part that varies comes first and bold. */
export function rowLabel(row: Pick<BatchRow, 'date' | 'time'>, mode: BatchMode): { bold: string; rest: string } {
  const day = formatShortDate(row.date);
  const time = formatClock(row.time);
  return mode === 'sessions' ? { bold: time, rest: day } : { bold: day, rest: time };
}

export const rowText = (row: Pick<BatchRow, 'date' | 'time'>, mode: BatchMode) => {
  const { bold, rest } = rowLabel(row, mode);
  return `${bold} · ${rest}`;
};

/** The preview's summary sentence, as a bold part and a muted part. */
export function previewSummary(preview: Preview): { bold: string; muted: string } {
  const { newCount, skipCount } = preview;
  if (newCount === 0) {
    const all = preview.rows.length === 2 ? 'Both' : `All ${preview.rows.length}`;
    return { bold: 'Nothing to create.', muted: `${all} already have a runsheet.` };
  }
  const skipped =
    skipCount === 0
      ? ''
      : skipCount === 1
        ? '1 already has a runsheet and is left as it is.'
        : `${skipCount} already have a runsheet and are left as they are.`;
  return { bold: `${plural(newCount, 'runsheet')} will be created.`, muted: skipped };
}

export function createLabel(newCount: number): string {
  return newCount > 0 ? `Create ${plural(newCount, 'runsheet')}` : 'Create runsheets';
}

/** The Upcoming dates count when the typed text is a whole number from 2 to max, else null. */
export function parseCount(draft: string, max: number): number | null {
  const text = draft.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= MIN_UPCOMING && n <= max ? n : null;
}

/* ---------- Creating and result ---------- */

/** wait: Waiting; busy: Creating in Rock; done: Created; fail: Not created; skip: Has a runsheet, then Skipped. */
export type RunRowState = 'wait' | 'busy' | 'done' | 'fail' | 'skip';

export interface RunRow extends BatchRow {
  state: RunRowState;
  /** The runsheet to open: the created one, or the one that already existed. */
  channelId: number | null;
  /** false: created, but Rock kept its default content instead of the chosen template's activities. */
  startApplied?: boolean;
}

/** Created rows whose template was not applied (only a template start can miss). */
export const startMissed = (rows: RunRow[], fromTemplate: boolean) =>
  fromTemplate ? rows.filter((r) => r.state === 'done' && r.startApplied === false).length : 0;

/** The warning of a result where Rock created runsheets without the template's activities. */
export function startNote(rows: RunRow[], fromTemplate: boolean): { title: string; body: string } | null {
  const missed = startMissed(rows, fromTemplate);
  if (missed === 0) return null;
  return {
    title: `The template was not applied to ${plural(missed, 'runsheet')}.`,
    body:
      missed === 1
        ? "It has Rock's default content. Open it to add the starting activities."
        : "They have Rock's default content. Open each one to add the starting activities.",
  };
}

export const runCounts = (rows: RunRow[]) => ({
  done: rows.filter((r) => r.state === 'done').length,
  fail: rows.filter((r) => r.state === 'fail').length,
  skip: rows.filter((r) => r.state === 'skip').length,
});

export const progressLabel = (k: number, total: number) => `Creating ${k} of ${total}`;

export function resultTitle(rows: RunRow[]): string {
  const { done, fail } = runCounts(rows);
  if (fail > 0) return done > 0 ? `${done} created, ${fail} not created` : 'Nothing was created';
  return done > 0 ? `${plural(done, 'runsheet')} created` : 'Nothing was created';
}

/** The danger note of a result with failures. */
export function failureNote(rows: RunRow[]): { title: string; body: string } | null {
  const { done, fail } = runCounts(rows);
  if (fail === 0) return null;
  return {
    title: `Rock did not accept ${plural(fail, 'runsheet')}.`,
    body: done > 0
      ? 'The ones marked Created are saved. Try again for the rest.'
      : 'Nothing was changed. Your choices are kept if you close this.',
  };
}

/** The body line of a result without failures. */
export function resultBody(rows: RunRow[], fromTemplate: boolean): { text: string; muted: string } | null {
  const { done, fail, skip } = runCounts(rows);
  if (fail > 0) return null;
  const skipped = skip === 0 ? '' : `${skip} skipped because ${skip === 1 ? 'it already has' : 'they already have'} a runsheet.`;
  if (done === 0) return { text: '', muted: skipped };
  const missed = startMissed(rows, fromTemplate);
  if (missed > 0 && missed < done) {
    const applied = done - missed;
    return {
      text: `${applied} ${applied === 1 ? 'starts' : 'start'} from the template and ${missed} with Rock's default content. All are visible to people with access.`,
      muted: skipped,
    };
  }
  const start = !fromTemplate
    ? 'Each one starts empty'
    : missed > 0
      ? "Each one starts with Rock's default content, not the template,"
      : 'Each one starts from the template';
  return { text: `${start} and is visible to people with access.`, muted: skipped };
}
