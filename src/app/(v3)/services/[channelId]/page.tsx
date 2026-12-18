import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { isValidChannelId } from '@/server-actions/v3/internal/channelAccess';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { openedFromHome } from '@/v3/home/homeReturn';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { ConnectedOfflineWorkspace } from '@/v3/offline/ConnectedOfflineWorkspace';
import { requireV3User } from '@/v3/signin/gate';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceError, WorkspaceNoAccess } from '@/v3/workspace/states';

// Access, the clock and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/** Channel ids are written as plain digits with no leading zero; the value is a Rock int4 id (1 to 2147483647). */
const CHANNEL_ID = /^[1-9]\d{0,9}$/;

function isChannelId(value: string): boolean {
  return CHANNEL_ID.test(value) && isValidChannelId(Number(value));
}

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
  searchParams?: Promise<{ from?: string | string[] }>;
}) {
  const { channelId } = await params;
  // A runsheet opened from a Home card goes Back to Home; from anywhere else, Back is Services.
  const fromHome = openedFromHome((await searchParams)?.from);
  const backHref = fromHome ? '/' : undefined;
  // A sign-in bounce returns to the same address, so Back still goes Home afterwards.
  const user = await requireV3User(`/services/${encodeURIComponent(channelId)}${fromHome ? '?from=home' : ''}`);
  if (!isChannelId(channelId)) return <WorkspaceNoAccess fromHome={fromHome} />;

  const result = await getServicePlan(Number(channelId));
  if (!result.success) {
    return planLoadState(result) === 'no-access' ? <WorkspaceNoAccess fromHome={fromHome} /> : <WorkspaceError fromHome={fromHome} />;
  }

  const { plan } = result;
  const schedule = serviceSchedule(plan.name);
  const heading = workspaceHeading(plan.name, plan.subtitle, schedule);
  const songs = await loadWorkspaceSongs(plan);
  const props = {
    plan,
    ...heading,
    songs,
    schedule,
    clock: readCampusClock(new Date(), schedule.timeZone),
    backHref,
  };
  const personId = user?.contact?.id;
  const campus = extractRunsheetCampus(plan.name) ?? runsheetHomeCampus(user);
  // The device copy belongs to one person and campus; without both the workspace stays online-only.
  if (typeof personId !== 'number' || !campus) return <ConnectedWorkspace {...props} />;
  return <ConnectedOfflineWorkspace {...props} identity={{ personId, campus }} />;
}
