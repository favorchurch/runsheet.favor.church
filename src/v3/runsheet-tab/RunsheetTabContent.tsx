import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';
import type { AuthUser } from '@/types/AuthUser';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceNoAccess } from '@/v3/workspace/states';
import { chooseService, nextService, parseServiceParam, servicesToday } from './schedule';
import { NoServiceToday, RunsheetTabError } from './states';

export interface RunsheetTabSearchParams {
  service?: string | string[];
  /** A service automatically pinned by the picker, not an explicit viewer choice. */
  autoService?: string | string[];
}

/**
 * The Runsheet tab's data and workspace, read after the gate has passed (the page runs
 * requireV3User first and streams this behind the same skeleton loading.tsx shows). It opens the
 * service running now, else the next one today, else the last one (R10), so every one of today's
 * plans is read: their planned spans decide which is running and mark the picker's options Live or
 * Ended. The channel list already holds only runsheets this person may view, and getServicePlan
 * enforces access again for each, so a service the person cannot open never reaches the picker or
 * the page.
 */
export async function RunsheetTabContent({
  user,
  searchParams,
}: {
  user: AuthUser | null | undefined;
  searchParams: Promise<RunsheetTabSearchParams>;
}) {
  const { service: requested, autoService } = await searchParams;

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
  const explicitId = parseServiceParam(requested);
  const requestedId = explicitId ?? parseServiceParam(autoService);
  // A requested service that could not be read is an error to retry, never a quiet switch to
  // another service: the address keeps naming it. A refused one is not offered (C14).
  const requestedRead = loaded.find(({ service }) => service.id === requestedId);
  if (requestedRead && !requestedRead.result?.success && !refused(requestedRead)) return <RunsheetTabError />;

  const chosen = chooseService(open, requestedId, now);
  if (!chosen) return loaded.every(refused) ? <WorkspaceNoAccess /> : <RunsheetTabError />;

  const { plan } = chosen;
  const schedule = serviceSchedule(plan.name);
  const songs = await loadWorkspaceSongs(plan);
  // Runsheet 542: the person and campus the draft on this device belongs to, as on a service link.
  const personId = user?.contact?.id;
  const draftCampus = extractRunsheetCampus(plan.name) ?? campus;
  return (
    <ConnectedWorkspace
      // A new service is a new visit: its edit visit and save queue start fresh.
      key={plan.channelId}
      plan={plan}
      {...workspaceHeading(plan.name, plan.subtitle, schedule)}
      songs={songs}
      draftIdentity={typeof personId === 'number' && draftCampus ? { personId, campus: draftCampus } : undefined}
      schedule={schedule}
      clock={readCampusClock(now, schedule.timeZone)}
      entry="tab"
      explicitSelection={explicitId === plan.channelId}
      services={open.map(({ id, title, time, window }) => ({ id, title, time, window }))}
    />
  );
}
