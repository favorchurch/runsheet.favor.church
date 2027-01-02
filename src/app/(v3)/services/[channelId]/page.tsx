import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
// The Table and the editor: asked for later, they come after a quick press and the Table shows without them (issue 802).
import '@/v3/editor/styles';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { CHANNEL_ID, isChannelId } from '@/v3/arrival/runsheet/channelId';
import { RunsheetArrived, RunsheetReadFailed } from '@/v3/arrival/runsheet/RunsheetStage';
import { openedFromHome } from '@/v3/home/homeReturn';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { ConnectedOfflineWorkspace } from '@/v3/offline/ConnectedOfflineWorkspace';
import { requireV3User } from '@/v3/signin/gate';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { globalViewerTime } from '@/v3/workspace/globalTime';
import { planLoadState, titleStartMinutes, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceError, WorkspaceNoAccess } from '@/v3/workspace/states';

// Access, the clock and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';
// A draft's Save stops itself after 40 seconds (runsheet 542): the host must not cut it off first.
export const maxDuration = 60;

/**
 * The service workspace for one runsheet, opened from Services, Home, Roster, a batch result or a
 * shared link: the same workspace as the Runsheet tab, with Back (SPEC 13.1). getServicePlan
 * enforces campus, Kids and Grow access on the server and returns preacher notes only to people
 * entitled to them; a refused or hidden runsheet shows No access without saying whose it is.
 * A16: it works offline too (T15), keyed to the signed-in person and the runsheet's campus, with the
 * same per-visit edit state (T21).
 */
export default async function ServiceWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ channelId: string }>;
  searchParams?: Promise<{ from?: string | string[]; activity?: string | string[] }>;
}) {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  const { channelId } = await params;
  const query = await searchParams;
  // A runsheet opened from a Home card goes Back to Home; from anywhere else, Back is Services.
  const fromHome = openedFromHome(query?.from);
  const backHref = fromHome ? '/' : undefined;
  // A link from compare opens at one activity (only a plain id; the plan decides whether it exists).
  const activity = typeof query?.activity === 'string' && CHANNEL_ID.test(query.activity) ? Number(query.activity) : undefined;
  // A sign-in bounce returns to the same address, so Back still goes Home afterwards.
  const back = new URLSearchParams();
  if (fromHome) back.set('from', 'home');
  if (activity !== undefined) back.set('activity', String(activity));
  const backQuery = back.toString();
  const user = await requireV3User(`/services/${encodeURIComponent(channelId)}${backQuery ? '?' + backQuery : ''}`);
  if (!isChannelId(channelId)) return <WorkspaceNoAccess fromHome={fromHome} />;

  const read = { stamp: viewerStamp(user), readAt };
  const result = await getServicePlan(Number(channelId));
  if (!result.success) {
    // Issue 624: no access, or a runsheet that is gone, also takes the copy kept on this device with it.
    return planLoadState(result) === 'no-access' ? (
      <RunsheetArrived {...read} refused={[Number(channelId)]}>
        <WorkspaceNoAccess fromHome={fromHome} />
      </RunsheetArrived>
    ) : (
      <RunsheetReadFailed {...read}>
        <WorkspaceError fromHome={fromHome} />
      </RunsheetReadFailed>
    );
  }

  const { plan } = result;
  const schedule = serviceSchedule(plan.name);
  // A Global runsheet is planned in Manila and read in the viewer's campus zone (#286).
  const globalTime =
    schedule.global && schedule.dateKey
      ? globalViewerTime(schedule.dateKey, titleStartMinutes(plan.name) ?? plan.serviceStartMinutes, runsheetHomeCampus(user))
      : undefined;
  const heading = workspaceHeading(plan.name, plan.subtitle, schedule, globalTime, plan.templateName);
  const songs = await loadWorkspaceSongs(plan);
  const props = {
    plan,
    ...heading,
    globalTime,
    songs,
    schedule,
    clock: readCampusClock(new Date(), schedule.timeZone),
    backHref,
    openActivityId: activity !== undefined && plan.activities.some((a) => a.id === activity) ? activity : undefined,
  };
  const personId = user?.contact?.id;
  const campus = extractRunsheetCampus(plan.name) ?? runsheetHomeCampus(user);
  // The device copy belongs to one person and campus; without both the workspace stays online-only.
  // Keyed by service: moving from one service to another in the app (compare's links) starts afresh.
  return (
    <RunsheetArrived {...read}>
      {typeof personId !== 'number' || !campus ? (
        <ConnectedWorkspace key={plan.channelId} {...props} />
      ) : (
        <ConnectedOfflineWorkspace key={plan.channelId} {...props} identity={{ personId, campus }} />
      )}
    </RunsheetArrived>
  );
}
