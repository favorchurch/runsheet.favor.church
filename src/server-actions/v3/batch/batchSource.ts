import 'server-only';

import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { planBatchOptions, type BatchOptions, type Occurrence } from '@/lib/v3/batch/batchPlan';
import { loadScheduleChoices } from '@/server-actions/v3/services/scheduleChoices';

interface ScheduleCalendar {
  iCalendarContent: string;
  effectiveEndDate: string | null;
}

async function loadCalendar(type: ServiceType, scheduleId: number): Promise<ScheduleCalendar | null> {
  if (type === 'grow') {
    const grow = (await fetchGrowSchedules()).find((s) => s.id === scheduleId);
    return grow ? { iCalendarContent: grow.iCalendarContent, effectiveEndDate: grow.effectiveEndDate ?? null } : null;
  }
  const rows = ((await rockGet(
    '/Schedules',
    { $filter: `Id eq ${scheduleId}`, $select: 'Id,iCalendarContent,EffectiveEndDate' },
    true,
  )) || []) as Array<{ Id: number; iCalendarContent?: string; EffectiveEndDate?: string | null }>;
  const found = rows.find((r) => Number(r.Id) === scheduleId);
  return found ? { iCalendarContent: found.iCalendarContent || '', effectiveEndDate: found.EffectiveEndDate ?? null } : null;
}

/**
 * The batch options for a schedule on a date, read fresh from Rock. The
 * schedule must be one Rock lists for this campus, type and date, the same
 * check New service makes. The caller checks permission.
 */
export async function loadBatchOptions(
  campus: RunsheetCampusCode,
  type: ServiceType,
  date: string,
  scheduleId: number,
): Promise<BatchOptions> {
  const onDate = await loadScheduleChoices(campus, type, date, { noCache: true });
  let occurrences: Occurrence[] = [];
  if (onDate.some((s) => s.id === scheduleId)) {
    const calendar = await loadCalendar(type, scheduleId);
    if (calendar?.iCalendarContent) {
      occurrences = expandIcalOccurrences(calendar.iCalendarContent, date, calendar.effectiveEndDate);
    }
  }
  return planBatchOptions({ campus, type, date, scheduleId, onDate, occurrences });
}
