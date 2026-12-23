/**
 * Links into RSVP's team check-in (runsheet#455). The contract both apps share: a plain https link
 * that carries only campus, date (campus-local YYYY-MM-DD), time (HH:MM) and type. No name, person id
 * or token. Pure.
 */
import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { extractChannelTime, parseTimeToSortSignature } from '@/lib/runsheetDate';
import { getRunsheetKind, type RunsheetKind } from '@/lib/runsheetKind';
import { getRunsheetDateKey } from '@/lib/runsheetLiveProgress';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import type { GridOccurrence } from '@/lib/v3/roster/leader/leaderTypes';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import { campusToday } from '@/lib/v3/schedule/campusTime';

/** Live check-in. Only the production deployment links here (./flag decides). */
export const RSVP_LIVE_TEAM_URL = 'https://rsvp.favor.church/team';
export const RSVP_PREVIEW_TEAM_URL = 'https://preview.rsvp.favor.church/team';

/** What a screen needs to build a link: RSVP's team address and the moment "today" is judged against. */
export interface RsvpLink {
  teamUrl: string;
  now: Date;
}

export interface RsvpService {
  campus: RunsheetCampusCode;
  date?: string;
  time?: string | null;
  type?: RunsheetKind | null;
}

export function rsvpTeamHref(teamUrl: string, { campus, date, time, type }: RsvpService): string {
  const query = new URLSearchParams({ campus });
  if (date) query.set('date', date);
  if (time) query.set('time', time);
  if (type) query.set('type', type);
  return `${teamUrl}?${query}`;
}

/** "9AM" or "17:30" as HH:MM. A bare "AM" or "PM", or anything else that is not a clock time, is null. */
export function clockTime(value: string | null | undefined): string | null {
  if (!value || !/\d/.test(value)) return null;
  return /^([01]\d|2[0-3]):[0-5]\d/.exec(parseTimeToSortSignature(value))?.[0] ?? null;
}

/** What a runsheet name says about its service. Null for a template, a Global or undated runsheet, or no single campus. */
export function runsheetService(name: string) {
  if (isMasterTemplateName(name)) return null;
  // A Global title names no campus, so it stops here too.
  const campus = extractRunsheetCampus(name);
  const date = getRunsheetDateKey(name);
  if (!campus || !date) return null;
  return { campus, date, time: clockTime(extractChannelTime(name)), type: getRunsheetKind(name) };
}

/** The service page's link: today and later on the runsheet's own campus clock. */
export function runsheetRsvpHref(name: string, { teamUrl, now }: RsvpLink): string | null {
  const service = runsheetService(name);
  return service && service.date >= campusToday(service.campus, now) ? rsvpTeamHref(teamUrl, service) : null;
}

/** A Rock schedule name read the way a runsheet title of that date would be. */
const scheduleKind = (service: string, date: string) => getRunsheetKind(`${service} // ${date}`);

/**
 * The Team grid's link: it belongs to the first service day from today on the team's campus clock.
 * The time is carried only when that day has one service.
 */
export function teamDayRsvpLink(
  occurrences: readonly GridOccurrence[],
  campus: RunsheetCampusCode,
  { teamUrl, now }: RsvpLink,
): { date: string; href: string } | null {
  const today = campusToday(campus, now);
  const date = occurrences.map((o) => o.date).filter((d) => d >= today).sort()[0];
  if (!date) return null;
  const day = occurrences.filter((o) => o.date === date);
  const types = new Set(day.map((o) => scheduleKind(o.service, date)));
  return {
    date,
    href: rsvpTeamHref(teamUrl, {
      campus,
      date,
      time: day.length === 1 ? clockTime(day[0].startTime) : null,
      type: types.size === 1 ? [...types][0] : null,
    }),
  };
}

/** My roster's link: the service when exactly one of today's assignments is on screen, otherwise only the campus. */
export function myRosterRsvpHref(shown: readonly MyAssignment[], campus: RunsheetCampusCode, { teamUrl, now }: RsvpLink): string {
  const today = shown.filter((a) => a.date === campusToday(a.campus ?? campus, now));
  const [only] = today;
  if (today.length !== 1 || !only.campus) return rsvpTeamHref(teamUrl, { campus });
  return rsvpTeamHref(teamUrl, {
    campus: only.campus,
    date: only.date,
    time: clockTime(only.startTime),
    // The matched runsheet's title is what tells a Kids service from the main one.
    type: only.runsheet ? getRunsheetKind(only.runsheet.title) : scheduleKind(only.service, only.date),
  });
}
