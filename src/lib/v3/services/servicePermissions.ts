/**
 * Who may plan which kind of service, and who may add a Rock schedule (F3).
 * Pure checks over the resolved session; server actions call them before any
 * Rock write and the UI uses the same answers to decide what to render.
 */
import { GROW_EDITOR_ROLE, hasFullEditorRole } from '@/lib/permissions';
import { ALL_CAMPUSES, RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  runsheetEditCampuses,
  runsheetIdentityCampusScope,
  type ChannelAccessSession,
} from '@/lib/runsheetChannelAccess';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';

const inScope = (scope: string[], campus: RunsheetCampusCode) =>
  scope.includes(ALL_CAMPUSES) || scope.includes(campus);

/** A runsheet editor for this campus: the full editor role plus explicit edit scope there. */
export function isCampusPlanner(session: ChannelAccessSession, campus: RunsheetCampusCode): boolean {
  return (
    hasFullEditorRole(session) &&
    inScope(runsheetIdentityCampusScope(session), campus) &&
    inScope(runsheetEditCampuses(session), campus)
  );
}

/** Grow runsheets are Manila's: a Grow editor or a Manila planner whose identity campus is Manila. */
function canPlanGrow(session: ChannelAccessSession, campus: RunsheetCampusCode): boolean {
  if (campus !== 'MNL') return false;
  const growEditor = Boolean(session?.rolesMap?.[GROW_EDITOR_ROLE]?.length);
  return (growEditor && inScope(runsheetIdentityCampusScope(session), 'MNL')) || isCampusPlanner(session, 'MNL');
}

/**
 * The New service "Type" options for a campus. A Grow editor who is not a
 * campus planner sees only Grow (F5).
 */
export function creatableServiceTypes(session: ChannelAccessSession, campus: RunsheetCampusCode): ServiceType[] {
  const types: ServiceType[] = isCampusPlanner(session, campus) ? ['sunday', 'youth', 'kids', 'events'] : [];
  if (canPlanGrow(session, campus)) types.push('grow');
  return types;
}

/** Campuses the session can create at least one kind of service in. */
export function plannerCampuses(session: ChannelAccessSession): RunsheetCampusCode[] {
  return RUNSHEET_CAMPUS_CODES.filter((campus) => creatableServiceTypes(session, campus).length > 0);
}

/**
 * Whether "New schedule" is offered (F3): runsheet editors for that campus
 * only. Grow schedules stay in Rock, so never for Grow.
 */
export function canAddSchedules(
  session: ChannelAccessSession,
  campus: RunsheetCampusCode,
  type?: ServiceType,
): boolean {
  return type !== 'grow' && isCampusPlanner(session, campus);
}
