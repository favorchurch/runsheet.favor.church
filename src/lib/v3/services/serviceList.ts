/**
 * The Services list: which group a runsheet sits in, its row flags, and the
 * search, type and campus filters. Pure; the server action supplies runsheets
 * that already passed the access checks.
 */
import { GROW_VIEWER_ROLE, ROSTERED_VIEWER_ROLE } from '@/lib/permissions';
import { extractRunsheetCampus, isGlobalRunsheetTitle, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ChannelAccessSession } from '@/lib/runsheetChannelAccess';
import { channelRosterKey } from '@/lib/rosterAccess';
import { growOccurrenceKey, matchGrowRunsheet, type GrowSchedule } from '@/lib/growRunsheets';
import { extractChannelTime, extractChannelTitleDisplay, parseTimeToSortSignature } from '@/lib/runsheetDate';
import { getRunsheetDateKey } from '@/lib/runsheetLiveProgress';
import { getRunsheetKind, type RunsheetKind } from '@/lib/runsheetKind';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { addDays } from '@/lib/v3/schedule/scheduleRule';
import { CAMPUS_TIME_ZONES, campusToday } from '@/lib/v3/schedule/campusTime';
import { convertManilaTimeToZone, formatFavorTimeString } from '@/lib/v3/global/time';
import { normalizeEventId } from '@/lib/v3/services/eventCards';

export type ServiceGroupKey = 'today' | 'week' | 'later' | 'archived';

export const SERVICE_GROUP_ORDER: readonly ServiceGroupKey[] = ['today', 'week', 'later', 'archived'];

export const SERVICE_GROUP_LABELS: Record<ServiceGroupKey, string> = {
  today: 'Today',
  week: 'This week',
  later: 'Later',
  archived: 'Archived',
};

export interface ServiceFlags {
  /** The signed-in person is rostered on this service. */
  youServe: boolean;
  /** Unseen changes; filled from the caller's seen markers. */
  changed: boolean;
  /** Planners only: a key role row on the runsheet is empty. */
  keyRolesUnfilled: boolean;
  /** Campus Kids and Grow runsheets are shown only to their teams; the row says so. A Global one is for every campus. */
  teamOnly: 'Kids' | 'Grow' | null;
}

/** A runsheet that may be an event's own from before it was moved in Rock. */
export interface EarlierRunsheet {
  id: number;
  /** As its title has them: YYYY-MM-DD and, say, "7PM". */
  date: string;
  time: string;
}

export interface ServiceRow {
  id: number;
  /** The Rock channel name. */
  title: string;
  /** The part before the date, e.g. "MNL Crowne". */
  name: string;
  campus: RunsheetCampusCode | null;
  kind: RunsheetKind;
  /** YYYY-MM-DD, null for an undated runsheet. */
  date: string | null;
  time: string;
  group: ServiceGroupKey;
  canEdit: boolean;
  flags: ServiceFlags;
  /**
   * The ContentChannel ForeignGuid the special-event create path writes: runsheets of one event
   * share it. Null or absent for every other runsheet (and for a cached list read before it was
   * stored), which is then never grouped.
   */
  eventId?: string | null;
  /**
   * Set only on a Global runsheet, which every campus lists. Its row's `date` and `time` are on
   * `campus`'s clock; these are Manila's, where the event is planned.
   */
  global?: { campus: RunsheetCampusCode; manilaDate: string | null; manilaTime: string };
  /**
   * Set only on an event that has no runsheet yet: what names it. Its `id` is then no runsheet's, so
   * nothing may open or read it.
   */
  awaiting?: (
    | { kind: 'global'; scheduleId: number; manilaDate: string; manilaTime24: string }
    | { kind: 'campus'; scheduleId: number; type: ServiceType; /** Rock has no start time for it. */ noTime?: true }
  ) & {
    /** For a person who may start it: runsheets of its name on a date or time Rock no longer has, nearest first. */
    earlier?: EarlierRunsheet[];
  };
  /** Set when the service runs now and its date is over on some campus's clock: it stays under Today on each. */
  runsPastMidnight?: true;
  /** Set with it where the row's own date is before today, so that the row names its day, not "Today". */
  fromYesterday?: true;
}

export interface ServiceGroup {
  key: ServiceGroupKey;
  label: string;
  services: ServiceRow[];
}

export interface ServiceFilter {
  campus?: RunsheetCampusCode | null;
  type?: RunsheetKind | null;
  query?: string | null;
}

/**
 * Today, This week (the rest of the Sunday-to-Saturday week), Later, or
 * Archived (before today). An undated runsheet is never past, so it sits
 * in Later.
 */
export function serviceGroup(date: string | null, today: string): ServiceGroupKey {
  if (!date) return 'later';
  if (date < today) return 'archived';
  if (date === today) return 'today';
  const saturday = addDays(today, 6 - new Date(`${today}T00:00:00Z`).getUTCDay());
  return date <= saturday ? 'week' : 'later';
}

function youServe(session: ChannelAccessSession, title: string, growSchedules: GrowSchedule[]): boolean {
  const grow = matchGrowRunsheet(title, growSchedules);
  if (grow) {
    return (session?.rolesMap?.[GROW_VIEWER_ROLE] || []).includes(growOccurrenceKey(grow.scheduleId, grow.date));
  }
  const key = channelRosterKey(title);
  return key !== null && (session?.rolesMap?.[ROSTERED_VIEWER_ROLE] || []).includes(key);
}

/**
 * A Global title carries Manila's date and time: the same moment on `campus`'s clock. A title with
 * no date or no time is left as it reads.
 */
function globalClock(title: string, campus: RunsheetCampusCode) {
  const manilaDate = getRunsheetDateKey(title);
  const raw = extractChannelTime(title);
  const time24 = parseTimeToSortSignature(raw);
  const local = manilaDate && time24 ? convertManilaTimeToZone(manilaDate, time24, CAMPUS_TIME_ZONES[campus]) : null;
  return {
    date: local?.date ?? manilaDate,
    time: local?.time ?? raw,
    global: { campus, manilaDate, manilaTime: formatFavorTimeString(raw) ?? raw },
  };
}

export function buildServiceRow(input: {
  id: number;
  title: string;
  canEdit: boolean;
  session: ChannelAccessSession;
  growSchedules: GrowSchedule[];
  now: Date;
  eventId?: string | null;
  /** The campus whose clock a Global runsheet is shown on; Manila's when not given. */
  clockCampus?: RunsheetCampusCode | null;
}): ServiceRow {
  const { title } = input;
  const campus = extractRunsheetCampus(title);
  const kind = getRunsheetKind(title);
  const shared = isGlobalRunsheetTitle(title) ? globalClock(title, input.clockCampus ?? 'MNL') : null;
  const date = shared ? shared.date : getRunsheetDateKey(title);
  // Each runsheet's day is read on its own campus's clock, a Global one on the clock it is shown on.
  const today = campusToday(campus ?? shared?.global.campus ?? 'MNL', input.now);
  return {
    id: input.id,
    title,
    name: extractChannelTitleDisplay(title),
    campus,
    kind,
    date,
    time: shared ? shared.time : extractChannelTime(title),
    group: serviceGroup(date, today),
    ...(shared ? { global: shared.global } : {}),
    canEdit: input.canEdit,
    eventId: normalizeEventId(input.eventId),
    flags: {
      youServe: youServe(input.session, title, input.growSchedules),
      changed: false,
      keyRolesUnfilled: false,
      teamOnly: shared ? null : kind === 'kids' ? 'Kids' : kind === 'grow' ? 'Grow' : null,
    },
  };
}

/** A Global row's date and time on `campus`'s clock; any other row's as they are. */
export function rowOnClock(row: Pick<ServiceRow, 'date' | 'time' | 'global'>, campus: RunsheetCampusCode): { date: string | null; time: string } {
  if (!row.global) return { date: row.date, time: row.time };
  const { manilaDate, manilaTime } = row.global;
  const time24 = parseTimeToSortSignature(manilaTime);
  const local = manilaDate && time24 ? convertManilaTimeToZone(manilaDate, time24, CAMPUS_TIME_ZONES[campus]) : null;
  return { date: local?.date ?? manilaDate, time: local?.time ?? manilaTime };
}

export function matchesServiceFilter(row: ServiceRow, filter: ServiceFilter): boolean {
  // A Global runsheet names no campus and belongs to every one.
  if (filter.campus && row.campus !== filter.campus && !row.global) return false;
  if (filter.type && row.kind !== filter.type) return false;
  const query = filter.query?.trim().toLowerCase();
  return !query || `${row.title} ${row.time}`.toLowerCase().includes(query);
}

const sortKey = (row: ServiceRow) =>
  `${row.date ?? '9999-99-99'}_${parseTimeToSortSignature(row.time) || '99:99:99'}_${row.name.toLowerCase()}`;

/** Non-empty groups in display order; Archived runs newest first, the rest soonest first. */
export function groupServices(rows: ServiceRow[]): ServiceGroup[] {
  return SERVICE_GROUP_ORDER.map((key) => {
    const services = rows
      .filter((row) => row.group === key)
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.id - b.id);
    if (key === 'archived') services.reverse();
    return { key, label: SERVICE_GROUP_LABELS[key], services };
  }).filter((group) => group.services.length > 0);
}
