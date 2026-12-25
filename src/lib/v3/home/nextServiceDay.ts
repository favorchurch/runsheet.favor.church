/**
 * Home R1: the next service day. Pure; the loader supplies rows that already passed the Services
 * list's access checks (campus, Kids and Grow rules) and plans read through the runsheet's own
 * view-access check.
 */
import { RUNSHEET_CAMPUS_CODES } from '@/lib/runsheetCampus';
import { RUNSHEET_KIND_LABELS } from '@/lib/runsheetKind';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import { roundToMinute } from '@/lib/v3/plan/duration';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import type { ServiceRow } from '@/lib/v3/services/serviceList';

/** One cue of a card's rundown, in the runsheet's own order. */
export interface HomeCue {
  id: number;
  title: string;
  /** "9:05"; null when the runsheet has no start time of its own, so no time is made up. */
  time: string | null;
}

/** A card's rundown: the cues, a runsheet with none yet, or a read that failed. */
export type HomeRundown = { state: 'ready'; cues: HomeCue[] } | { state: 'empty' } | { state: 'error' };

export interface HomeServiceCard {
  id: number;
  /** "10 AM"; the service name when the runsheet has no time. */
  heading: string;
  /** "Crowne · Sunday service". */
  meta: string;
  /** Null: not serving. A string: rostered on this exact service, with the role(s) when known. */
  serving: { role: string } | null;
  rundown: HomeRundown;
  /** The existing full runsheet route. */
  href: string;
}

export type HomeDay =
  | {
      state: 'ready';
      date: string;
      heading: string;
      meta: string[];
      cards: HomeServiceCard[];
    }
  | { state: 'none'; campusName: string }
  | { state: 'error'; campusName: string };

const CAMPUS_PREFIX = new RegExp(`^(?:${RUNSHEET_CAMPUS_CODES.join('|')})\\b\\s*`, 'i');

function sortKey(row: ServiceRow): string {
  return parseTimeToSortSignature(row.time) || '99:99:99';
}

/**
 * The earliest dated service day on or after the campus-local `today`, with every visible service on
 * it in time order (then name, then id). Undated runsheets are never a service day. Null when nothing
 * is upcoming.
 */
export function nextServiceDay(rows: ServiceRow[], today: string): { date: string; rows: ServiceRow[] } | null {
  const upcoming = rows.filter((row): row is ServiceRow & { date: string } => row.date !== null && row.date >= today);
  if (upcoming.length === 0) return null;
  const date = upcoming.reduce((min, row) => (row.date < min ? row.date : min), upcoming[0].date);
  const day = upcoming
    .filter((row) => row.date === date)
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.name.localeCompare(b.name) || a.id - b.id);
  return { date, rows: day };
}

/** "Sunday, Dec 20" for a `YYYY-MM-DD` calendar date (no time zone shift). */
export function serviceDayHeading(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "10:00 AM" to house style "10AM"; "11:30 AM" to "11:30AM". Empty when there is no clock. */
export function serviceTimeLabel(time: string): string {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)\s*$/i.exec(time || '');
  if (!m) return '';
  const minutes = m[2] && m[2] !== '00' ? `:${m[2]}` : '';
  return `${Number(m[1])}${minutes}${m[3].toUpperCase()}`;
}

/** "MNL Crowne" to "Crowne". */
export function venueName(row: Pick<ServiceRow, 'name' | 'title'>): string {
  const name = (row.name || row.title).trim();
  return name.replace(CAMPUS_PREFIX, '').trim() || name;
}

function kindLabel(row: Pick<ServiceRow, 'kind'>): string | null {
  if (row.kind === 'other') return null;
  return row.kind === 'sunday' ? 'Sunday service' : RUNSHEET_KIND_LABELS[row.kind];
}

/** The venue with its campus code ("BNE Kingsway"), or the bare code when the venue is the code. */
export function campusVenue(row: ServiceRow): string {
  const venue = venueName(row);
  if (!row.campus || venue.toUpperCase() === row.campus) return venue;
  return `${row.campus} ${venue}`;
}

/**
 * "Crowne · Sunday service". The venue is left out when it is already the card's heading (no service
 * time), and the campus code stays on it when the day spans campuses, so cards can be told apart.
 */
export function cardMeta(row: ServiceRow, opts: { headingIsVenue?: boolean; multiCampus?: boolean } = {}): string {
  const venue = opts.headingIsVenue ? '' : opts.multiCampus ? campusVenue(row) : venueName(row);
  return [venue, kindLabel(row)].filter(Boolean).join(' · ');
}

/** Day line under the date: campus, the venue when every service shares one, and the count. */
export function dayMeta(campusName: string, rows: ServiceRow[]): string[] {
  const venues = [...new Set(rows.map(venueName))];
  const count = `${rows.length} ${rows.length === 1 ? 'service' : 'services'}`;
  return [campusName, venues.length === 1 ? venues[0] : '', count].filter(Boolean);
}

/** The first time a runsheet title carries in its last `//` segment, as `10AM` or `11:30AM`. */
const TITLE_TIME = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i;

/**
 * Whether the runsheet has a start of its own: one stored on it, or the service time in its title
 * (the plan view starts an hour before it). Without either the plan falls back to a default clock,
 * which Home must not show as a real time.
 */
export function hasOwnStart(details: { startTime?: string | null; name: string }): boolean {
  // The plan reads a stored start only when it holds a clock; text like "TBD" falls back to the
  // default clock, which must not show as a real time.
  if (details.startTime?.trim()) return /\d/.test(details.startTime);
  const last = details.name.split('//').pop()?.trim() ?? '';
  return TITLE_TIME.test(last);
}

/** Minutes past midnight to "9:05" (12-hour, no meridiem, as the reference shows). */
export function cueTimeLabel(minutes: number): string {
  const day = ((roundToMinute(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(day / 60);
  return `${h % 12 || 12}:${String(day % 60).padStart(2, '0')}`;
}

/**
 * Every cue the viewer may see, in the plan's order (the plan model already sorts rows, drops roster
 * rows and restricted columns). Section headings are not cues. Times only when the runsheet has a start of its own.
 */
export function compactRundown(activities: PlanActivity[], ownStart: boolean): HomeRundown {
  const cues = activities.filter((a) => !a.section);
  if (cues.length === 0) return { state: 'empty' };
  return {
    state: 'ready',
    cues: cues.map((a) => ({
      id: a.id,
      title: a.titleText.trim() || 'Untitled',
      time: ownStart ? cueTimeLabel(a.plannedStartMinutes) : null,
    })),
  };
}

/**
 * Whether the person serves on this exact service, and as what. Their roster's roles for this
 * runsheet win (declined ones do not count). Without a roster, the Services list's own flag still
 * says they serve, without a role. Nothing about anyone else's assignment is read.
 */
export function servingOn(row: ServiceRow, assignments: MyAssignment[] | null): { role: string } | null {
  if (assignments) {
    const mine = assignments.filter((a) => a.runsheet?.channelId === row.id);
    const active = mine.filter((a) => a.status !== 'declined');
    if (active.length)
      return {
        role: [...new Set(active.map((a) => a.role.trim()).filter(Boolean))].join(', '),
      };
    // Declined everything on this service: not serving, whatever the list's flag says.
    if (mine.length) return null;
  }
  return row.flags.youServe ? { role: '' } : null;
}
