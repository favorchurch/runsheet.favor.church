/**
 * Per-channel runsheet access: blanket campus rules first, then Grow Course rules, then rostered-only matching (lib/rosterAccess).
 */
import type { AuthRolesMap } from '@/types/AuthUser';
import { ALL_CAMPUSES, canAccessRunsheetChannel, scopeCampusCodes, type RunsheetCampusCode } from './runsheetCampus';
import { growOccurrenceKey, matchGrowRunsheet, type GrowSchedule } from './growRunsheets';
import { GROW_EDITOR_ROLE, GROW_VIEWER_ROLE, ROSTERED_VIEWER_ROLE } from './permissions';
import { ROCK_CAMPUS_CODES, channelRosterKey } from './rosterAccess';
import { getRunsheetKind, isGrowRunsheetTitle } from './runsheetKind';

export type ChannelAccessSession = {
  rolesMap?: AuthRolesMap;
  contact?: { campusId?: number | null };
  access?: {
    campusIds?: number[];
    runsheetCampuses?: string[];
    runsheetEditCampuses?: string[];
    teamRunsheetCampuses?: string[];
    kidsTeamCampuses?: string[];
    growTeamCampuses?: string[];
    staffHomeCampus?: string;
  };
} | null | undefined;

const has = (s: ChannelAccessSession, role: string) => Boolean(s?.rolesMap?.[role]?.length);

/** The resolver's staff home campus claim, only when it names a runsheet campus. */
function staffHomeCampus(session: ChannelAccessSession): RunsheetCampusCode | null {
  const claim = session?.access?.staffHomeCampus;
  return Object.values(ROCK_CAMPUS_CODES).find((code) => code === claim) ?? null;
}

/**
 * Resolve the user's home campus from trusted Rock identity claims:
 * primary contact.campusId first, then a single campusIds entry.
 * Unknown, ambiguous (multiple distinct campusIds), or absent claims yield null.
 * Never reads runsheetCampuses to grant or infer a home campus.
 *
 * Staff whose primary campus is unset or not a runsheet campus (the Global
 * data campus) fall back to their single Org Chart staff campus, set by the
 * resolver as `access.staffHomeCampus`. A known primary campus always wins.
 */
export function runsheetHomeCampus(session: ChannelAccessSession): RunsheetCampusCode | null {
  const primaryCampus = session?.contact?.campusId;
  if (primaryCampus !== undefined) {
    const primary = primaryCampus === null ? null : ROCK_CAMPUS_CODES[primaryCampus] ?? null;
    return primary ?? staffHomeCampus(session);
  }

  const campusIds = session?.access?.campusIds;
  if (campusIds?.length) {
    const codes = [...new Set(campusIds.map((id) => ROCK_CAMPUS_CODES[id]))];
    return codes.length === 1 && codes[0] ? codes[0] : null;
  }

  return null;
}

/**
 * Resolve the *identity* campus separately from granted roles. A cross-campus
 * roster or Ministry Team membership must not expand this boundary. The primary
 * Rock person's campus wins; an unknown primary campus fails closed. The
 * single-campus fallbacks support older sessions / scoped test fixtures, but
 * never infer home campus from several conflicting campus claims.
 */
export function runsheetIdentityCampusScope(session: ChannelAccessSession): string[] {
  if (session?.access?.runsheetCampuses?.includes(ALL_CAMPUSES)) return [ALL_CAMPUSES];

  if (session?.contact?.campusId !== undefined || session?.access?.campusIds?.length) {
    const home = runsheetHomeCampus(session);
    return home ? [home] : [];
  }

  const scoped = scopeCampusCodes(session?.access?.runsheetCampuses);
  return scoped.length === 1 ? scoped : [];
}

/**
 * Authoritative view scope: identity campus first, then any role's view scope.
 * Roster-only and Grow roles are separately checked against this same boundary.
 */
export function runsheetViewCampusScope(session: ChannelAccessSession): string[] {
  const scope = session?.access?.runsheetCampuses || [];
  if (scope.includes(ALL_CAMPUSES)) return [ALL_CAMPUSES];
  const home = runsheetIdentityCampusScope(session);
  return home.length === 1 && scope.includes(home[0]) ? home : [];
}

/** Campuses the session may edit. Missing explicit edit scope fails closed. */
export function runsheetEditCampuses(session: ChannelAccessSession): string[] {
  const edits = session?.access?.runsheetEditCampuses || [];
  // Global view alone never grants edits, but may explicitly edit one campus.
  if (session?.access?.runsheetCampuses?.includes(ALL_CAMPUSES)) return edits;
  const home = runsheetIdentityCampusScope(session);
  return home.length === 1 && edits.includes(home[0]) ? home : [];
}

/** Kids and Grow runsheets are team-only; every other kind is open to the whole campus. */
function isTeamOnlyKind(channelName: string): boolean {
  const kind = getRunsheetKind(channelName);
  return kind === 'kids' || kind === 'grow';
}

/**
 * Whether the session is on the team side of a Kids or Grow runsheet's campus:
 * a global edit group, staff, pastor, team leader, department head or Events
 * Team member, or a member of that campus's own team: the Kids Ministry Team
 * for Kids, the Grow Team for Grow. Claims missing from an older session count
 * as none.
 */
function isTeamForChannel(session: ChannelAccessSession, channelName: string): boolean {
  if (canAccessRunsheetChannel(session?.access?.teamRunsheetCampuses, channelName)) return true;
  const kind = getRunsheetKind(channelName);
  if (kind === 'kids') return canAccessRunsheetChannel(session?.access?.kidsTeamCampuses, channelName);
  return kind === 'grow' && canAccessRunsheetChannel(session?.access?.growTeamCampuses, channelName);
}

export function canViewRunsheetChannel(
  session: ChannelAccessSession,
  channelName: string,
  growSchedules: GrowSchedule[],
): boolean {
  // A roster, Grow assignment or secondary campus role cannot cross home campus.
  if (!canAccessRunsheetChannel(runsheetIdentityCampusScope(session), channelName)) return false;

  // Kids and Grow add a team check on top of the campus rule; a plain
  // Ministry Team member of another team is refused them.
  if ((has(session, 'editor') || has(session, 'viewer')) &&
      canAccessRunsheetChannel(runsheetViewCampusScope(session), channelName) &&
      (!isTeamOnlyKind(channelName) || isTeamForChannel(session, channelName))) {
    return true;
  }

  const match = matchGrowRunsheet(channelName, growSchedules);
  if (match) {
    if (has(session, GROW_EDITOR_ROLE)) return true;
    return (session?.rolesMap?.[GROW_VIEWER_ROLE] || []).includes(growOccurrenceKey(match.scheduleId, match.date));
  }
  // A Grow-looking title that matches no known schedule fails closed.
  if (getRunsheetKind(channelName) === 'grow') return false;

  const key = channelRosterKey(channelName);
  return key !== null && (session?.rolesMap?.[ROSTERED_VIEWER_ROLE] || []).includes(key);
}

export function canEditRunsheetChannel(
  session: ChannelAccessSession,
  channelName: string,
  growSchedules: GrowSchedule[],
): boolean {
  if (!canAccessRunsheetChannel(runsheetIdentityCampusScope(session), channelName)) return false;
  // An explicit edit scope is required; view rights alone never imply edits.
  const canEdit =
    (has(session, 'editor') && canAccessRunsheetChannel(runsheetEditCampuses(session), channelName)) ||
    (has(session, GROW_EDITOR_ROLE) && matchGrowRunsheet(channelName, growSchedules) !== null);
  // Kids and Grow edits never reach past who can view them.
  return canEdit && (!isTeamOnlyKind(channelName) || canViewRunsheetChannel(session, channelName, growSchedules));
}

/**
 * Client-side hint for whether the open runsheet is editable, so a user who
 * edits one campus but only views another does not get edit controls there.
 * The server's `assertRunsheetEditAccess` remains the authority (it matches
 * Grow titles against live schedules; here a Grow-looking title suffices).
 */
export function canEditRunsheetTitle(session: ChannelAccessSession, channelName: string): boolean {
  if (!canAccessRunsheetChannel(runsheetIdentityCampusScope(session), channelName)) return false;
  if (
    has(session, 'editor') &&
    canAccessRunsheetChannel(runsheetEditCampuses(session), channelName) &&
    (!isTeamOnlyKind(channelName) || canViewRunsheetChannel(session, channelName, []))
  ) {
    return true;
  }
  return has(session, GROW_EDITOR_ROLE) && isGrowRunsheetTitle(channelName);
}
