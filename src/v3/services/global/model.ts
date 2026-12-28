/**
 * View model for Services → Global (#286): rows, groups, labels and the create sheet's text. Pure,
 * so the list, the sheet, the fixtures and the tests share one source. Every date and time shown
 * is the viewer's own (R10); Manila is only a reference for a viewer outside Manila.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  convertManilaTimeToZone,
  formatFavorTimeString,
  manilaInstant,
  GLOBAL_TIME_ZONE,
  type GlobalEventOccurrence,
  type GlobalTemplateGroup,
} from '@/lib/v3/global';
import { CAMPUS_TIME_ZONES, campusToday } from '@/lib/v3/schedule/campusTime';
import { SERVICE_GROUP_LABELS, serviceGroup, type ServiceGroupKey } from '@/lib/v3/services/serviceList';
import { formatClock, formatShortDate } from '../model';

/** The campus code that names the viewer's time zone (MNL, BNE, SEL). */
export type ViewerZone = RunsheetCampusCode;

export const GLOBAL_SUB_LINE = 'Events shared by every campus';
export const GLOBAL_SEARCH_LABEL = 'Search Global events';
export const GLOBAL_LOAD_ERROR = 'Global events could not be loaded from Rock.';
export const GLOBAL_EMPTY_TITLE = 'No upcoming Global events.';
export const GLOBAL_EMPTY_EDITOR = 'Global events come from the Global schedules in Rock.';
export const GLOBAL_EMPTY_VIEWER = 'Global runsheets you can view appear here.';
export const NO_RUNSHEET_YET = 'No runsheet yet';
export const GLOBAL_SOURCE = 'From Rock · Global';
export const GLOBAL_FOOTNOTE =
  'One runsheet for every campus. Campus runsheet editors can edit it. Global Staff and people rostered on this event can view it.';
/**
 * What createGlobalRunsheet returns as a rock-error when another request is still seeding the same
 * occurrence after the wait budget. A 'use server' module cannot export it, so the sheet matches
 * the text; GlobalServices.test.tsx checks it still equals the server's constant.
 */
export const GLOBAL_BEING_CREATED_ERROR = 'This Global runsheet is being created. Try again shortly.';
export const GLOBAL_BEING_CREATED_TITLE = 'Someone else is creating this runsheet.';
export const GLOBAL_ROCK_REFUSED = {
  title: 'Rock did not create the runsheet.',
  body: 'Nothing was created. Your choice is still here. Try again.',
};

/** What the Global list needs about one event, as read on the server. */
export interface GlobalEventView extends GlobalEventOccurrence {
  /** The role the viewer is rostered in, when known ("You serve: Prayer Team"). */
  youServeRole?: string;
  /** Planned activities on the runsheet, once created. */
  activityCount?: number;
  /** Planned end of the runsheet in Manila, as an ISO instant. */
  plannedEnd?: string;
  /** The event's scheduled end in Manila, HH:MM, when Rock's schedule has one. */
  manilaEndTime24?: string;
  /** Rock category line for the sheet, after "From Rock · Global" (e.g. "One-off Events"). */
  categoryName?: string;
}

/** Everything the Global list renders, loaded on the server per request. */
export interface GlobalListData {
  /** Set when the events could not be read; the screen shows it with Try again. */
  error?: string;
  events: GlobalEventView[];
  /** Editors may create a Global runsheet. */
  canCreate: boolean;
  /** Templates the editor can start from, by campus. */
  templates: GlobalTemplateGroup[];
  /** The viewer's own time zone, named by its campus code. */
  viewerZone: ViewerZone;
}

/** A Global event as one row, in the viewer's own date and time. */
export interface GlobalRowView {
  key: string;
  scheduleId: number;
  manilaDate: string;
  name: string;
  /** The viewer's local date, YYYY-MM-DD. */
  date: string;
  /** The viewer's local start, "8PM". */
  time: string;
  /** The Manila start, "6PM". */
  manilaTime: string;
  group: ServiceGroupKey;
  runsheetId: number | null;
  createdBy: string | null;
  youServe: boolean;
  youServeRole?: string;
  activityCount?: number;
  /** The runsheet's planned end in the viewer's zone. */
  endTime?: string;
  /** The event's scheduled end in the viewer's zone. */
  scheduledEnd?: string;
  manilaScheduledEnd?: string;
  /** Viewer outside Manila: the reference to show. */
  away: boolean;
  categoryName?: string;
}

export interface GlobalGroupView {
  key: ServiceGroupKey;
  label: string;
  rows: GlobalRowView[];
}

export const eventKey = (scheduleId: number, manilaDate: string) => `${scheduleId}:${manilaDate}`;

const manilaParts = (instant: Date): { date: string; time24: string } | null => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: GLOBAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const [y, m, d, h, min] = [get('year'), get('month'), get('day'), get('hour'), get('minute')];
  return y && m && d && h && min ? { date: `${y}-${m}-${d}`, time24: `${h === '24' ? '00' : h}:${min}` } : null;
};

/** The planned end of a runsheet: the Manila start plus the activities' minutes, as an ISO instant. */
export function plannedEndInstant(manilaDate: string, manilaTime24: string, minutes: number): string | undefined {
  const start = manilaInstant(manilaDate, manilaTime24);
  if (!start) return undefined;
  return new Date(start.getTime() + Math.max(0, minutes) * 60_000).toISOString();
}

/** An instant as Favor time in a campus's zone ("8PM"), or undefined for a bad instant. */
function clockInZone(isoInstant: string, zone: ViewerZone): string | undefined {
  const at = new Date(isoInstant);
  if (Number.isNaN(at.getTime())) return undefined;
  const manila = manilaParts(at);
  return manila ? convertManilaTimeToZone(manila.date, manila.time24, CAMPUS_TIME_ZONES[zone])?.time : undefined;
}

/** One event as a row for a viewer in `zone`. Null when the event's Manila date or time is unusable. */
export function toGlobalRow(event: GlobalEventView, zone: ViewerZone, now: Date): GlobalRowView | null {
  const local = convertManilaTimeToZone(event.manilaDate, event.manilaTime24, CAMPUS_TIME_ZONES[zone]);
  if (!local) return null;
  const manilaEnd = event.manilaEndTime24 && formatFavorTimeString(event.manilaEndTime24);
  const scheduledEnd = event.manilaEndTime24
    ? convertManilaTimeToZone(event.manilaDate, event.manilaEndTime24, CAMPUS_TIME_ZONES[zone])?.time
    : undefined;
  return {
    key: eventKey(event.scheduleId, event.manilaDate),
    scheduleId: event.scheduleId,
    manilaDate: event.manilaDate,
    name: event.scheduleName,
    date: local.date,
    time: local.time,
    manilaTime: event.manilaTimeLabel,
    group: serviceGroup(local.date, campusToday(zone, now)),
    runsheetId: event.runsheetId,
    createdBy: event.createdBy,
    youServe: event.youServe,
    youServeRole: event.youServeRole,
    activityCount: event.activityCount,
    endTime: event.plannedEnd ? clockInZone(event.plannedEnd, zone) : undefined,
    scheduledEnd,
    manilaScheduledEnd: manilaEnd || undefined,
    away: zone !== 'MNL',
    categoryName: event.categoryName,
  };
}

/** Today, This week and Later, from the viewer's own calendar. Past events are not listed. */
export function groupGlobalRows(events: readonly GlobalEventView[], zone: ViewerZone, now: Date, query = ''): GlobalGroupView[] {
  const needle = query.trim().toLowerCase();
  const rows = events
    .map((event) => toGlobalRow(event, zone, now))
    .filter((row): row is GlobalRowView => row !== null && row.group !== 'archived')
    .filter((row) => !needle || `${row.name} ${globalRowTitle(row)}`.toLowerCase().includes(needle))
    .sort((a, b) => a.date.localeCompare(b.date) || a.manilaDate.localeCompare(b.manilaDate) || a.name.localeCompare(b.name));
  return (['today', 'week', 'later'] as const)
    .map((key) => ({ key, label: SERVICE_GROUP_LABELS[key], rows: rows.filter((row) => row.group === key) }))
    .filter((group) => group.rows.length > 0);
}

/** "Global Prayer Night · 8PM". */
export const globalRowTitle = (row: Pick<GlobalRowView, 'name' | 'time'>) => `${row.name} · ${row.time}`;

/** "6 activities, ends 6:30PM" once created, "No runsheet yet" before. */
export function globalRowMeta(row: GlobalRowView): string {
  if (row.runsheetId === null) return NO_RUNSHEET_YET;
  if (row.activityCount === undefined) return 'Runsheet created';
  const count = `${row.activityCount} ${row.activityCount === 1 ? 'activity' : 'activities'}`;
  return row.endTime ? `${count}, ends ${formatClock(row.endTime)}` : count;
}

/** "6PM MNL": the Manila reference under a row, for a viewer outside Manila. */
export const manilaClockLine = (row: Pick<GlobalRowView, 'manilaTime'>) => `${row.manilaTime} MNL`;

/** The event list entry in the sheet's Event field: "Global Prayer Night · Wed 20 Jan · 8PM". */
export const eventOption = (row: GlobalRowView) => `${row.name} · ${formatShortDate(row.date)} · ${row.time}`;

const range = (start: string, end?: string) => (end ? `${start} to ${end}` : start);

/** "Wed 20 Jan 2027 · 8PM to 8:30PM BNE" in the viewer's zone (code only outside Manila). */
export function sheetWhen(row: GlobalRowView, zone: ViewerZone): string {
  const year = row.date.slice(0, 4);
  const times = range(row.time, row.scheduledEnd);
  return `${formatShortDate(row.date)} ${year} · ${times}${row.away ? ` ${zone}` : ''}`;
}

/** "6PM to 6:30PM MNL": the Manila reference line in the sheet, for a viewer outside Manila. */
export const sheetManilaLine = (row: GlobalRowView) => `${range(row.manilaTime, row.manilaScheduledEnd)} MNL`;

/** The note when someone else created the runsheet first. */
export function takenNote(createdBy: string | null): { title: string; body: string } {
  return {
    title: `${createdBy ?? 'Someone'} created this runsheet a moment ago.`,
    body: 'Every campus shares the one runsheet. Open it to work on it together.',
  };
}

export const EMPTY_GLOBAL_START = 'empty';
export const globalTemplateValue = (id: number) => `t:${id}`;

/** The server action input for a Start from value, or null when it is not one this sheet offers. */
export function parseGlobalStart(value: string): { kind: 'empty' } | { kind: 'template'; templateId: number } | null {
  if (value === EMPTY_GLOBAL_START) return { kind: 'empty' };
  const m = /^t:(\d+)$/.exec(value);
  const id = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? { kind: 'template', templateId: id } : null;
}

/** Events with no runsheet yet, for the Event field and the New service button. */
export const awaitingRunsheet = <E extends Pick<GlobalEventView, 'runsheetId'>>(events: readonly E[]): E[] => events.filter((e) => e.runsheetId === null);
