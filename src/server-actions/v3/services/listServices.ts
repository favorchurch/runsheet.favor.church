'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fetchAllRunsheetChannels } from '@/server-actions/v3/internal/runsheetChannelList';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { eventsAwaiting, readAwaitingSchedules, type AwaitingScope } from '@/server-actions/v3/internal/awaitingEvents';
import { markRunningPastMidnight } from '@/server-actions/v3/internal/runningPastMidnight';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { hasGrowRole } from '@/lib/permissions';
import { timed } from '@/lib/perfTiming';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import {
  canEditRunsheetChannel,
  canViewRunsheetChannel,
  runsheetHomeCampus,
  runsheetViewCampusScope,
} from '@/lib/runsheetChannelAccess';
import { RUNSHEET_KIND_ORDER, type RunsheetKind } from '@/lib/runsheetKind';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { isCampusCode } from '@/lib/v3/services/createServiceInput';
import { hasUnfilledKeyRoles } from '@/lib/v3/services/keyRoles';
import { plannerCampuses } from '@/lib/v3/services/servicePermissions';
import {
  buildServiceRow,
  groupServices,
  matchesServiceFilter,
  type ServiceGroup,
  type ServiceRow,
} from '@/lib/v3/services/serviceList';

export interface ListServicesInput {
  campus?: string | null;
  type?: RunsheetKind | null;
  query?: string | null;
  /** Include past services (planners only, for runsheets they may edit). */
  archived?: boolean;
  /** Runsheets with unseen changes, from the caller's seen markers; sets the Changed flag. */
  unseenChannelIds?: number[];
  /** False skips the key-role flag, which reads each upcoming runsheet the caller may edit. */
  keyRoles?: boolean;
  /** Also give the upcoming events that have no runsheet yet, apart from the services: Global ones, or all. */
  awaiting?: AwaitingScope;
}

export type ListServicesResult =
  | {
      ok: true;
      groups: ServiceGroup[];
      /** Only when asked for: events with no runsheet yet. No service, so never among `groups`. */
      awaiting?: ServiceRow[];
      /** Those events could not be read, so `awaiting` is empty for that reason alone. */
      awaitingUnread?: true;
      /** Whether a service of the day before still runs could not be read, so one may be missing under Today. */
      runningUnread?: true;
      /** Campuses with services or planning rights; the switcher shows when there are several. */
      campuses: RunsheetCampusCode[];
      /** Show New service and Templates. */
      canPlan: boolean;
    }
  | { ok: false; error: string };

/** Key roles are checked on this many upcoming runsheets at most, soonest first. */
const KEY_ROLE_CHECK_LIMIT = 12;

/**
 * The Services list. Access is the same per-runsheet check the rest of the
 * app uses, so Kids and Grow runsheets reach only their teams and other
 * campuses never appear. A Global runsheet shows in every campus's list, on
 * the clock of the campus asked for, or else the person's own.
 */
export async function listServices(input: ListServicesInput = {}): Promise<ListServicesResult> {
  return timed('services-list', () => loadServices(input));
}

async function loadServices(input: ListServicesInput): Promise<ListServicesResult> {
  try {
    const session = await getRockSession();
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) return { ok: false, error: access.error || 'You do not have access to runsheets.' };

    const awaitingScope = input.awaiting === 'all' || input.awaiting === 'global' ? input.awaiting : null;
    const [channels, growSchedules, awaitingSchedules] = await Promise.all([
      fetchAllRunsheetChannels(),
      hasGrowRole(session) ? fetchGrowSchedules() : Promise.resolve([]),
      awaitingScope ? readAwaitingSchedules(session, awaitingScope) : null,
    ]);

    const now = new Date();
    const asked = isCampusCode(input.campus) ? input.campus : null;
    const clockCampus = asked ?? runsheetHomeCampus(session) ?? 'MNL';
    const viewable: ServiceRow[] = [];
    for (const channel of channels) {
      const title = channel.Name;
      if (!title || isMasterTemplateName(title) || !canViewRunsheetChannel(session, title, growSchedules)) continue;
      const canEdit = canEditRunsheetChannel(session, title, growSchedules);
      viewable.push(buildServiceRow({
        id: Number(channel.Id),
        title,
        canEdit,
        session,
        growSchedules,
        now,
        eventId: typeof channel.ForeignGuid === 'string' ? channel.ForeignGuid : null,
        clockCampus,
      }));
    }
    const runningUnread = await markRunningPastMidnight(viewable, now, asked);
    // Finished services are listed only when asked for, and only to people who may edit them.
    const rows = viewable.filter((row) => row.group !== 'archived' || (input.archived && row.canEdit));

    const upcoming = awaitingSchedules
      ? eventsAwaiting({ session, growSchedules, schedules: awaitingSchedules, channels, now, clockCampus })
      : [];

    const planning = plannerCampuses(session);
    // A Global service is on every campus, so it keeps the viewer's own campus listed.
    const listed = [...rows, ...upcoming];
    const sharedScope = listed.some((row) => row.global) ? runsheetViewCampusScope(session) : [];
    const campuses = RUNSHEET_CAMPUS_CODES.filter(
      (code) => planning.includes(code) || sharedScope.includes(code) || listed.some((row) => row.campus === code),
    );

    const unseen = new Set(input.unseenChannelIds || []);
    const filter = {
      campus: asked,
      type: input.type && RUNSHEET_KIND_ORDER.includes(input.type) ? input.type : null,
      query: typeof input.query === 'string' ? input.query : null,
    };
    const visible = rows.filter((row) => matchesServiceFilter(row, filter));
    for (const row of visible) row.flags.changed = unseen.has(row.id);

    // Groups hold the row objects, so flags set below show in them.
    const grouped = groupServices(visible);
    const toCheck = (input.keyRoles === false ? [] : grouped)
      .filter((group) => group.key === 'today' || group.key === 'week')
      .flatMap((group) => group.services)
      .filter((row) => row.canEdit)
      .slice(0, KEY_ROLE_CHECK_LIMIT);
    await Promise.all(
      toCheck.map(async (row) => {
        try {
          const details = await rockGetRunsheetDetails(row.id);
          row.flags.keyRolesUnfilled = Boolean(details.success && details.data && hasUnfilledKeyRoles(details.data));
        } catch {
          // A flag that cannot be read is left off rather than failing the list.
        }
      }),
    );

    return {
      ok: true,
      groups: grouped,
      ...(awaitingScope ? { awaiting: upcoming.filter((row) => matchesServiceFilter(row, filter)) } : {}),
      ...(awaitingSchedules?.unread ? { awaitingUnread: true as const } : {}),
      ...(runningUnread ? { runningUnread: true as const } : {}),
      campuses,
      canPlan: planning.length > 0,
    };
  } catch (error) {
    console.error('[v3/services] list failed', error instanceof Error ? error.message : error);
    return { ok: false, error: 'Could not load services from Rock. Try again.' };
  }
}
