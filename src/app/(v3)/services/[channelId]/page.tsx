import '@/v3/workspace/workspace.css';
import { isValidChannelId } from '@/server-actions/v3/internal/channelAccess';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { requireV3User } from '@/v3/signin/gate';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, serviceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceError, WorkspaceNoAccess } from '@/v3/workspace/states';

// Access and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

/** Channel ids are written as plain digits with no leading zero; the value is a Rock int4 id (1 to 2147483647). */
const CHANNEL_ID = /^[1-9]\d{0,9}$/;

function isChannelId(value: string): boolean {
  return CHANNEL_ID.test(value) && isValidChannelId(Number(value));
}

/**
 * The service workspace for one runsheet. getServicePlan enforces campus, Kids and Grow access on
 * the server and returns preacher notes only to people entitled to them; a refused or hidden
 * runsheet shows No access without saying whose it is.
 */
export default async function ServiceWorkspacePage({ params }: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await params;
  await requireV3User(`/services/${encodeURIComponent(channelId)}`);
  if (!isChannelId(channelId)) return <WorkspaceNoAccess />;

  const result = await getServicePlan(Number(channelId));
  if (!result.success) {
    return planLoadState(result) === 'no-access' ? <WorkspaceNoAccess /> : <WorkspaceError />;
  }

  const { plan } = result;
  const heading = serviceHeading(plan.name, plan.subtitle);
  const songs = await loadWorkspaceSongs(plan);
  return <ConnectedWorkspace plan={plan} title={heading.title} time={heading.time} sub={heading.sub} songs={songs} />;
}
