'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { hasGrowRole } from '@/lib/permissions';
import { timed } from '@/lib/perfTiming';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { canEditRunsheetChannel, canViewRunsheetChannel } from '@/lib/runsheetChannelAccess';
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

export type { ServiceGroup, ServiceRow };

export interface ListServicesInput {
  campus?: string | null;
  type?: RunsheetKind | null;
  query?: string | null;
  /** Include past services (planners only, for runsheets they may edit). */
  archived?: boolean;
  /** Runsheets with unseen changes, from the caller's seen markers; sets the Changed flag. */
  unseenChannelIds?: number[];
}

export type ListServicesResult =
  | {
      ok: true;
      groups: ServiceGroup[];
      /** Campuses with services or planning rights; the switcher shows when there are several. */
      campuses: RunsheetCampusCode[];
      /** Show New service and Templates. */
      canPlan: boolean;
    }
  | { ok: false; error: string };

const CHANNEL_PAGE_SIZE = 200;
/** A backstop against a Rock that keeps answering full pages; far above today's few thousand runsheets. */
const CHANNEL_PAGE_LIMIT = 100;

/** ForeignGuid is the special event id; a cached entry written before it was read has none. */
type ChannelRow = { Id: number; Name: string; ForeignGuid?: string | null };

/** The whole list's entry in the shared Rock read cache (not a Rock URL: it names one cached value). */
const CHANNEL_LIST_CACHE_PATH = '/ContentChannels#all-runsheets';
const CHANNEL_LIST_CACHE_PARAMS = { ContentChannelTypeId: 13, $select: 'Id,Name,ForeignGuid' };

/**
 * Every runsheet channel (Id, Name and ForeignGuid only, the same for every person; access is decided per
 * request after this). The whole list is one entry in the shared Rock read cache, so a Home or
 * Services load does not page through Rock each time. The entry lives ROCK_CACHE_TTL_SECONDS and
 * every Rock write this app makes clears it, so a service created, renamed or deleted here shows
 * on the next load. One entry for the whole list, never a page each, so a list read from the
 * cache is always one consistent read.
 */
async function fetchAllRunsheetChannels(): Promise<ChannelRow[]> {
  const cached = await readRockObjectCache(CHANNEL_LIST_CACHE_PATH, 'GET', CHANNEL_LIST_CACHE_PARAMS);
  if (cached.hit && Array.isArray(cached.value)) return cached.value as ChannelRow[];
  const channels = await readAllRunsheetChannels();
  await writeRockObjectCache(CHANNEL_LIST_CACHE_PATH, 'GET', CHANNEL_LIST_CACHE_PARAMS, channels);
  return channels;
}

/**
 * Every runsheet channel, newest first, read a page at a time so older
 * (archived) ones are not cut off. Pages are keyed on the last Id seen and
 * read fresh, so a runsheet created or deleted mid-read neither repeats nor
 * drops a row at a page boundary.
 */
async function readAllRunsheetChannels(): Promise<ChannelRow[]> {
  const byId = new Map<number, ChannelRow>();
  let before: number | null = null;
  for (let page = 0; page < CHANNEL_PAGE_LIMIT; page++) {
    const rows = ((await rockGet(
      '/ContentChannels',
      {
        $filter: `ContentChannelTypeId eq 13${before === null ? '' : ` and Id lt ${before}`}`,
        $select: 'Id,Name,ForeignGuid',
        $orderby: 'Id desc',
        $top: CHANNEL_PAGE_SIZE,
      },
      true,
    )) || []) as ChannelRow[];
    for (const row of rows) byId.set(Number(row.Id), row);
    const lastId = Number(rows[rows.length - 1]?.Id);
    if (rows.length < CHANNEL_PAGE_SIZE || !Number.isFinite(lastId)) return [...byId.values()];
    before = lastId;
  }
  console.warn('[v3/services] runsheet channel paging stopped at the page limit', { pages: CHANNEL_PAGE_LIMIT });
  return [...byId.values()];
}

/** Key roles are checked on this many upcoming runsheets at most, soonest first. */
const KEY_ROLE_CHECK_LIMIT = 12;

/**
 * The Services list. Access is the same per-runsheet check the rest of the
 * app uses, so Kids and Grow runsheets reach only their teams and other
 * campuses never appear.
 */
export async function listServices(input: ListServicesInput = {}): Promise<ListServicesResult> {
  return timed('services-list', () => loadServices(input));
}

async function loadServices(input: ListServicesInput): Promise<ListServicesResult> {
  try {
    const session = await getRockSession();
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) return { ok: false, error: access.error || 'You do not have access to runsheets.' };

    const [channels, growSchedules] = await Promise.all([
      fetchAllRunsheetChannels(),
      hasGrowRole(session) ? fetchGrowSchedules() : Promise.resolve([]),
    ]);

    const now = new Date();
    const rows: ServiceRow[] = [];
    for (const channel of channels) {
      const title = channel.Name;
      if (!title || isMasterTemplateName(title) || !canViewRunsheetChannel(session, title, growSchedules)) continue;
      const canEdit = canEditRunsheetChannel(session, title, growSchedules);
      const row = buildServiceRow({
        id: Number(channel.Id),
        title,
        canEdit,
        session,
        growSchedules,
        now,
        eventId: typeof channel.ForeignGuid === 'string' ? channel.ForeignGuid : null,
      });
      // Finished services are listed only when asked for, and only to people who may edit them.
      if (row.group === 'archived' && !(input.archived && canEdit)) continue;
      rows.push(row);
    }

    const planning = plannerCampuses(session);
    const campuses = RUNSHEET_CAMPUS_CODES.filter(
      (code) => planning.includes(code) || rows.some((row) => row.campus === code),
    );

    const unseen = new Set(input.unseenChannelIds || []);
    const filter = {
      campus: isCampusCode(input.campus) ? input.campus : null,
      type: input.type && RUNSHEET_KIND_ORDER.includes(input.type) ? input.type : null,
      query: typeof input.query === 'string' ? input.query : null,
    };
    const visible = rows.filter((row) => matchesServiceFilter(row, filter));
    for (const row of visible) row.flags.changed = unseen.has(row.id);

    // Groups hold the row objects, so flags set below show in them.
    const grouped = groupServices(visible);
    const toCheck = grouped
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

    return { ok: true, groups: grouped, campuses, canPlan: planning.length > 0 };
  } catch (error) {
    console.error('[v3/services] list failed', error instanceof Error ? error.message : error);
    return { ok: false, error: 'Could not load services from Rock. Try again.' };
  }
}
