import 'server-only';

import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { serverLog } from '@/lib/serverLog';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import {
  campusVenue,
  cardMeta,
  compactRundown,
  dayMeta,
  hasOwnStart,
  nextServiceDay,
  serviceDayHeading,
  serviceTimeLabel,
  servingOn,
  venueName,
  type HomeDay,
  type HomeRundown,
} from '@/lib/v3/home/nextServiceDay';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';
import { listServices } from '@/server-actions/v3/services/listServices';
import { homeServiceHref } from './homeReturn';

const log = serverLog('v3HomeDay');

/**
 * One service's rundown for its card. The runsheet's own view check runs first (the same check as
 * the full runsheet page), then the shared plan entry, which holds nothing person-specific. The plan
 * model drops roster rows and restricted columns; Home keeps only each cue's title and time.
 * Any failure, including a runsheet that is gone, is this card's error (never "No rundown yet" and
 * never the page's error).
 */
export async function readHomeRundown(channelId: number): Promise<HomeRundown> {
  try {
    const access = await requireV3ChannelViewAccess(channelId);
    if (!access.allowed) return { state: 'error' };
    const shared = await readSharedPlanDetails(channelId, access);
    const plan = buildServicePlan({
      details: shared.details,
      canEdit: false,
      roster: null,
      preacherNotes: null,
    });
    return compactRundown(plan.activities, hasOwnStart(shared.details));
  } catch (error) {
    log.warn('Rundown read failed:', error instanceof Error ? error.message : error);
    return { state: 'error' };
  }
}

export interface HomeDayInput {
  campus: RunsheetCampusCode | null;
  campusName: string;
  /** Campus-local `YYYY-MM-DD`. */
  today: string;
  /** The person's own roster, or null when it could not be read. */
  assignments: Promise<MyAssignment[] | null>;
}

/**
 * Home's next service day for the person's campus. The services come from the Services list, which
 * already applies every visibility rule; a failed list is Home's error, never "No upcoming service".
 */
export async function loadHomeDay(input: HomeDayInput): Promise<HomeDay> {
  const list = await listServices({ campus: input.campus });
  if (!list.ok) return { state: 'error', campusName: input.campusName };
  const day = nextServiceDay(
    list.groups.flatMap((g) => g.services),
    input.today,
  );
  if (!day) return { state: 'none', campusName: input.campusName };

  const [assignments, rundowns] = await Promise.all([
    input.assignments,
    Promise.all(day.rows.map((row) => readHomeRundown(row.id))),
  ]);
  const multiCampus = new Set(day.rows.map((row) => row.campus)).size > 1;
  return {
    state: 'ready',
    date: day.date,
    heading: serviceDayHeading(day.date),
    meta: dayMeta(input.campusName, day.rows),
    cards: day.rows.map((row: ServiceRow, i) => {
      const time = serviceTimeLabel(row.time);
      return {
        id: row.id,
        heading: time || (multiCampus ? campusVenue(row) : venueName(row)),
        meta: cardMeta(row, { headingIsVenue: !time, multiCampus }),
        serving: servingOn(row, assignments),
        rundown: rundowns[i],
        href: homeServiceHref(row.id),
      };
    }),
  };
}
