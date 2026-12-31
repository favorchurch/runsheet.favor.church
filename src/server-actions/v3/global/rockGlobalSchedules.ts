import 'server-only';

import {
  globalScheduleCategoryIds,
  SCHEDULE_CATEGORY_ENTITY_TYPE_ID,
} from '@/lib/scheduleCategoryTree';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import { expandIcalOccurrences, icalStartTime, scheduleStartTime } from '@/lib/scheduleOccurrences';
import { buildGlobalRunsheetTitle, formatFavorTimeString, globalRunsheetGuid } from '@/lib/v3/global';
import { isValidIsoDate } from '@/lib/v3/global/time';
import type { GlobalSchedule } from '@/lib/v3/global/types';
import { rockGet } from '@/server-actions/internal/rockFetch';

export const OR_CHUNK_SIZE = 10;

export function chunk<T>(items: T[], size = OR_CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Resolves all Rock schedule category IDs descending from category 644
 * (All Events -> Global) via the existing schedule category tree.
 */
export async function fetchGlobalScheduleCategoryIds(
  options: { noCache?: boolean } = {},
): Promise<number[]> {
  return globalScheduleCategoryIds(await fetchScheduleCategoryTree(options));
}

/** Every schedule category with its parent. */
export async function fetchScheduleCategoryTree(
  options: { noCache?: boolean } = {},
): Promise<Array<{ id: number; parentId: number | null }>> {
  const categories = ((await rockGet(
    '/Categories',
    {
      $filter: `EntityTypeId eq ${SCHEDULE_CATEGORY_ENTITY_TYPE_ID}`,
      $select: 'Id,ParentCategoryId',
      $top: 1000,
    },
    options.noCache,
    { mustBeList: true },
  )) || []) as Array<{ Id: number; ParentCategoryId: number | null }>;

  return categories.map((c) => ({ id: Number(c.Id), parentId: c.ParentCategoryId ?? null }));
}

/**
 * Fetches Rock schedules whose CategoryId descends from 644 (All Events -> Global).
 * Campusless schedules outside 644 are never returned.
 */
export async function fetchGlobalSchedules(
  options: { noCache?: boolean; activeOnly?: boolean } = {},
): Promise<GlobalSchedule[]> {
  return fetchSchedulesInCategories(await fetchGlobalScheduleCategoryIds({ noCache: options.noCache }), options);
}

/** The Rock schedules filed directly in one of these categories. */
export async function fetchSchedulesInCategories(
  categoryIds: readonly number[],
  options: { noCache?: boolean; activeOnly?: boolean } = {},
): Promise<GlobalSchedule[]> {
  if (categoryIds.length === 0) return [];
  const allowedCategoryIds = new Set(categoryIds);

  const pages = await Promise.all(
    chunk([...categoryIds]).map((batch) => {
      const catFilter = batch.map((id) => `CategoryId eq ${id}`).join(' or ');
      const $filter = options.activeOnly ? `(${catFilter}) and IsActive eq true` : catFilter;
      return rockGet(
        '/Schedules',
        {
          $filter,
          $select: 'Id,Name,Description,CategoryId,IsActive,iCalendarContent,WeeklyTimeOfDay,EffectiveStartDate,EffectiveEndDate',
          $orderby: 'Name asc',
          $top: 1000,
        },
        options.noCache,
        { mustBeList: true },
      ) as Promise<Array<{
        Id: number;
        Name: string;
        Description?: string | null;
        CategoryId?: number | null;
        IsActive?: boolean;
        iCalendarContent?: string | null;
        WeeklyTimeOfDay?: string | null;
        EffectiveStartDate?: string | null;
        EffectiveEndDate?: string | null;
      }> | null>;
    }),
  );

  const byId = new Map<number, GlobalSchedule>();
  for (const row of pages.flatMap((p) => p || [])) {
    const id = Number(row.Id);
    const categoryId = row.CategoryId != null ? Number(row.CategoryId) : NaN;
    // Defense-in-depth: never take a schedule filed anywhere else (for Global: outside the 644 subtree).
    if (!Number.isSafeInteger(id) || id <= 0 || !allowedCategoryIds.has(categoryId)) continue;
    if (options.activeOnly && row.IsActive === false) continue;
    byId.set(id, {
      id,
      name: String(row.Name || ''),
      categoryId,
      iCalendarContent: row.iCalendarContent || '',
      weeklyTimeOfDay: row.WeeklyTimeOfDay ?? null,
      effectiveStartDate: row.EffectiveStartDate ?? null,
      effectiveEndDate: row.EffectiveEndDate ?? null,
      description: row.Description ?? null,
    });
  }

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Ids of every schedule (active or not) anywhere under Rock's ALL EVENTS -> Global (644) tree. */
export async function fetchGlobalScheduleIds(
  options: { noCache?: boolean } = {},
): Promise<Set<number>> {
  const categoryIds = await fetchGlobalScheduleCategoryIds({ noCache: options.noCache });
  if (categoryIds.length === 0) return new Set();
  const allowedCategoryIds = new Set(categoryIds);

  const pages = await Promise.all(
    chunk(categoryIds).map((batch) =>
      rockGet(
        '/Schedules',
        {
          $filter: batch.map((id) => `CategoryId eq ${id}`).join(' or '),
          $select: 'Id,CategoryId',
          $top: 1000,
        },
        options.noCache,
        { mustBeList: true },
      ) as Promise<Array<{ Id: number; CategoryId?: number | null }> | null>,
    ),
  );

  const ids = new Set<number>();
  for (const row of pages.flatMap((p) => p || [])) {
    const id = Number(row.Id);
    const categoryId = row.CategoryId != null ? Number(row.CategoryId) : null;
    if (Number.isSafeInteger(id) && id > 0 && categoryId !== null && allowedCategoryIds.has(categoryId)) {
      ids.add(id);
    }
  }
  return ids;
}

/**
 * Returns the earliest Asia/Manila ISO date to expand occurrences from,
 * clamping `fromDate` forward when the schedule has a later `EffectiveStartDate`.
 */
export function effectiveScheduleFromDate(
  schedule: Pick<GlobalSchedule, 'effectiveStartDate'>,
  fromDate: string,
): string {
  const effStart = schedule.effectiveStartDate ? schedule.effectiveStartDate.slice(0, 10) : null;
  return effStart && isValidIsoDate(effStart) && effStart > fromDate ? effStart : fromDate;
}

/**
 * Resolves a Global schedule occurrence's Asia/Manila 24-hour start time (`HH:MM:SS`).
 * Only prefers `occTime` (from `expandIcalOccurrences`) when the iCalendar DTSTART
 * actually carries a time component; date-only DTSTARTs fall back to `WeeklyTimeOfDay`.
 */
export function resolveGlobalScheduleTime24(
  schedule: Pick<GlobalSchedule, 'iCalendarContent' | 'weeklyTimeOfDay'>,
  occTime?: string | null,
): string {
  const hasIcalTime = icalStartTime(schedule.iCalendarContent) !== null;
  if (hasIcalTime && occTime) {
    const parsed = parseTimeToSortSignature(occTime);
    if (parsed) return parsed;
  }
  return scheduleStartTime(schedule.iCalendarContent, schedule.weeklyTimeOfDay) || '18:00:00';
}

/** One date of a Global schedule: what its runsheet is known by, and the title it gets. */
export interface GlobalScheduleDate {
  scheduleId: number;
  scheduleName: string;
  manilaDate: string;
  manilaTime24: string;
  manilaTimeLabel: string;
  guid: string;
  /** Null when the schedule's name cannot title a Global runsheet. */
  canonicalTitle: string | null;
}

export function globalScheduleDate(schedule: GlobalSchedule, occ: { date: string; time?: string | null }): GlobalScheduleDate {
  const manilaTime24 = resolveGlobalScheduleTime24(schedule, occ.time);
  const manilaTimeLabel = formatFavorTimeString(manilaTime24) || '6PM';
  let canonicalTitle: string | null = null;
  try {
    canonicalTitle = buildGlobalRunsheetTitle(schedule.name, occ.date, manilaTimeLabel);
  } catch {
    canonicalTitle = null;
  }
  return {
    scheduleId: schedule.id,
    scheduleName: schedule.name,
    manilaDate: occ.date,
    manilaTime24,
    manilaTimeLabel,
    guid: globalRunsheetGuid(schedule.id, occ.date),
    canonicalTitle,
  };
}

/**
 * Maps each canonical Global runsheet title (lowercase) that occurs on a Manila date
 * to the ids of every schedule producing it. The canonical title omits the schedule
 * id, so a title with more than one owner cannot identify an occurrence.
 */
export function globalTitleOwnersOnDate(
  schedules: readonly GlobalSchedule[],
  date: string,
): Map<string, Set<number>> {
  const owners = new Map<string, Set<number>>();
  for (const schedule of schedules) {
    const occ = expandIcalOccurrences(
      schedule.iCalendarContent,
      effectiveScheduleFromDate(schedule, date),
      schedule.effectiveEndDate,
      10,
    ).find((o) => o.date === date);
    if (!occ) continue;
    let title: string;
    try {
      const label = formatFavorTimeString(resolveGlobalScheduleTime24(schedule, occ.time)) || '6PM';
      title = buildGlobalRunsheetTitle(schedule.name, date, label).toLowerCase();
    } catch {
      continue;
    }
    const ids = owners.get(title) ?? new Set<number>();
    ids.add(schedule.id);
    owners.set(title, ids);
  }
  return owners;
}
