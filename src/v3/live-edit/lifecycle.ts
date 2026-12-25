import { extractRunsheetCampus, isGlobalRunsheetTitle, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getRunsheetDateKey, getRunsheetTimeZone, type CampusClock } from '@/lib/runsheetLiveProgress';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { walkRows } from '@/lib/v3/plan/sections';
import type { PlanActivity } from '@/lib/v3/plan/types';

/** Where a service stands by campus-local time (SPEC 13.2). */
export type ServicePhase = 'upcoming' | 'running' | 'past' | 'template';

const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

/** What a runsheet name says about when and where the service runs. */
export interface ServiceSchedule {
  /** YYYY-MM-DD in the runsheet's own campus. Null for a template, which has no date. */
  dateKey: string | null;
  timeZone: string;
  /** "Manila": the campus whose clock decides the phase. */
  campusName: string;
  /** A campus template (its name says so): the header reads "Template · campus". */
  template?: boolean;
  /** A Global runsheet (#286): planned in Manila time, shared by every campus. `campusName` reads "Global". */
  global?: true;
}

/** The campus of a runsheet name, as shown ("Manila"). Runsheets without a marker are Manila's. */
export function campusName(name: string): string {
  const campus = extractRunsheetCampus(name);
  return campus ? CAMPUS_NAMES[campus] : CAMPUS_NAMES.MNL;
}

export function serviceSchedule(name: string): ServiceSchedule {
  const template = isMasterTemplateName(name);
  // A Global title names no campus, so its clock is Manila's, the source zone of Global events.
  const global = !template && isGlobalRunsheetTitle(name);
  return {
    dateKey: template ? null : getRunsheetDateKey(name),
    timeZone: getRunsheetTimeZone(name),
    campusName: global ? 'Global' : campusName(name),
    ...(template ? { template: true } : {}),
    ...(global ? { global: true } : {}),
  };
}

/** Minutes past campus midnight from the first row's planned start to the planned end. */
export interface ServiceWindow {
  start: number;
  end: number;
}

export function serviceWindow(
  activities: ReadonlyArray<Pick<PlanActivity, 'plannedStartMinutes' | 'durationMinutes' | 'section'>>,
  serviceStartMinutes: number,
): ServiceWindow {
  if (activities.length === 0) return { start: serviceStartMinutes, end: serviceStartMinutes };
  return { start: activities[0].plannedStartMinutes, end: walkRows(activities, serviceStartMinutes).plannedEndMinutes };
}

/**
 * Running is from the first activity's planned start to the planned end, on the service's date in
 * its campus (R1: no grace period). Before that it is upcoming, after it, or on an earlier date,
 * past. A template has no date. An empty runsheet has no span, so it is never running.
 */
export function servicePhase(dateKey: string | null, window: ServiceWindow, clock: CampusClock | null): ServicePhase {
  if (!dateKey) return 'template';
  if (!clock) return 'upcoming';
  if (dateKey < clock.dateKey) return 'past';
  if (dateKey > clock.dateKey) return 'upcoming';
  if (clock.minutes < window.start) return 'upcoming';
  return clock.minutes < window.end ? 'running' : 'past';
}

/** The word a phase adds to the header and the picker: "Live", "Ended" or nothing. */
export function phaseWord(phase: ServicePhase): 'Live' | 'Ended' | null {
  if (phase === 'running') return 'Live';
  if (phase === 'past') return 'Ended';
  return null;
}
