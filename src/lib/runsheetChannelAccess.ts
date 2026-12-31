/**
 * Per-channel runsheet access: blanket campus rules first, then Grow Course rules, then rostered-only matching (lib/rosterAccess).
 */
import type { AuthRolesMap } from '@/types/AuthUser';
import {
  ALL_CAMPUSES,
  canAccessRunsheetChannel,
  isGlobalRunsheetTitle,
  scopeCampusCodes,
  type RunsheetCampusCode,
} from './runsheetCampus';
import { growOccurrenceKey, matchGrowRunsheet, type GrowSchedule } from './growRunsheets';
import { GROW_EDITOR_ROLE, GROW_VIEWER_ROLE, ROSTERED_VIEWER_ROLE } from './permissions';
import {
  ROCK_CAMPUS_CODES,
  channelRosterKey,
  parseGlobalRosterKey,
} from './rosterAccess';
import { GLOBAL_STAFF_GROUP_ID } from './runsheetAccessPolicy';
import { getRunsheetKind, isGrowRunsheetTitle } from './runsheetKind';
import { globalRunsheetGuid, matchGlobalRunsheetTitle } from './v3/global/identity';
import type { GlobalSchedule } from './v3/global/types';
import { isTemplateChannelName } from './v3/templates/model';

export type ChannelAccessSession = {
  rolesMap?: AuthRolesMap;
  contact?: { campusId?: number | null };
  rosterLookupFailed?: boolean;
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

export interface GlobalChannelMatchContext {
  channelGuid?: string | null;
  scheduleId?: number | null;
  date?: string | null;
  globalSchedules?: readonly Pick<GlobalSchedule, 'id' | 'name'>[];
}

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

/**
 * Anyone with runsheet edit on at least one campus (including ALL edit) may
 * create and edit Global runsheets. Grow-only editors and view-only roles cannot.
 */
export function canEditGlobalRunsheet(session: ChannelAccessSession): boolean {
  return has(session, 'editor') && runsheetEditCampuses(session).length > 0;
}

/** True when the session explicitly carries Rock group 46 (Global Staff). */
export function hasGlobalStaffGroup(session: ChannelAccessSession): boolean {
  const id = String(GLOBAL_STAFF_GROUP_ID);
  return Boolean(session?.rolesMap?.editor?.includes(id) || session?.rolesMap?.viewer?.includes(id));
}

/** Parsed `global:<scheduleId>:<YYYY-MM-DD>` roster keys on the session. */
export function globalRosteredOccurrences(session: ChannelAccessSession): Array<{ scheduleId: number; date: string }> {
  if (session?.rosterLookupFailed) return [];
  const raw = session?.rolesMap?.[ROSTERED_VIEWER_ROLE] || [];
  const out: Array<{ scheduleId: number; date: string }> = [];
  for (const key of raw) {
    const parsed = parseGlobalRosterKey(key);
    if (parsed) out.push(parsed);
  }
  return out;
}

/** True when the session has blanket Global view (editor on >=1 campus, Group 46, or ALL-tier holder). */
export function hasBlanketGlobalView(session: ChannelAccessSession): boolean {
  if (canEditGlobalRunsheet(session)) return true;
  if (hasGlobalStaffGroup(session)) return true;
  return (
    (has(session, 'editor') || has(session, 'viewer')) &&
    Boolean(session?.access?.runsheetCampuses?.includes(ALL_CAMPUSES))
  );
}

/**
 * A viewer or editor of their own campus's services. A rostered-only or Grow-only person holds
 * neither role, whatever their campus scope says.
 */
function viewsCampusServices(session: ChannelAccessSession): boolean {
  return (has(session, 'editor') || has(session, 'viewer')) && runsheetViewCampusScope(session).length > 0;
}

/**
 * View access for a Global runsheet:
 * - Anyone who can edit Global runsheets (runsheet edit on >=1 campus or ALL edit)
 * - Group 46 Global Staff and existing ALL-tier holders
 * - Anyone who may see their own campus's services (viewing only; no Global menu entry, so this
 *   stands beside hasBlanketGlobalView and not inside it)
 * - A volunteer rostered on that exact Global schedule and Manila date (viewing only that runsheet)
 * Everyone else is denied; a roster lookup failure denies rostered-only access.
 */
export function canViewGlobalRunsheet(
  session: ChannelAccessSession,
  channelName?: string,
  context?: GlobalChannelMatchContext,
): boolean {
  if (hasBlanketGlobalView(session) || viewsCampusServices(session)) return true;

  const rostered = globalRosteredOccurrences(session);
  if (rostered.length === 0) return false;

  if (context?.scheduleId != null && context?.date) {
    return rostered.some((occ) => occ.scheduleId === context.scheduleId && occ.date === context.date);
  }

  if (context?.channelGuid) {
    const targetGuid = context.channelGuid.trim().toLowerCase();
    for (const occ of rostered) {
      try {
        if (globalRunsheetGuid(occ.scheduleId, occ.date).toLowerCase() === targetGuid) return true;
      } catch {
        // Ignore malformed key
      }
    }
  }

  if (channelName && context?.globalSchedules?.length) {
    const match = matchGlobalRunsheetTitle(channelName, context.globalSchedules);
    if (match) {
      return rostered.some((occ) => occ.scheduleId === match.scheduleId && occ.date === match.date);
    }
  }

  return false;
}

/** True when the session may see a specific Global `(scheduleId, manilaDate)` occurrence. */
export function canViewGlobalOccurrence(
  session: ChannelAccessSession,
  scheduleId: number,
  manilaDate: string,
): boolean {
  return canViewGlobalRunsheet(session, undefined, { scheduleId, date: manilaDate });
}

/**
 * Rock's fixed Guid of each "Grow class night" template. The Guid stays when the template is renamed, and a copy or
 * another channel with the same name has another one. Only MNL has the template: another campus's is added here.
 */
export const GROW_CLASS_NIGHT_TEMPLATE_GUIDS: readonly string[] = [
  '68aba0b3-2137-4fb3-9801-d2124b685c7e', // MNL
];

function isGrowClassNightTemplate(channelName: string, channelGuid: string | null | undefined): boolean {
  return isTemplateChannelName(channelName) && GROW_CLASS_NIGHT_TEMPLATE_GUIDS.includes((channelGuid ?? '').trim().toLowerCase());
}

export function canViewRunsheetChannel(
  session: ChannelAccessSession,
  channelName: string,
  growSchedules: GrowSchedule[],
  context?: GlobalChannelMatchContext,
): boolean {
  if (isGlobalRunsheetTitle(channelName)) {
    return canViewGlobalRunsheet(session, channelName, context);
  }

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
  // The one template a Grow editor may see and start from, at their own campus. Every other template,
  // the campus master included, stays closed to them, and this never lets them edit it.
  if (has(session, GROW_EDITOR_ROLE) && isGrowClassNightTemplate(channelName, context?.channelGuid)) return true;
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
  if (isGlobalRunsheetTitle(channelName)) {
    return canEditGlobalRunsheet(session);
  }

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
  if (isGlobalRunsheetTitle(channelName)) {
    return canEditGlobalRunsheet(session);
  }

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
