import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { RunsheetArrived, RunsheetReadFailed } from '@/v3/arrival/runsheet/RunsheetStage';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { prepDayOffset, prepWindow } from '@/lib/v3/prep/model';
import { serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';
import type { AuthUser } from '@/types/AuthUser';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { planLoadState, titleStartMinutes, workspaceHeading } from '@/v3/workspace/heading';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { WorkspaceNoAccess } from '@/v3/workspace/states';
import { chooseService, isCurrent, nextService, parseServiceParam, servicesNear, servicesToday, shiftOnto } from './schedule';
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
  readAt = new Date().toISOString(),
  user,
  searchParams,
}: {
  /** ISO time from before the session was read. */
  readAt?: string;
  user: AuthUser | null | undefined;
  searchParams: Promise<RunsheetTabSearchParams>;
}) {
  const { service: requested, autoService } = await searchParams;

  const read = { stamp: viewerStamp(user), readAt };
  // Issue 624: whatever is shown takes the place of the saved copy; a failed read may leave it up.
  const failed = (
    <RunsheetReadFailed {...read}>
      <RunsheetTabError />
    </RunsheetReadFailed>
  );
  const list = await rockGetAvailableRunsheetChannels();
  if (!list.success) return failed;

  const now = new Date();
  const campus = runsheetHomeCampus(user);
  const today = servicesToday(list.channels, now, campus);
  const candidates = [...today, ...servicesNear(list.channels, now, campus)];
  const listed = list.channels.map((channel) => channel.id);
  const noService = (refusedIds?: readonly number[]) => (
    <RunsheetArrived {...read} refused={refusedIds} listed={listed}>
      <NoServiceToday next={nextService(list.channels, now, campus)} />
    </RunsheetArrived>
  );
  if (candidates.length === 0) return noService();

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
  if (requestedRead && !requestedRead.result?.success && !refused(requestedRead)) return failed;
  const gone = loaded.filter(refused).map(({ service }) => service.id);

  const chosen = chooseService(open, requestedId, now);
  if (!chosen) {
    // With nothing dated today, a neighbouring read that failed may be a service still running.
    if (today.length === 0) return loaded.every((read) => read.result?.success || refused(read)) ? noService(gone) : failed;
    return loaded.filter(({ service }) => today.includes(service)).every(refused) ? (
      <RunsheetArrived {...read} refused={gone} listed={listed}>
        <WorkspaceNoAccess />
      </RunsheetArrived>
    ) : (
      failed
    );
  }

  const { plan } = chosen;
  const schedule = serviceSchedule(plan.name);
  const songs = await loadWorkspaceSongs(plan);
  // Runsheet 542: the person and campus the draft on this device belongs to, as on a service link.
  const personId = user?.contact?.id;
  const draftCampus = extractRunsheetCampus(plan.name) ?? campus;
  const heading = workspaceHeading(plan.name, plan.subtitle, schedule);
  return (
    <RunsheetArrived
      {...read}
      // The tab has no offline workspace to keep a copy, so what it opened is kept for its next open.
      keep={
        typeof personId === 'number' && draftCampus
          ? { campus: draftCampus, plan, title: heading.title, time: heading.time, sub: heading.sub, songs, timeZone: schedule.timeZone }
          : undefined
      }
      refused={gone}
      listed={listed}
    >
      <ConnectedWorkspace
        // A new service is a new visit: its edit visit and save queue start fresh.
        key={plan.channelId}
        plan={plan}
        {...heading}
        songs={songs}
        draftIdentity={typeof personId === 'number' && draftCampus ? { personId, campus: draftCampus } : undefined}
        schedule={schedule}
        clock={readCampusClock(now, schedule.timeZone)}
        entry="tab"
        explicitSelection={explicitId === plan.channelId}
        // The picker reads every phase against the open service's date and clock, so each window is
        // given on that scale.
        services={open.map((service) => {
          const { id, title, time, window } = service;
          const shift = shiftOnto(service, chosen) - prepDayOffset(plan.serviceStartMinutes, schedule.eventMinutes);
          return { id, title, time, window: { start: window.start + shift, end: window.end + shift } };
        })}
      />
    </RunsheetArrived>
  );
}
