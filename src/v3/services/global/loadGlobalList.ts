import 'server-only';

import {
  globalRosteredOccurrences,
  hasBlanketGlobalView,
  runsheetHomeCampus,
} from '@/lib/runsheetChannelAccess';
import type { GlobalEventOccurrence } from '@/lib/v3/global';
import { SECTION_FIELD_KEY, parseSection, walkRows } from '@/lib/v3/plan/sections';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { listGlobalEvents } from '@/server-actions/v3/global/listGlobalEvents';
import { listGlobalTemplates } from '@/server-actions/v3/global/listGlobalTemplates';
import { fetchGlobalSchedules } from '@/server-actions/v3/global/rockGlobalSchedules';
import type { AuthUser } from '@/types/AuthUser';
import { GLOBAL_LOAD_ERROR, plannedEndInstant, type GlobalEventView, type GlobalListData, type ViewerZone } from './model';

/** Activity counts are read for every created runsheet, this many Rock reads at a time. */
export const GLOBAL_COUNT_CONCURRENCY = 6;

/**
 * Whether the campus menu offers Global: editors, Global Staff and ALL-tier holders, and a volunteer
 * rostered on a Global event. Only a hint for the menu: listGlobalEvents enforces access again.
 */
export function hasGlobalAccess(user: AuthUser): boolean {
  return hasBlanketGlobalView(user) || globalRosteredOccurrences(user).length > 0;
}

/** The viewer's own time zone, named by their home campus; Manila when they have none. */
export function viewerZoneOf(user: AuthUser): ViewerZone {
  return runsheetHomeCampus(user) ?? 'MNL';
}

async function mapBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** "HH:MM" of a schedule's DTEND, or null when it has none. */
export function icalEndTime(ical: string): string | null {
  const m = /^DTEND[^:\r\n]*:\d{8}T(\d{2})(\d{2})/im.exec((ical || '').replace(/\r?\n[ \t]/g, ''));
  return m ? `${m[1]}:${m[2]}` : null;
}

async function runsheetFacts(event: GlobalEventOccurrence): Promise<Pick<GlobalEventView, 'activityCount' | 'plannedEnd'>> {
  if (event.runsheetId === null) return {};
  try {
    const details = await rockGetRunsheetDetails(event.runsheetId);
    if (!details.success || !details.data) return {};
    const items = details.data.items.filter((item) => !item.isDeleted && !(item.title && item.title.startsWith('Roster:')));
    const rows = items.map((item) => ({ durationMinutes: item.duration, section: parseSection(item.attributeValues?.[SECTION_FIELD_KEY]) }));
    // Walked from 0: minutes after the event's start.
    const minutes = walkRows(rows, 0).plannedEndMinutes;
    return { activityCount: rows.filter((row) => !row.section).length, plannedEnd: plannedEndInstant(event.manilaDate, event.manilaTime24, minutes) };
  } catch {
    return {};
  }
}

async function categoryNames(categoryIds: number[]): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  await Promise.all(
    [...new Set(categoryIds)].map(async (id) => {
      try {
        const row = (await rockGet(`/Categories/${id}`, { $select: 'Id,Name' })) as { Name?: string } | null;
        if (row?.Name) names.set(id, row.Name);
      } catch {
        // The sheet then says "From Rock · Global" without the category.
      }
    }),
  );
  return names;
}

/**
 * The Global list for the signed-in person, read per request with their own access. A refusal or a
 * Rock failure becomes the screen's error line; nothing here widens what listGlobalEvents allows.
 */
export async function loadGlobalList(user: AuthUser): Promise<GlobalListData> {
  const viewerZone = viewerZoneOf(user);
  const [list, templates] = await Promise.all([
    listGlobalEvents(),
    listGlobalTemplates().catch(() => ({ ok: false as const })),
  ]);
  if (!list.ok) return { error: GLOBAL_LOAD_ERROR, events: [], canCreate: false, templates: [], viewerZone };

  const [facts, schedules] = await Promise.all([
    mapBounded(list.events, GLOBAL_COUNT_CONCURRENCY, runsheetFacts),
    fetchGlobalSchedules({ activeOnly: true }).catch(() => []),
  ]);
  const scheduleById = new Map(schedules.map((s) => [s.id, s]));
  const names = await categoryNames(schedules.map((s) => s.categoryId));
  const events: GlobalEventView[] = list.events.map((event, i) => {
    const schedule = scheduleById.get(event.scheduleId);
    return {
      ...event,
      ...facts[i],
      manilaEndTime24: schedule ? icalEndTime(schedule.iCalendarContent) ?? undefined : undefined,
      categoryName: schedule ? names.get(schedule.categoryId) : undefined,
    };
  });
  return { events, canCreate: list.canCreate, templates: templates.ok ? templates.groups : [], viewerZone };
}
