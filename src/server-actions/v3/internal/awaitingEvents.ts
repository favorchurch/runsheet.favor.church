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
import { extractChannelTime, parseTimeToSortSignature, splitTrailingMonthDay } from '@/lib/runsheetDate';
import { getRunsheetDateKey } from '@/lib/runsheetLiveProgress';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { descendantCategoryIds, globalScheduleCategoryIds } from '@/lib/scheduleCategoryTree';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import { globalOccurrenceKey, matchGlobalRunsheetTitle, type GlobalSchedule } from '@/lib/v3/global';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { SERVICE_TYPES, scheduleSearchRoot, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { addDays } from '@/lib/v3/schedule/scheduleRule';
import { AWAITING_TYPES, LEFT_OUT_FOLDERS, awaitingDaysAhead, repeats } from '@/lib/v3/services/awaitingRule';
import { buildServiceRow, type EarlierRunsheet, type ServiceRow } from '@/lib/v3/services/serviceList';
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
  /** `daysAhead` is null for a schedule whose events are not listed: only its dates are known. */
  campus: Array<{ schedule: GlobalSchedule; campus: RunsheetCampusCode; type: ServiceType; daysAhead: number | null }>;
  /** The read failed or was slow, so that there are none here says nothing. */
  unread?: true;
}

/** Runsheets named at most when an event may have been moved. */
const EARLIER_LIMIT = 2;
/** How near in days a repeating service's earlier runsheet is. Further off it is another week's. */
const SAME_WEEK_DAYS = 6;
const MIDNIGHT = '00:00:00';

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
    return place ? [{ schedule, ...place, daysAhead: awaitingDaysAhead(schedule, place.type, place.campus) }] : [];
  });
  return { global, campus };
}

/**
 * The schedules whose events may be listed before they have a runsheet, of the kinds this person is listed.
 * Nothing is read for a person who is listed none. The list does not depend on it: a read that fails or is
 * slow gives none, marked as unread.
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
    return { ...NONE, unread: true };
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

interface DatedRunsheet extends EarlierRunsheet {
  title: string;
}

/** The dated runsheets by a name that `nameOf` gives, or that it leaves out with null. */
function datedByName(channels: readonly ChannelRow[], nameOf: (channel: ChannelRow, date: string) => string | null): Map<string, DatedRunsheet[]> {
  const found = new Map<string, DatedRunsheet[]>();
  for (const channel of channels) {
    const title = channel.Name;
    const date = title && !isMasterTemplateName(title) ? getRunsheetDateKey(title) : null;
    const name = date ? nameOf(channel, date) : null;
    if (!title || !date || name === null) continue;
    found.set(name, [...(found.get(name) ?? []), { id: Number(channel.Id), title, date, time: extractChannelTime(title) }]);
  }
  return found;
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** The nearest runsheets to a date, as the row carries them, or nothing when there are none. */
function earlierOf(runsheets: readonly DatedRunsheet[] | undefined, date: string, within = Infinity): { earlier?: EarlierRunsheet[] } {
  const near = (runsheets ?? [])
    .filter((runsheet) => daysApart(runsheet.date, date) <= within)
    .sort((a, b) => daysApart(a.date, date) - daysApart(b.date, date) || a.id - b.id)
    .slice(0, EARLIER_LIMIT)
    .map(({ id, date: on, time }) => ({ id, date: on, time }));
  return near.length ? { earlier: near } : {};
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
  const today = campusToday('MNL', now);
  const byGuid = new Map<string, GlobalScheduleDate>();
  for (const schedule of schedules.global) {
    const from = effectiveScheduleFromDate(schedule, today);
    for (const occ of expandIcalOccurrences(schedule.iCalendarContent, from, schedule.effectiveEndDate, DATES_PER_SCHEDULE)) {
      const date = globalScheduleDate(schedule, occ);
      if (!byGuid.has(date.guid)) byGuid.set(date.guid, date);
    }
  }
  const dates = [...byGuid.values()];
  const hasRunsheet = globalRunsheets(dates, schedules.global, channels);
  const canEdit = canEditGlobalRunsheet(session);
  const repeating = new Set(schedules.global.filter((schedule) => repeats(schedule.iCalendarContent)).map((schedule) => schedule.id));
  // A runsheet of one schedule's name on a date that schedule does not have.
  const known = new Set(dates.flatMap((date) => [date.guid, globalOccurrenceKey(date.scheduleId, date.manilaDate)]));
  const moved = canEdit
    ? datedByName(channels, ({ Name, Guid }, date) => {
        const match = Name && date >= today ? matchGlobalRunsheetTitle(Name, schedules.global) : null;
        const taken = !match || known.has(globalOccurrenceKey(match.scheduleId, match.date)) || known.has(Guid?.trim().toLowerCase() ?? '');
        return taken ? null : String(match.scheduleId);
      })
    : new Map<string, DatedRunsheet[]>();
  return dates.flatMap(({ scheduleId, manilaDate, manilaTime24, canonicalTitle, ...date }) => {
    // Without a title no runsheet can be made for it.
    if (!canonicalTitle || hasRunsheet({ scheduleId, manilaDate, manilaTime24, canonicalTitle, ...date })) return [];
    const row = buildServiceRow({ id: -scheduleId, title: canonicalTitle, canEdit, session, growSchedules: [], now, clockCampus });
    const earlier = earlierOf(moved.get(String(scheduleId)), manilaDate, repeating.has(scheduleId) ? SAME_WEEK_DAYS : Infinity);
    return [{ ...row, awaiting: { kind: 'global' as const, scheduleId, manilaDate, manilaTime24, ...earlier } }];
  });
}

/** The name in a campus runsheet's title, however it is spaced. */
const nameIn = (title: string) => title.split('//')[0].replace(/\s+/g, ' ').trim().toLowerCase();
/** What an event is known by when Rock has no start time for it: its name and date. */
const dayOf = (title: string) => {
  const date = getRunsheetDateKey(title);
  const name = nameIn(title);
  const monthDay = splitTrailingMonthDay(name);
  const iso = name.match(/\s+\((\d{4}-\d{2}-\d{2})\)$/);
  const compared = date && monthDay.monthDay === date.slice(5) ? monthDay.text : iso && iso[1] === date ? name.slice(0, iso.index).trim() : name;
  return [compared, date].join('|');
};
/** What one runsheet of a campus is known by: its name, date and start. */
const slotOf = (title: string) => [dayOf(title), parseTimeToSortSignature(extractChannelTime(title))].join('|');

function campusRows({ session, growSchedules, schedules, channels, now }: AwaitingInput): ServiceRow[] {
  if (schedules.campus.length === 0) return [];
  // A slot that has a runsheet, or that an earlier schedule already gave a row.
  const taken = new Set<string>();
  const daysTaken = new Set<string>();
  for (const { Name } of channels) {
    if (!Name || isMasterTemplateName(Name)) continue;
    taken.add(slotOf(Name));
    daysTaken.add(dayOf(Name));
  }
  /** The dates and starts Rock has from today on in the folders read, also of schedules that are not listed. */
  const inRock = new Set<string>();
  /** The dates Rock has without a start time. Their runsheet may be titled with any. */
  const daysInRock = new Set<string>();
  const found: Array<{ row: ServiceRow; awaiting: Extract<ServiceRow['awaiting'], { kind: 'campus' }>; within: number }> = [];
  for (const { schedule, campus, type, daysAhead } of schedules.campus) {
    const today = campusToday(campus, now);
    const from = effectiveScheduleFromDate(schedule, today);
    const last = daysAhead !== null && Number.isFinite(daysAhead) ? addDays(today, daysAhead) : null;
    const mayCreate = creatableServiceTypes(session, campus).includes(type);
    for (const { date, time } of expandIcalOccurrences(schedule.iCalendarContent, from, schedule.effectiveEndDate, DATES_PER_SCHEDULE)) {
      // The title its runsheet will get, so that who may see and make it is asked as for the runsheet.
      const built = buildServiceTitle({ scheduleName: schedule.name, campus, type, date, timeLabel: time });
      if (!built.ok) continue;
      const slot = slotOf(built.title);
      inRock.add(slot);
      // Rock keeps an event without a start time as one at midnight.
      const noTime = parseTimeToSortSignature(time) === MIDNIGHT;
      if (noTime) daysInRock.add(dayOf(built.title));
      if (daysAhead === null || (last && date > last) || !canViewRunsheetChannel(session, built.title, growSchedules)) continue;
      if (taken.has(slot) || (noTime && daysTaken.has(dayOf(built.title)))) continue;
      taken.add(slot);
      // Its runsheet would be titled with a time that is not the event's.
      const canEdit = mayCreate && !noTime && canEditRunsheetChannel(session, built.title, growSchedules);
      const row = buildServiceRow({ id: -schedule.id, title: built.title, canEdit, session, growSchedules, now });
      found.push({
        row,
        awaiting: { kind: 'campus', scheduleId: schedule.id, type, ...(noTime ? { noTime } : {}) },
        within: last ? SAME_WEEK_DAYS : Infinity,
      });
    }
  }
  if (!found.some(({ row }) => row.canEdit)) return found.map(({ row, awaiting }) => ({ ...row, awaiting }));
  // Rock's dates are known from the campus's own today on, so an older runsheet says nothing about a move.
  const since = new Map(found.map(({ row }) => [nameIn(row.title), campusToday(row.campus ?? 'MNL', now)]));
  const moved = datedByName(channels, ({ Name }, date) => {
    const name = Name ? nameIn(Name) : '';
    const today = since.get(name);
    const mine = today !== undefined && date >= today && !inRock.has(slotOf(Name!)) && !daysInRock.has(dayOf(Name!)) && canViewRunsheetChannel(session, Name!, growSchedules);
    return mine ? name : null;
  });
  return found.map(({ row, awaiting, within }) => ({
    ...row,
    awaiting: { ...awaiting, ...(row.canEdit && row.date ? earlierOf(moved.get(nameIn(row.title)), row.date, within) : {}) },
  }));
}

/**
 * The upcoming events that have no runsheet yet, as rows. They read as the runsheet's own row will. Their id
 * names no runsheet, so they are never put among the services: the caller shows them beside those.
 * `canEdit` says the person may start the runsheet.
 */
export function eventsAwaiting(input: AwaitingInput): ServiceRow[] {
  return [...globalRows(input), ...campusRows(input)];
}
