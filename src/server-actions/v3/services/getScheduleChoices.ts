'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { canUserEditRunsheet } from '@/lib/permissions';
import { CAMPUS_TIME_ZONES } from '@/lib/v3/schedule/campusTime';
import { isServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { isIsoDate } from '@/lib/v3/schedule/scheduleRule';
import { isCampusCode } from '@/lib/v3/services/createServiceInput';
import { canAddSchedules, creatableServiceTypes } from '@/lib/v3/services/servicePermissions';
import { loadScheduleChoices, type ScheduleChoiceOption } from './scheduleChoices';

export type GetScheduleChoicesResult =
  | { ok: true; choices: ScheduleChoiceOption[]; canAddSchedule: boolean; timeZone: string }
  | { ok: false; error: string };

const NOT_ALLOWED = 'You cannot plan this type of service at this campus.';

/** Rock schedules for the New service sheet: campus, type and date. */
export async function getScheduleChoices(input: {
  campus: string;
  type: string;
  date: string;
}): Promise<GetScheduleChoicesResult> {
  const { campus, type, date } = input ?? ({} as typeof input);
  if (!isCampusCode(campus) || !isServiceType(type) || !isIsoDate(date)) {
    return { ok: false, error: 'Choose a campus, a type and a date.' };
  }
  try {
    const session = await getRockSession();
    if (!canUserEditRunsheet(session) || !creatableServiceTypes(session, campus).includes(type)) {
      return { ok: false, error: NOT_ALLOWED };
    }
    return {
      ok: true,
      choices: await loadScheduleChoices(campus, type, date),
      canAddSchedule: canAddSchedules(session, campus, type),
      timeZone: CAMPUS_TIME_ZONES[campus],
    };
  } catch (error) {
    console.error('[v3/services] schedule choices failed', error instanceof Error ? error.message : error);
    return { ok: false, error: 'Could not load schedules from Rock. Try again.' };
  }
}
