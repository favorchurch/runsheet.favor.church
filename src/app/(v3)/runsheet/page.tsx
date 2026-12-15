import type { Metadata } from 'next';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';
import { chooseService, nextService, parseServiceParam, servicesToday } from '@/v3/runsheet-tab/schedule';
import { NoServiceToday, RunsheetTabError } from '@/v3/runsheet-tab/states';
import { requireV3User } from '@/v3/signin/gate';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceNoAccess } from '@/v3/workspace/states';

export const metadata: Metadata = { title: 'Runsheet' };

// Access, the clock and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/**
 * The Runsheet tab: today's service for the person's campus in the same workspace a service link
 * opens, without Back (SPEC 13.1). It opens the service running now, else the next one today, else
 * the last one (R10), so every one of today's plans is read: their planned spans decide which is
 * running and mark the picker's options Live or Ended. The channel list already holds only
 * runsheets this person may view, and getServicePlan enforces access again for each, so a service
 * the person cannot open never reaches the picker or the page.
 */
export default async function RunsheetTabPage({ searchParams }: { searchParams: Promise<{ service?: string | string[] }> }) {
  const user = await requireV3User('/runsheet');
  const { service: requested } = await searchParams;

  const list = await rockGetAvailableRunsheetChannels();
  if (!list.success) return <RunsheetTabError />;

  const now = new Date();
  const campus = runsheetHomeCampus(user);
  const today = servicesToday(list.channels, now, campus);
  if (today.length === 0) return <NoServiceToday next={nextService(list.channels, now, campus)} />;

  // A plan that cannot be read, or whose read throws, is left out of the choice and the picker.
  const loaded = await Promise.all(
    today.map(async (service) => ({ service, result: await getServicePlan(service.id).catch(() => null) })),
  );
  const open = loaded.flatMap(({ service, result }) =>
    result?.success ? [{ ...service, plan: result.plan, window: serviceWindow(result.plan.activities, result.plan.serviceStartMinutes) }] : [],
  );
  const refused = ({ result }: (typeof loaded)[number]) => result !== null && !result.success && planLoadState(result) === 'no-access';
  const requestedId = parseServiceParam(requested);
  // A requested service that could not be read is an error to retry, never a quiet switch to
  // another service: the address keeps naming it. A refused one is not offered (C14).
  const requestedRead = loaded.find(({ service }) => service.id === requestedId);
  if (requestedRead && !requestedRead.result?.success && !refused(requestedRead)) return <RunsheetTabError />;

  const chosen = chooseService(open, requestedId, now);
  if (!chosen) return loaded.every(refused) ? <WorkspaceNoAccess /> : <RunsheetTabError />;

  const { plan } = chosen;
  const schedule = serviceSchedule(plan.name);
  const songs = await loadWorkspaceSongs(plan);
  return (
    <ConnectedWorkspace
      // A new service is a new visit: its edit visit and save queue start fresh.
      key={plan.channelId}
      plan={plan}
      {...workspaceHeading(plan.name, plan.subtitle, schedule)}
      songs={songs}
      schedule={schedule}
      clock={readCampusClock(now, schedule.timeZone)}
      entry="tab"
      services={open.map(({ id, title, time, window }) => ({ id, title, time, window }))}
    />
  );
}
