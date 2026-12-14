import '@/v3/workspace/workspace.css';
import '@/v3/runsheet-tab/runsheet-tab.css';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { ConnectedRunsheetTab } from '@/v3/runsheet-tab/ConnectedRunsheetTab';
import { chooseService, nextService, parseServiceParam, servicesToday, type PlanWindow } from '@/v3/runsheet-tab/schedule';
import { NoServiceToday, RunsheetTabError } from '@/v3/runsheet-tab/states';
import { requireV3User } from '@/v3/signin/gate';
import { planLoadState } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceNoAccess } from '@/v3/workspace/states';

// Access, the clock and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/**
 * The Runsheet tab: today's service for the person's campus, read first. The channel list already
 * holds only runsheets this person may view, and getServicePlan enforces access again for the one
 * opened, so a service the person cannot see never reaches the picker or the page.
 */
export default async function RunsheetTabPage({ searchParams }: { searchParams: Promise<{ service?: string | string[] }> }) {
  const user = await requireV3User('/runsheet');
  const { service: requested } = await searchParams;

  const list = await rockGetAvailableRunsheetChannels();
  if (!list.success) return <RunsheetTabError />;

  const now = new Date();
  const campus = runsheetHomeCampus(user);
  const today = servicesToday(list.channels, now, campus);
  const requestedId = parseServiceParam(requested);

  // Without a valid request among several services, each plan's own window says which one is
  // running: the start time in a channel name can disagree with the plan. Plans that fail to load
  // here fall back to the name's start time and are retried below only if chosen.
  const loaded = new Map<number, Awaited<ReturnType<typeof getServicePlan>>>();
  if (today.length > 1 && !today.some((s) => s.id === requestedId)) {
    await Promise.all(
      today.map(async (s) => {
        const loadedPlan = await getServicePlan(s.id).catch(() => null);
        if (loadedPlan) loaded.set(s.id, loadedPlan);
      }),
    );
  }
  const windows = new Map<number, PlanWindow>();
  for (const [id, planResult] of loaded) {
    if (planResult.success) windows.set(id, { start: planResult.plan.serviceStartMinutes, end: planResult.plan.plannedEndMinutes });
  }

  const service = chooseService(today, requestedId, now, windows);
  if (!service) return <NoServiceToday next={nextService(list.channels, now, campus)} />;

  const result = loaded.get(service.id) ?? (await getServicePlan(service.id));
  if (!result.success) return planLoadState(result) === 'no-access' ? <WorkspaceNoAccess /> : <RunsheetTabError />;

  const { plan } = result;
  const songs = await loadWorkspaceSongs(plan);
  return (
    <ConnectedRunsheetTab
      plan={plan}
      service={service}
      clock={readCampusClock(now, service.timeZone)}
      choices={today}
      songs={songs}
    />
  );
}
