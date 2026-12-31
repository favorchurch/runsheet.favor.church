/**
 * View model for the Services screen and the New service sheet: labels, list filtering, row text
 * and the sheet's form state. Pure, so the screen, the fixtures and the tests share one source.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { RUNSHEET_KIND_LABELS } from '@/lib/runsheetKind';
import { SERVICE_TYPE_LABELS, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import {
  WEEKDAYS,
  firstScheduleDate,
  isIsoDate,
  nextScheduleDates,
  type ScheduleRule,
  type Weekday,
} from '@/lib/v3/schedule/scheduleRule';
import {
  validateCreateService,
  type CreateServiceFieldErrors,
  type CreateServiceInput,
} from '@/lib/v3/services/createServiceInput';
import type { ServiceGroupKey, ServiceRow } from '@/lib/v3/services/serviceList';

export const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

export { SERVICE_TYPE_LABELS };

/** A Services row as the screen renders it. Optional text the server may add later is shown when present. */
export interface ServiceRowView extends ServiceRow {
  /** Second line, e.g. "Main Auditorium · 13 activities, ends 10:46 AM". Defaults to campus and type. */
  meta?: string;
  /** The role, when known: "You serve: Service Producer". */
  youServeRole?: string;
  /** e.g. "Changed 12 min ago". Defaults to "Changed". */
  changedLabel?: string;
  /** e.g. "2 key roles unfilled". Defaults to "Key roles unfilled". */
  keyRolesLabel?: string;
}

export interface ServiceGroupView {
  key: ServiceGroupKey;
  label: string;
  services: ServiceRowView[];
}

/** The groups one campus lists, empty groups dropped. The filter line narrows these (filter/index.ts). */
export function filterGroups(groups: ServiceGroupView[], campus: RunsheetCampusCode | null): ServiceGroupView[] {
  return groups
    .map((group) => ({
      ...group,
      // A runsheet whose title names no campus shows under every campus rather than none.
      services: group.services.filter((row) => !campus || !row.campus || row.campus === campus),
    }))
    .filter((group) => group.services.length > 0);
}

/**
 * The second line of the Services page bar (SPEC 14.21 T3): "Manila campus", or with several campuses
 * how many services the chosen one lists. Loading, empty and error keep the campus line.
 */
export function servicesSubLine(opts: {
  campus: RunsheetCampusCode | null;
  multiCampus: boolean;
  /** Services the chosen campus lists, archived left out. */
  openable: number;
  error?: boolean;
}): string | undefined {
  if (!opts.campus) return undefined;
  if (!opts.multiCampus || opts.error || opts.openable === 0) return `${CAMPUS_NAMES[opts.campus]} campus`;
  return `${opts.openable} ${opts.openable === 1 ? 'service' : 'services'} you can open`;
}

/** Favor's house style for a service time (#359): "9AM", "6:30PM". Anything else is returned as it is. */
export function formatClock(label: string): string {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)\s*$/i.exec(label || '');
  if (!m) return (label || '').trim();
  return `${Number(m[1])}${m[2] && m[2] !== '00' ? ':' + m[2] : ''}${m[3].toUpperCase()}`;
}

/** An event without a runsheet that has a date in Rock and no start time (issue 637). */
export const lacksTime = (row: Pick<ServiceRow, 'awaiting'>): boolean => row.awaiting?.kind === 'campus' && Boolean(row.awaiting.noTime);

/** "Sunday Service · 9:00 AM". */
export function serviceRowTitle(row: Pick<ServiceRow, 'name' | 'time' | 'title' | 'awaiting'>): string {
  const name = row.name || row.title;
  const time = lacksTime(row) ? '' : formatClock(row.time);
  return time ? `${name} · ${time}` : name;
}

/** Shorten any "ends 11:46 AM" or "ends 1:00 PM" in a list meta line to "ends 11:46AM" or "ends 1PM" (issue 543 S3). */
export function formatEndTimes(meta: string): string {
  return meta.replace(/\bends\s+(\d{1,2}(?::\d{2})?(?::\d{2})?\s*(?:AM|PM))\b/gi, (_, time: string) => `ends ${formatClock(time)}`);
}

export function serviceRowMeta(row: ServiceRowView): string {
  // A Global row (issue 543 C) says Global with its mark, not in the line it draws. The word is here for the
  // filter line, which reads this text, so "global" finds every Global row whatever its name (S4).
  if (row.global) return ['Global', row.meta ? formatEndTimes(row.meta) : ''].filter(Boolean).join(' · ');
  if (row.meta) return formatEndTimes(row.meta);
  return [row.campus ? CAMPUS_NAMES[row.campus] : null, RUNSHEET_KIND_LABELS[row.kind]].filter(Boolean).join(' · ');
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parts(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return { dow: d.getUTCDay(), day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() };
}

/** Date tile text for a row; the Today group reads "Today" instead of the weekday. */
export function dateTileParts(date: string | null, today: boolean) {
  if (!date || !isIsoDate(date)) return null;
  const p = parts(date);
  return {
    weekday: today ? 'Today' : WEEKDAY_SHORT[p.dow],
    day: p.day,
    month: MONTH_SHORT[p.month],
    label: `${today ? 'Today, ' : ''}${WEEKDAY_LONG[p.dow]} ${p.day} ${MONTH_LONG[p.month]}`,
  };
}

/** "Thu 31 Dec". */
export function formatShortDate(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const p = parts(iso);
  return `${WEEKDAY_SHORT[p.dow]} ${p.day} ${MONTH_SHORT[p.month]}`;
}

/** "2 Dec", with the year when it is not `currentYear`. */
export function formatDayMonth(iso: string, currentYear?: number): string {
  if (!isIsoDate(iso)) return iso;
  const p = parts(iso);
  return currentYear !== undefined && p.year !== currentYear
    ? `${p.day} ${MONTH_SHORT[p.month]} ${p.year}`
    : `${p.day} ${MONTH_SHORT[p.month]}`;
}

export const WEEKDAY_NAMES: Record<Weekday, string> = Object.fromEntries(
  WEEKDAYS.map((code, i) => [code, WEEKDAY_LONG[i]]),
) as Record<Weekday, string>;

/* ---------- New service sheet ---------- */

export const NEW_SCHEDULE = 'new';
export const EMPTY_START = 'empty';

export interface NewServiceForm {
  /** EMPTY_START or `t:<templateId>`. */
  startFrom: string;
  campus: RunsheetCampusCode;
  type: ServiceType;
  /** YYYY-MM-DD in the campus calendar. */
  date: string;
  /** '' (none chosen), `s:<scheduleId>` or NEW_SCHEDULE. */
  schedule: string;
  name: string;
  repeats: 'once' | 'weekly';
  startTime: string;
  endTime: string;
  days: Weekday[];
  lastDate: string;
}

export const templateValue = (id: number) => `t:${id}`;
export const scheduleValue = (id: number) => `s:${id}`;

const idOf = (value: string, prefix: string): number | null => {
  if (!value.startsWith(prefix)) return null;
  const id = Number(value.slice(prefix.length));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** What createService receives for the sheet's current entries. */
export function buildCreateInput(form: NewServiceForm): CreateServiceInput {
  const templateId = idOf(form.startFrom, 't:');
  const input: CreateServiceInput = {
    campus: form.campus,
    type: form.type,
    date: form.date,
    ...(templateId ? { templateId } : { empty: true }),
  };
  if (form.schedule === NEW_SCHEDULE) {
    input.newSchedule = {
      name: form.name,
      repeats: form.repeats,
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      days: form.repeats === 'weekly' ? form.days : [],
      lastDate: form.repeats === 'weekly' && form.lastDate ? form.lastDate : null,
    };
  } else {
    const scheduleId = idOf(form.schedule, 's:');
    if (scheduleId) input.scheduleId = scheduleId;
  }
  return input;
}

/** The same checks createService runs, so the sheet shows the same messages under the same fields. */
export function validateNewService(form: NewServiceForm, mayAddSchedule: boolean): CreateServiceFieldErrors {
  const checked = validateCreateService(buildCreateInput(form), { mayAddSchedule });
  return checked.ok ? {} : checked.errors;
}

/** Fields in sheet order; the first with an error takes focus. */
export const ERROR_FIELDS = ['startFrom', 'campus', 'type', 'date', 'schedule', 'name', 'repeats', 'time', 'days', 'lastDate'] as const;
export type ErrorField = (typeof ERROR_FIELDS)[number];

export function firstErrorField(errors: CreateServiceFieldErrors): ErrorField | null {
  return ERROR_FIELDS.find((field) => Boolean(errors[field])) ?? null;
}

/** The "Next dates" preview for the new schedule, or [] until it has a date (and a day, for Weekly). */
export function nextDatesPreview(form: NewServiceForm, limit = 4): string[] {
  const rule = newScheduleRule(form);
  return rule ? nextScheduleDates(rule, limit).map(formatShortDate) : [];
}

/** The new schedule's rule as entered, or null until it has a date (and a day, for Weekly). */
function newScheduleRule(form: NewServiceForm): ScheduleRule | null {
  if (!isIsoDate(form.date)) return null;
  const times = { startTime: form.startTime, endTime: form.endTime, date: form.date };
  if (form.repeats !== 'weekly') return { kind: 'once', ...times };
  if (form.days.length === 0) return null;
  const lastDate = isIsoDate(form.lastDate) ? form.lastDate : undefined;
  return { kind: 'weekly', ...times, days: WEEKDAYS.filter((d) => form.days.includes(d)), ...(lastDate ? { lastDate } : {}) };
}

/** The date Rock's new schedule first falls on, which is the date its runsheet is for. */
export function newScheduleFirstDate(form: NewServiceForm): string | null {
  const rule = newScheduleRule(form);
  return rule ? firstScheduleDate(rule) : null;
}

/** A Rock schedule as a radio label: its name, plus its start when the name does not say it. */
export function scheduleChoiceLabel(choice: { name: string; time: string }): string {
  const time = formatClock(choice.time);
  if (!time || /\d{1,2}(?::\d{2})?\s*(?:AM|PM)/i.test(choice.name)) return choice.name;
  return `${choice.name} · ${time}`;
}

/** The primary button label (SPEC section 6). */
export function primaryLabel(form: Pick<NewServiceForm, 'schedule'>): string {
  return form.schedule === NEW_SCHEDULE ? 'Create schedule and runsheet' : 'Create runsheet';
}
