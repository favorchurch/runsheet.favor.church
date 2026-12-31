import 'server-only';

import { RUNSHEET_CAMPUS_CODES, extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { minutesSince, readCampusClock } from '@/lib/runsheetLiveProgress';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { rowOnClock, type ServiceRow } from '@/lib/v3/services/serviceList';
import { serviceSchedule, servicePhase } from '@/v3/live-edit/lifecycle';
import { POLL_ACCESS, requireV3ChannelViewAccess } from './channelAccess';
import { readGlobalLiveWindow } from './globalLiveWindow';
import { readLiveWindow } from './liveWindowSource';

const DAY = 24 * 60;
/** Like the live link (runsheet-tab/schedule.ts): a service of the day before may still run until noon. */
const UNTIL = DAY + 12 * 60;
const CONCURRENT_WINDOWS = 4;
/** The longest a list waits for all of these reads together. */
const WAIT_MS = 3_000;

/**
 * Whether the row's date is over while the service may still run, told from the row alone, so that only
 * these are read. A Global one is over once it is on any campus's clock, as every campus lists it.
 */
function mayStillRun(row: ServiceRow, now: Date): boolean {
  const { dateKey, timeZone } = serviceSchedule(row.title);
  if (!dateKey || minutesSince(dateKey, readCampusClock(now, timeZone)) >= UNTIL) return false;
  if (!row.global) return row.group === 'archived';
  return RUNSHEET_CAMPUS_CODES.some((campus) => {
    const { date } = rowOnClock(row, campus);
    return date !== null && date < campusToday(campus, now);
  });
}

/** Whether the service runs now by its planned end. Null: it could not be read, so its date puts it in its place. */
async function runsNow(row: ServiceRow, now: Date): Promise<boolean | null> {
  try {
    const access = await requireV3ChannelViewAccess(row.id, POLL_ACCESS);
    if (!access.allowed) return access.notFound ? false : null;
    if (access.channelName !== row.title.trim()) return false;
    const campus = extractRunsheetCampus(access.channelName);
    if (!row.global && !campus) return false;
    const window = row.global ? await readGlobalLiveWindow(row.id, access) : await readLiveWindow(row.id, campus!, access);
    if (!window) return null;
    const { dateKey, timeZone } = serviceSchedule(access.channelName);
    return servicePhase(dateKey, window, readCampusClock(now, timeZone)) === 'running';
  } catch {
    return null;
  }
}

/** Puts a row that runs past midnight under Today, with its own day kept where that is over. */
function markRunning(row: ServiceRow): void {
  row.runsPastMidnight = true;
  if (row.group !== 'archived') return;
  row.group = 'today';
  row.fromYesterday = true;
}

/**
 * Marks the services that run past midnight (issue 561): they stay under Today until their planned end.
 * With `campus`, only what that campus lists is read. The list does not wait for a slow Rock: what is not
 * known within the limit goes by its date. Gives whether anything was not known.
 */
export async function markRunningPastMidnight(rows: readonly ServiceRow[], now: Date, campus: RunsheetCampusCode | null = null): Promise<boolean> {
  const candidates = rows.filter((row) => (!campus || !row.campus || row.campus === campus) && mayStillRun(row, now));
  if (candidates.length === 0) return false;
  let waiting = true;
  let unread = 0;
  let asked = 0;
  const read = async () => {
    for (let i = 0; waiting && i < candidates.length; i += CONCURRENT_WINDOWS) {
      await Promise.all(
        candidates.slice(i, i + CONCURRENT_WINDOWS).map(async (row) => {
          const runs = await runsNow(row, now);
          // An answer after the limit changes nothing: the list has been built by then.
          if (!waiting) return;
          asked += 1;
          if (runs) markRunning(row);
          else if (runs === null) unread += 1;
        }),
      );
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([read(), new Promise<void>((resolve) => (timer = setTimeout(resolve, WAIT_MS)))]);
  waiting = false;
  clearTimeout(timer);
  return unread > 0 || asked < candidates.length;
}
