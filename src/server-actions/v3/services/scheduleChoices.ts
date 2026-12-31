import 'server-only';

import { rockGet } from '@/server-actions/internal/rockFetch';
import { GROW_SCHEDULE_CATEGORY_ID } from '@/lib/growRunsheets';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { descendantCategoryIds, SCHEDULE_CATEGORY_ENTITY_TYPE_ID } from '@/lib/scheduleCategoryTree';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import { scheduleSearchRoot, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';

/** A Rock schedule that occurs on the chosen date. */
export interface ScheduleChoiceOption {
  id: number;
  name: string;
  /** Its start on that date, e.g. "9AM". */
  time: string;
  categoryId: number;
}

interface RockScheduleRow {
  Id: number;
  Name: string;
  CategoryId: number;
  iCalendarContent?: string;
  EffectiveEndDate?: string | null;
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const isKidsName = (name: string) => /\bkids\b/i.test(name);
const isYouthName = (name: string) => /youth|\bfy\b/i.test(name);

/**
 * The schedule's start on `date`, or null when it does not occur then. A
 * schedule with no calendar falls back to a weekday in its name, else Sunday,
 * as the legacy picker does.
 */
function startOn(s: RockScheduleRow, date: string): string | null {
  if (s.iCalendarContent) {
    const occ = expandIcalOccurrences(s.iCalendarContent, date, s.EffectiveEndDate, 1)[0];
    return occ?.date === date ? occ.time : null;
  }
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const named = DAY_NAMES.findIndex((d) => s.Name.toLowerCase().includes(d));
  if ((named >= 0 ? named : 0) !== day) return null;
  return s.Name.match(/\d{1,2}(?::\d{2})?\s*(?:AM|PM)/i)?.[0].toUpperCase().replace(/\s+/g, '') ?? '';
}

/**
 * Active Rock schedules for a campus and type that occur on `date` (any
 * date, past ones included), searched from the same campus type folder the
 * legacy picker uses. Only schedules that occur on the date are returned; an
 * empty list means Rock has none for it. The caller checks permission.
 */
export async function loadScheduleChoices(
  campus: RunsheetCampusCode,
  type: ServiceType,
  date: string,
  options: { noCache?: boolean } = {},
): Promise<ScheduleChoiceOption[]> {
  const root = scheduleSearchRoot(campus, type);
  if (root === null) return [];

  let rows: RockScheduleRow[];
  if (type === 'grow') {
    // The same rows fetchGrowSchedules reads (active, Grow Courses), but honouring noCache:
    // a course Rock just extended must show its new dates when a create checks it.
    rows = ((await rockGet(
      '/Schedules',
      {
        $filter: `CategoryId eq ${GROW_SCHEDULE_CATEGORY_ID} and IsActive eq true`,
        $select: 'Id,Name,CategoryId,iCalendarContent,EffectiveEndDate',
        $orderby: 'Name asc',
      },
      options.noCache,
      { mustBeList: true },
    )) || []) as RockScheduleRow[];
  } else {
    const categories = ((await rockGet('/Categories', {
      $filter: `EntityTypeId eq ${SCHEDULE_CATEGORY_ENTITY_TYPE_ID}`,
      $select: 'Id,ParentCategoryId',
      $top: 1000,
    }, undefined, { mustBeList: true })) || []) as Array<{ Id: number; ParentCategoryId: number | null }>;
    const tree = categories.map((c) => ({ id: Number(c.Id), parentId: c.ParentCategoryId ?? null }));
    // Grow Courses sits inside Manila's events folder but is its own type (F5).
    const grow = new Set(descendantCategoryIds(tree, GROW_SCHEDULE_CATEGORY_ID));
    const categoryIds = descendantCategoryIds(tree, root).filter((id) => !grow.has(id));

    rows = ((await rockGet(
      '/Schedules',
      {
        $filter: `IsActive eq true and (${categoryIds.map((id) => `CategoryId eq ${id}`).join(' or ')})`,
        $select: 'Id,Name,CategoryId,iCalendarContent,EffectiveEndDate',
        $orderby: 'Name asc',
      },
      options.noCache,
      { mustBeList: true },
    )) || []) as RockScheduleRow[];

    // Kids and Youth schedules filed in another tree stay out of it, as in the legacy picker.
    rows = rows.filter((s) => {
      if (type === 'kids' || type === 'youth') return true;
      return !isKidsName(s.Name) && !isYouthName(s.Name);
    });
  }

  const choices: ScheduleChoiceOption[] = [];
  for (const s of rows) {
    const time = startOn(s, date);
    if (time === null) continue;
    choices.push({ id: Number(s.Id), name: s.Name, time, categoryId: Number(s.CategoryId) });
  }
  return choices.sort(
    (a, b) =>
      (parseTimeToSortSignature(a.time) || '99').localeCompare(parseTimeToSortSignature(b.time) || '99') ||
      a.name.localeCompare(b.name),
  );
}
