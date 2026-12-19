'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { sessionOrSignedOut } from '@/lib/signedOut';
import { canUserEditRunsheet } from '@/lib/permissions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { CAMPUS_TIME_ZONES } from '@/lib/v3/schedule/campusTime';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { isCampusCode } from '@/lib/v3/services/createServiceInput';
import {
  canAddSchedules as sessionCanAddSchedules,
  creatableServiceTypes,
  plannerCampuses,
} from '@/lib/v3/services/servicePermissions';

export interface CampusPlanningOptions {
  campus: RunsheetCampusCode;
  timeZone: string;
  /** The New service "Type" options, in display order. */
  types: ServiceType[];
  /** Whether "New schedule" is offered for each type. */
  canAddSchedules: Partial<Record<ServiceType, boolean>>;
}

/** What the New service sheet may offer this person, per campus. Empty for non-planners. */
export async function getServicePlanningOptions(): Promise<{ campuses: CampusPlanningOptions[] }> {
  const session = await sessionOrSignedOut(getRockSession);
  if (!session || !canUserEditRunsheet(session)) return { campuses: [] };
  return {
    campuses: plannerCampuses(session).map((campus) => {
      const types = creatableServiceTypes(session, campus);
      return {
        campus,
        timeZone: CAMPUS_TIME_ZONES[campus],
        types,
        canAddSchedules: Object.fromEntries(types.map((t) => [t, sessionCanAddSchedules(session, campus, t)])),
      };
    }),
  };
}

/** Whether this person may add a Rock schedule for the campus (and type). */
export async function canAddSchedules(campus: string, type?: ServiceType): Promise<boolean> {
  if (!isCampusCode(campus)) return false;
  const session = await sessionOrSignedOut(getRockSession);
  return session !== null && canUserEditRunsheet(session) && sessionCanAddSchedules(session, campus, type);
}
