import 'server-only';

import type { CallerSession } from '@/auth0-hooks/server/callerSession';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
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

/** The titles of these songs. One that cannot be read is left out, and its id still stands in the answer. */
export async function songTitles(ids: number[]): Promise<Map<number, string>> {
  const found = await Promise.all([...new Set(ids)].map(async (songId) => ({ songId, read: await rockGetSongDetails({ songId }) })));
  return new Map(found.flatMap(({ songId, read }) => (read.song ? [[songId, oneLine(read.song.title)] as const] : [])));
}
