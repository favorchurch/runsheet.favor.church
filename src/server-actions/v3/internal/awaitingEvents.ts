import 'server-only';

import type { GrowSchedule } from '@/lib/growRunsheets';
import {
  canEditGlobalRunsheet,
  canEditRunsheetChannel,
  canViewGlobalRunsheet,
  canViewRunsheetChannel,
  type ChannelAccessSession,
} from '@/lib/runsheetChannelAccess';
import { GROW_EDITOR_ROLE } from '@/lib/permissions';
import { RUNSHEET_CAMPUS_CODES, isGlobalRunsheetTitle, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { extractChannelTime, parseTimeToSortSignature } from '@/lib/runsheetDate';
import { getRunsheetDateKey } from '@/lib/runsheetLiveProgress';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { descendantCategoryIds, globalScheduleCategoryIds } from '@/lib/scheduleCategoryTree';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import { globalOccurrenceKey, matchGlobalRunsheetTitle, type GlobalSchedule } from '@/lib/v3/global';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { SERVICE_TYPES, scheduleSearchRoot, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { addDays } from '@/lib/v3/schedule/scheduleRule';
import { AWAITING_TYPES, LEFT_OUT_FOLDERS, awaitingDaysAhead } from '@/lib/v3/services/awaitingRule';
import { buildServiceRow, type ServiceRow } from '@/lib/v3/services/serviceList';
import { creatableServiceTypes } from '@/lib/v3/services/servicePermissions';
import { buildServiceTitle } from '@/lib/v3/services/serviceTitle';
import {
  effectiveScheduleFromDate,
  fetchScheduleCategoryTree,
  fetchSchedulesInCategories,
  globalScheduleDate,
  globalTitleOwnersOnDate,
  type GlobalScheduleDate,
} from '@/server-actions/v3/global/rockGlobalSchedules';
import type { ChannelRow } from './runsheetChannelList';

/** The longest a list waits for these schedules. */
const WAIT_MS = 3_000;
/** Dates per schedule, as the Global list has it. */
const DATES_PER_SCHEDULE = 50;

/** Which events are asked for: the Global ones alone, or each campus's own too. */
export type AwaitingScope = 'global' | 'all';

export interface AwaitingSchedules {
  global: GlobalSchedule[];
  campus: Array<{ schedule: GlobalSchedule; campus: RunsheetCampusCode; type: ServiceType; daysAhead: number }>;
}

const NONE: AwaitingSchedules = { global: [], campus: [] };

/** The kinds of events a person is asked for: whether the Global ones, and which of the campuses' own. */
interface Kinds {
  global: boolean;
  campus: readonly ServiceType[];
}

/**
 * A person who sees their campus's services is listed all kinds: the same people who find a Global runsheet
 * there. A Grow-only editor is listed Grow classes alone, and a person who sees one service only is listed none.
 */
function kindsFor(session: ChannelAccessSession, scope: AwaitingScope): Kinds | null {
  if (canViewGlobalRunsheet(session)) return { global: true, campus: scope === 'all' ? AWAITING_TYPES : [] };
  return scope === 'all' && session?.rolesMap?.[GROW_EDITOR_ROLE]?.length ? { global: false, campus: ['grow'] } : null;
}

/** The Rock reads: the category tree, then the schedules in it. The same for every person, so the cache is shared. */
async function readSchedules(kinds: Kinds): Promise<AwaitingSchedules> {
  const tree = await fetchScheduleCategoryTree();
  const home = new Map<number, { campus: RunsheetCampusCode; type: ServiceType }>();
  // Grow comes last: its folder sits inside Manila's events and is a kind of its own.
  for (const type of SERVICE_TYPES.filter((kind) => kinds.campus.includes(kind))) {
    for (const campus of RUNSHEET_CAMPUS_CODES) {
      const root = scheduleSearchRoot(campus, type);
      if (root !== null) for (const id of descendantCategoryIds(tree, root)) home.set(id, { campus, type });
    }
  }
  for (const id of descendantCategoryIds(tree, LEFT_OUT_FOLDERS)) home.delete(id);
  // Global alone reads what the Global list reads, so the two share one cache entry.
  const [global, campusSchedules] = await Promise.all([
    kinds.global ? fetchSchedulesInCategories(globalScheduleCategoryIds(tree), { activeOnly: true }) : [],
    fetchSchedulesInCategories([...home.keys()], { activeOnly: true }),
  ]);
  const campus = campusSchedules.flatMap((schedule) => {
    const place = home.get(schedule.categoryId);
    const daysAhead = place ? awaitingDaysAhead(schedule, place.type, place.campus) : null;
    return place && daysAhead !== null ? [{ schedule, ...place, daysAhead }] : [];
  });
  return { global, campus };
}

/**
 * The schedules whose events may be listed before they have a runsheet, of the kinds this person is listed.
 * Nothing is read for a person who is listed none. The list does not depend on it: a read that fails or is
 * slow gives none.
 */
export async function readAwaitingSchedules(session: ChannelAccessSession, scope: AwaitingScope): Promise<AwaitingSchedules> {
  const kinds = kindsFor(session, scope);
  if (!kinds) return NONE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readSchedules(kinds),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The schedules took too long.')), WAIT_MS);
      }),
    ]);
  } catch (error) {
    console.warn('[v3/services] events without a runsheet left out of the list', error instanceof Error ? error.message : error);
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a date of a Global schedule has its runsheet: by its Guid, else by a title that can only be its own. */
function globalRunsheets(dates: readonly GlobalScheduleDate[], schedules: readonly GlobalSchedule[], channels: readonly ChannelRow[]) {
  const known = new Set(dates.map((date) => date.guid));
  const guids = new Set<string>();
  const titles = new Set<string>();
  const matched = new Set<string>();
  for (const channel of channels) {
    const guid = channel.Guid?.trim().toLowerCase();
    if (guid && known.has(guid)) {
      guids.add(guid);
      continue;
    }
    const title = channel.Name?.trim();
    if (!title || !isGlobalRunsheetTitle(title) || isMasterTemplateName(title)) continue;
    titles.add(title.toLowerCase());
    const match = matchGlobalRunsheetTitle(title, schedules);
    if (match) matched.add(globalOccurrenceKey(match.scheduleId, match.date));
  }
  return ({ guid, scheduleId, manilaDate, canonicalTitle }: GlobalScheduleDate): boolean => {
    if (guids.has(guid) || matched.has(globalOccurrenceKey(scheduleId, manilaDate))) return true;
    const title = canonicalTitle?.toLowerCase();
    return Boolean(title && titles.has(title) && globalTitleOwnersOnDate(schedules, manilaDate).get(title)?.size === 1);
  };
}

interface AwaitingInput {
  session: ChannelAccessSession;
  growSchedules: GrowSchedule[];
  schedules: AwaitingSchedules;
  channels: readonly ChannelRow[];
  now: Date;
  /** The campus whose clock a Global event is shown on. */
  clockCampus: RunsheetCampusCode;
}

function globalRows({ session, schedules, channels, now, clockCampus }: AwaitingInput): ServiceRow[] {
  const byGuid = new Map<string, GlobalScheduleDate>();
  for (const schedule of schedules.global) {
    const from = effectiveScheduleFromDate(schedule, campusToday('MNL', now));
    for (const occ of expandIcalOccurrences(schedule.iCalendarContent, from, schedule.effectiveEndDate, DATES_PER_SCHEDULE)) {
      const date = globalScheduleDate(schedule, occ);
      if (!byGuid.has(date.guid)) byGuid.set(date.guid, date);
    }
  }
  const dates = [...byGuid.values()];
  const hasRunsheet = globalRunsheets(dates, schedules.global, channels);
  const canEdit = canEditGlobalRunsheet(session);
  return dates.flatMap(({ scheduleId, manilaDate, manilaTime24, canonicalTitle, ...date }) => {
    // Without a title no runsheet can be made for it.
    if (!canonicalTitle || hasRunsheet({ scheduleId, manilaDate, manilaTime24, canonicalTitle, ...date })) return [];
    const row = buildServiceRow({ id: -scheduleId, title: canonicalTitle, canEdit, session, growSchedules: [], now, clockCampus });
    return [{ ...row, awaiting: { kind: 'global' as const, scheduleId, manilaDate, manilaTime24 } }];
  });
}

/** What one runsheet of a campus is known by, however its title is spaced: its name, date and start. */
function slotOf(title: string): string {
  const name = title.split('//')[0].replace(/\s+/g, ' ').trim().toLowerCase();
  return [name, getRunsheetDateKey(title), parseTimeToSortSignature(extractChannelTime(title))].join('|');
}

function campusRows({ session, growSchedules, schedules, channels, now }: AwaitingInput): ServiceRow[] {
  if (schedules.campus.length === 0) return [];
  // A slot that has a runsheet, or that an earlier schedule already gave a row.
  const taken = new Set(channels.flatMap(({ Name }) => (Name && !isMasterTemplateName(Name) ? [slotOf(Name)] : [])));
  const rows: ServiceRow[] = [];
  for (const { schedule, campus, type, daysAhead } of schedules.campus) {
    const today = campusToday(campus, now);
    const from = effectiveScheduleFromDate(schedule, today);
    const last = Number.isFinite(daysAhead) ? addDays(today, daysAhead) : null;
    const mayCreate = creatableServiceTypes(session, campus).includes(type);
    for (const { date, time } of expandIcalOccurrences(schedule.iCalendarContent, from, schedule.effectiveEndDate, DATES_PER_SCHEDULE)) {
      if (last && date > last) break;
      // The title its runsheet will get, so that who may see and make it is asked as for the runsheet.
      const built = buildServiceTitle({ scheduleName: schedule.name, campus, type, date, timeLabel: time });
      if (!built.ok || !canViewRunsheetChannel(session, built.title, growSchedules)) continue;
      const slot = slotOf(built.title);
      if (taken.has(slot)) continue;
      taken.add(slot);
      const canEdit = mayCreate && canEditRunsheetChannel(session, built.title, growSchedules);
      const row = buildServiceRow({ id: -schedule.id, title: built.title, canEdit, session, growSchedules, now });
      rows.push({ ...row, awaiting: { kind: 'campus', scheduleId: schedule.id, type } });
    }
  }
  return rows;
}

/**
 * The upcoming events that have no runsheet yet, as rows. They read as the runsheet's own row will. Their id
 * names no runsheet, so they are never put among the services: the caller shows them beside those.
 * `canEdit` says the person may start the runsheet.
 */
export function eventsAwaiting(input: AwaitingInput): ServiceRow[] {
  return [...globalRows(input), ...campusRows(input)];
}
