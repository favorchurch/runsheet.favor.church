import 'server-only';

import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { oneLine, refuseService } from './words';

/** A service as its page on the website reads it, by the page's own check of who may see it. */
export async function readPlan(serviceId: number, session: CallerSession): Promise<{ plan: ServicePlan; preacherNotesUnread: boolean }> {
  const read = await getServicePlan(serviceId);
  if (!read.success) {
    if (read.notFound) refuseService(session);
    throw new Error('The service could not be read');
  }
  const { plan } = read;
  return {
    plan: { ...plan, activities: plan.activities.map((activity) => ({ ...activity, titleText: oneLine(activity.titleText) })) },
    preacherNotesUnread: read.preacherNotesUnread === true,
  };
}
