'use server';

import { ROCK_API_URL } from '@/constants/server';
import { rockWebOrigin } from '@/lib/rockSchedulerLink';
import { buildServicePlan, type PlanRosterSource } from '@/lib/v3/plan/planModel';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { serverLog } from '@/lib/serverLog';
import { getPreacherNotesAttributeValue } from '@/server-actions/internal/rockPreacherNotesAttribute';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';
import { readSharedRosterAssignments } from '@/server-actions/v3/internal/rosterCache';
import { SharedPlanNotFoundError, type SharedPlanEntry } from '@/server-actions/v3/internal/sharedPlanSource';
import type { PreacherNote } from '@/types/PreacherNotes';

const log = serverLog('v3GetServicePlan');

export type GetServicePlanResult =
  | {
      success: true;
      plan: ServicePlan;
      /** Set when the caller may read the preacher notes and Rock could not be read: the plan then holds none. */
      preacherNotesUnread?: true;
    }
  | { success: false; error: string; notFound?: boolean };

const LOAD_FAILED = 'Could not load this service plan right now.';

/**
 * Loads the V3 plan view model for one runsheet. Requires view access to the channel (the same
 * campus, Grow and Kids rules as the runsheet page), checked on every request. The runsheet itself
 * comes from a shared cache entry per channel that holds nothing person-specific (see
 * `readSharedPlanDetails`), and the names on its roster roles from one per date (see
 * `readSharedRosterAssignments`). Restricted preacher notes are read per request and returned only for a
 * caller who may edit this runsheet, the entitlement the notes actions use.
 */
export async function getServicePlan(channelId: number): Promise<GetServicePlanResult> {
  const access = await requireV3ChannelViewAccess(channelId);
  if (!access.allowed) {
    return { success: false, error: access.error, ...(access.notFound ? { notFound: true } : {}) };
  }

  let shared: SharedPlanEntry;
  try {
    shared = await readSharedPlanDetails(channelId, access);
  } catch (error) {
    if (error instanceof SharedPlanNotFoundError) return { success: false, error: error.message };
    log.error('Plan read failed:', error instanceof Error ? error.message : error);
    return { success: false, error: LOAD_FAILED };
  }

  let preacherNotesUnread = false;
  const [roster, preacherNotes] = await Promise.all([
    readSharedRosterAssignments(shared.details.name, access).then(
      (result): (PlanRosterSource & { readAt?: number }) | null => result,
      (error: unknown): null => {
        log.warn('Roster read failed:', error instanceof Error ? error.message : error);
        return null;
      },
    ),
    access.canEdit
      ? getPreacherNotesAttributeValue(channelId).catch((error: unknown): PreacherNote[] => {
          log.warn('Preacher notes read failed:', error instanceof Error ? error.message : error);
          preacherNotesUnread = true;
          return [];
        })
      : Promise.resolve(null),
  ]);

  return {
    success: true,
    ...(preacherNotesUnread ? { preacherNotesUnread } : {}),
    // loadedAt is when Rock was read for the shared entry, so a change saved after it is known to be missing.
    plan: {
      ...buildServicePlan({
        details: shared.details,
        canEdit: access.canEdit,
        preacherNotes,
        roster,
        now: new Date(shared.loadedAt),
        rockOrigin: rockWebOrigin(ROCK_API_URL),
      }),
      ...(roster?.readAt === undefined ? {} : { rosterAgeMs: Date.now() - roster.readAt }),
      ...(preacherNotesUnread || !roster?.success ? { readIncomplete: true as const } : {}),
    },
  };
}
