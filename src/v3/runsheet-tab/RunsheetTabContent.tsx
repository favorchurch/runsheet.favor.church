import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { minutesSince, readCampusClock } from '@/lib/runsheetLiveProgress';
import { prepDayOffset, prepWindow } from '@/lib/v3/prep/model';
import { serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';
import type { AuthUser } from '@/types/AuthUser';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, titleStartMinutes, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceNoAccess } from '@/v3/workspace/states';
import { chooseService, isCurrent, nextService, parseServiceParam, servicesNear, servicesToday } from './schedule';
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
 * plans is read, and those of a neighbouring day that may be running across midnight: their planned
 * spans decide which is running and mark the picker's options Live or Ended. The channel list already holds only runsheets this person may view, and getServicePlan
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
  const candidates = [...today, ...servicesNear(list.channels, now, campus)];
  const noService = <NoServiceToday next={nextService(list.channels, now, campus)} />;
  if (candidates.length === 0) return noService;

  // A plan that cannot be read, or whose read throws, is left out of the choice and the picker.
  const loaded = await Promise.all(
    candidates.map(async (service) => ({ service, result: await getServicePlan(service.id).catch(() => null) })),
  );
  const open = loaded
    .flatMap(({ service, result }) => {
      if (!result?.success) return [];
      const span = serviceWindow(result.plan.activities, result.plan.serviceStartMinutes);
      return [{ ...service, plan: result.plan, window: prepWindow(span, titleStartMinutes(service.name)) }];
    })
    .filter((service) => isCurrent(service, now));
  const refused = ({ result }: (typeof loaded)[number]) => result !== null && !result.success && planLoadState(result) === 'no-access';
  const explicitId = parseServiceParam(requested);
  const requestedId = explicitId ?? parseServiceParam(autoService);
  // A requested service that could not be read is an error to retry, never a quiet switch to
  // another service: the address keeps naming it. A refused one is not offered (C14).
  const requestedRead = loaded.find(({ service }) => service.id === requestedId);
  if (requestedRead && !requestedRead.result?.success && !refused(requestedRead)) return <RunsheetTabError />;

  const chosen = chooseService(open, requestedId, now);
  if (!chosen) {
    // With nothing dated today, a neighbouring read that failed may be a service still running.
    if (today.length === 0) return loaded.every((read) => read.result?.success || refused(read)) ? noService : <RunsheetTabError />;
    return loaded.filter(({ service }) => today.includes(service)).every(refused) ? <WorkspaceNoAccess /> : <RunsheetTabError />;
  }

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
      // The picker reads every phase against the open service's date and clock, so each window is
      // given on that scale.
      services={open.map(({ id, title, time, dateKey, window }) => {
        const shift =
          minutesSince(chosen.dateKey, { dateKey, minutes: 0 }) -
          prepDayOffset(plan.serviceStartMinutes, schedule.eventMinutes);
        return { id, title, time, window: { start: window.start + shift, end: window.end + shift } };
      })}
    />
  );
}
