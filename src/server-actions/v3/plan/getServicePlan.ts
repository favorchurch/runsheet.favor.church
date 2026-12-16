'use server';

import { ROCK_API_URL } from '@/constants/server';
import { rockWebOrigin } from '@/lib/rockSchedulerLink';
import { buildServicePlan, type PlanRosterSource } from '@/lib/v3/plan/planModel';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { serverLog } from '@/lib/serverLog';
import { getPreacherNotesAttributeValue } from '@/server-actions/internal/rockPreacherNotesAttribute';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import type { PreacherNote } from '@/types/PreacherNotes';
import type { RunsheetDetails } from '@/types/Runsheet';

const log = serverLog('v3GetServicePlan');

export type GetServicePlanResult =
  | { success: true; plan: ServicePlan }
  | { success: false; error: string; notFound?: boolean };

const LOAD_FAILED = 'Could not load this service plan right now.';

/**
 * Loads the V3 plan view model for one runsheet. Requires view access to the channel (the same
 * campus, Grow and Kids rules as the runsheet page). Restricted preacher notes are read and
 * returned only for a caller who may edit this runsheet, the entitlement the notes actions use.
 */
export async function getServicePlan(channelId: number): Promise<GetServicePlanResult> {
  const access = await requireV3ChannelViewAccess(channelId);
  if (!access.allowed) {
    return { success: false, error: access.error, ...(access.notFound ? { notFound: true } : {}) };
  }

  const details = (await rockGetRunsheetDetails(channelId)) as { success: boolean; error?: string; data?: RunsheetDetails };
  if (!details.success || !details.data) {
    return { success: false, error: details.error || LOAD_FAILED };
  }

  const [roster, preacherNotes] = await Promise.all([
    rockGetRosterAssignments(details.data.name).then(
      (result): PlanRosterSource => result,
      (error: unknown): null => {
        log.warn('Roster read failed:', error instanceof Error ? error.message : error);
        return null;
      },
    ),
    access.canEdit
      ? getPreacherNotesAttributeValue(channelId).catch((error: unknown): PreacherNote[] => {
          log.warn('Preacher notes read failed:', error instanceof Error ? error.message : error);
          return [];
        })
      : Promise.resolve(null),
  ]);

  return {
    success: true,
    plan: buildServicePlan({
      details: details.data,
      canEdit: access.canEdit,
      preacherNotes,
      roster,
      rockOrigin: rockWebOrigin(ROCK_API_URL),
    }),
  };
}
